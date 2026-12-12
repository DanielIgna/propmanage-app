"""PropManage router: payments."""
import os
import logging
import uuid
from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request

from db import db
import feature_flags
from deps import get_current_user, require_role
from services import log_event
from email_service import (
    send_template, tpl_escrow_funded,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["payments"])


import stripe
from stripe_checkout import StripeCheckout, CheckoutSessionRequest
stripe.api_key = os.environ.get("STRIPE_API_KEY", "")

# ============= STRIPE ESCROW =============# ============= STRIPE ESCROW =============

from stripe_mode import DEMO_STRIPE, PAYMENTS_AVAILABLE, STRIPE_KEY, require_payments  # fail-closed

@router.post("/payments/checkout-session")
async def create_checkout_session(request_id: str, request: Request, user: dict = Depends(require_role("client"))):
    """Create Stripe Checkout session for escrow funding (real or demo)"""
    feature_flags.require_feature("escrow")
    req = await db.requests.find_one({"_id": ObjectId(request_id), "client_id": user["id"]})
    if not req:
        raise HTTPException(404, "Request not found")
    if req.get("status") not in ["open", "assigned"]:
        raise HTTPException(400, "Request not eligible for payment")

    # Amount is SERVER-SIDE only (security) - derived from request budget
    amount = float(req.get("budget_estimate") or 100.0)
    if amount <= 0 or amount > 100000:
        raise HTTPException(400, "Invalid amount")

    # Origin from frontend (used for redirect URLs)
    origin = request.headers.get("origin") or request.headers.get("referer", "").rstrip("/")
    if not origin:
        raise HTTPException(400, "Missing origin header")

    require_payments("escrow")
    # DEMO mode: doar cu ALLOW_DEMO_STRIPE=true si fara cheie reala
    if DEMO_STRIPE:
        fake_session_id = f"cs_demo_{uuid.uuid4().hex[:16]}"
        now_iso = datetime.now(timezone.utc).isoformat()
        await db.payment_transactions.insert_one({
            "session_id": fake_session_id,
            "request_id": request_id,
            "client_id": user["id"],
            "user_email": user.get("email"),
            "amount": amount,
            "currency": "ron",
            "status": "completed",
            "payment_status": "paid",
            "metadata": {"request_id": request_id, "client_id": user["id"]},
            "demo": True,
            "created_at": now_iso,
            "completed_at": now_iso,
        })
        await db.requests.update_one(
            {"_id": ObjectId(request_id)},
            {"$set": {"escrow_amount": amount, "escrow_status": "held", "paid_at": now_iso}}
        )
        await db.transactions.insert_one({
            "user_id": user["id"], "type": "escrow_deposit", "amount": -amount,
            "request_id": request_id, "session_id": fake_session_id, "demo": True,
            "created_at": now_iso,
        })
        await log_event(request_id, "escrow.paid", actor=user, payload={"amount": amount, "demo_mode": True})
        # Notify specialist + email
        if req.get("specialist_id"):
            spec_u = await db.users.find_one({"_id": ObjectId(req["specialist_id"])})
            if spec_u and spec_u.get("email"):
                await send_template(
                    tpl_escrow_funded, spec_u.get("name", ""), req.get("title", ""), amount, user.get("name", "Client"),
                    to=spec_u["email"],
                )
        return {"checkout_url": f"{origin}/client?payment=success&request={request_id}&session_id={fake_session_id}&demo=1", "session_id": fake_session_id, "demo_mode": True}

    # REAL Stripe via the official SDK (stripe_checkout.py)
    host_url = origin
    webhook_url = f"{host_url}/api/webhook/stripe"
    stripe_checkout = StripeCheckout(api_key=STRIPE_KEY, webhook_url=webhook_url)
    success_url = f"{origin}/client?payment=success&request={request_id}&session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin}/client?payment=cancelled&request={request_id}"
    checkout_req = CheckoutSessionRequest(
        amount=amount,
        currency="ron",
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={
            "request_id": request_id,
            "client_id": user["id"],
            "specialist_id": req.get("specialist_id") or "",
        },
    )
    try:
        session = await stripe_checkout.create_checkout_session(checkout_req)
    except Exception as e:
        raise HTTPException(500, f"Stripe error: {str(e)}")

    now_iso = datetime.now(timezone.utc).isoformat()
    await db.payment_transactions.insert_one({
        "session_id": session.session_id,
        "request_id": request_id,
        "client_id": user["id"],
        "user_email": user.get("email"),
        "amount": amount,
        "currency": "ron",
        "status": "initiated",
        "payment_status": "pending",
        "metadata": checkout_req.metadata,
        "created_at": now_iso,
    })
    return {"checkout_url": session.url, "session_id": session.session_id}


@router.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user: dict = Depends(get_current_user)):
    """Poll Stripe Checkout status. Idempotent: only fulfills escrow once."""
    feature_flags.require_feature("escrow")
    payment = await db.payment_transactions.find_one({"session_id": session_id})
    if not payment:
        raise HTTPException(404, "Payment session not found")

    # Demo short-circuit
    if payment.get("demo"):
        if not DEMO_STRIPE:
            raise HTTPException(503, "Plățile nu sunt disponibile momentan. Revino în curând.")
        return {
            "status": "complete",
            "payment_status": "paid",
            "amount": payment["amount"],
            "currency": payment.get("currency", "ron"),
            "request_id": payment["request_id"],
            "demo_mode": True,
        }

    # Idempotency: if already completed, return cached
    if payment.get("status") == "completed" and payment.get("payment_status") == "paid":
        return {
            "status": "complete",
            "payment_status": "paid",
            "amount": payment["amount"],
            "currency": payment.get("currency", "ron"),
            "request_id": payment["request_id"],
        }

    origin = request.headers.get("origin") or request.headers.get("referer", "").rstrip("/") or ""
    stripe_checkout = StripeCheckout(api_key=STRIPE_KEY, webhook_url=f"{origin}/api/webhook/stripe")
    try:
        status_resp = await stripe_checkout.get_checkout_status(session_id)
    except Exception as e:
        raise HTTPException(500, f"Stripe error: {e}")

    now_iso = datetime.now(timezone.utc).isoformat()
    payment_status_val = status_resp.payment_status
    session_status = status_resp.status

    # Fulfill on first 'paid' transition only
    if payment_status_val == "paid" and payment.get("payment_status") != "paid":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {
                "status": "completed",
                "payment_status": "paid",
                "completed_at": now_iso,
            }}
        )
        await db.requests.update_one(
            {"_id": ObjectId(payment["request_id"])},
            {"$set": {"escrow_amount": payment["amount"], "escrow_status": "held", "paid_at": now_iso}}
        )
        await db.transactions.insert_one({
            "user_id": payment["client_id"],
            "type": "escrow_deposit",
            "amount": -payment["amount"],
            "request_id": payment["request_id"],
            "session_id": session_id,
            "created_at": now_iso,
        })
        # Log activity event (system actor since this happens after Stripe redirect)
        try:
            client_doc = await db.users.find_one({"_id": ObjectId(payment["client_id"])})
            await log_event(payment["request_id"], "escrow.paid",
                            actor={"id": payment["client_id"], "name": client_doc.get("name") if client_doc else "Client", "role": "client"},
                            payload={"amount": payment["amount"], "session_id": session_id})
        except Exception:
            pass
    elif session_status == "expired":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {"status": "expired", "payment_status": "unpaid"}}
        )

    return {
        "status": session_status,
        "payment_status": payment_status_val,
        "amount": payment["amount"],
        "currency": payment.get("currency", "ron"),
        "request_id": payment["request_id"],
    }

STRIPE_HANDLED_EVENTS = ("checkout.session.completed", "checkout.session.async_payment_succeeded")


async def _claim_stripe_event(evt) -> bool:
    """Inserare cu verificare în `stripe_events` (_id = id-ul evenimentului Stripe).
    False = evenimentul a fost deja procesat complet (retrimitere Stripe)."""
    from pymongo.errors import DuplicateKeyError
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        await db.stripe_events.insert_one({
            "_id": evt.event_id, "event_type": evt.event_type, "session_id": evt.session_id,
            "status": "processing", "received_at": now_iso,
        })
        return True
    except DuplicateKeyError:
        prev = await db.stripe_events.find_one({"_id": evt.event_id})
        # O încercare anterioară a eșuat sau rulează în paralel: reprocesăm, activarea e idempotentă.
        return not (prev and prev.get("status") == "processed")


async def _fulfill_escrow_from_webhook(session_id: str) -> None:
    payment = await db.payment_transactions.find_one({"session_id": session_id})
    if not payment or not payment.get("request_id"):
        return
    now_iso = datetime.now(timezone.utc).isoformat()
    claim = await db.payment_transactions.update_one(
        {"session_id": session_id, "payment_status": {"$ne": "paid"}},
        {"$set": {"status": "completed", "payment_status": "paid", "completed_at": now_iso}},
    )
    if not claim.modified_count:
        return
    await db.requests.update_one(
        {"_id": ObjectId(payment["request_id"])},
        {"$set": {"escrow_amount": payment["amount"], "escrow_status": "held", "paid_at": now_iso}}
    )
    await db.transactions.insert_one({
        "user_id": payment["client_id"], "type": "escrow_deposit", "amount": -payment["amount"],
        "request_id": payment["request_id"], "session_id": session_id, "via_webhook": True,
        "created_at": now_iso,
    })


@router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    """Webhook Stripe unic (House Health, Verified Estate, escrow).

    - semnătura e obligatorie: 503 fără STRIPE_WEBHOOK_SECRET, 400 la semnătură greșită;
    - tratează checkout.session.completed / async_payment_succeeded, doar cu payment_status=paid;
      orice alt eveniment → 200 fără acțiune;
    - idempotent: id-ul evenimentului în `stripe_events`, activarea House Health e atomică;
    - eroare la procesare (DB / Stripe) → 500, ca Stripe să reîncerce.
    """
    import stripe_mode
    from stripe_checkout import WebhookNotConfigured
    if stripe_mode.DEMO_STRIPE:
        return {"received": True, "demo": True}
    if not stripe_mode.HAS_REAL_KEY:
        raise HTTPException(503, stripe_mode.UNAVAILABLE_MSG)
    body = await request.body()
    signature = request.headers.get("Stripe-Signature", "")
    stripe_checkout = StripeCheckout(api_key=stripe_mode.STRIPE_KEY)
    try:
        evt = await stripe_checkout.handle_webhook(body, signature)
    except WebhookNotConfigured:
        logger.error("Stripe webhook refuzat: lipsește STRIPE_WEBHOOK_SECRET")
        raise HTTPException(503, "Webhook Stripe neconfigurat.")
    except Exception as e:  # semnătură greșită / payload invalid
        try:
            from orchestrator.engine import emit_signal
            await emit_signal("webhook_fail", {"source": "stripe", "error": str(e)[:300]})
        except Exception:  # noqa: BLE001
            pass
        raise HTTPException(400, "Semnătură webhook invalidă.")

    if evt.event_type not in STRIPE_HANDLED_EVENTS or not evt.session_id:
        return {"received": True, "ignored": True, "event_type": evt.event_type}
    if evt.payment_status != "paid":
        # ex. completed cu plată asincronă în curs: așteptăm async_payment_succeeded
        return {"received": True, "pending": True, "event_type": evt.event_type, "session_id": evt.session_id}

    try:
        if not await _claim_stripe_event(evt):
            return {"received": True, "duplicate": True, "event_type": evt.event_type,
                    "session_id": evt.session_id}

        await _fulfill_escrow_from_webhook(evt.session_id)

        from routes.verified_estate import mark_order_paid as _ve_mark_paid
        await _ve_mark_paid(evt.session_id)

        hh_tx = await db.payment_transactions.find_one(
            {"session_id": evt.session_id, "metadata.source": "house_health_checkout"})
        if hh_tx:
            from routes.house_health_billing import _activate_subscription_if_paid
            await _activate_subscription_if_paid(evt.session_id, strict=True)

        await db.stripe_events.update_one(
            {"_id": evt.event_id},
            {"$set": {"status": "processed", "processed_at": datetime.now(timezone.utc).isoformat()}},
        )
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        logger.exception("Stripe webhook %s (%s) eșuat: %s", evt.event_id, evt.session_id, e)
        try:
            await db.stripe_events.update_one(
                {"_id": evt.event_id}, {"$set": {"status": "failed", "error": str(e)[:300]}})
        except Exception:  # noqa: BLE001
            pass
        raise HTTPException(500, "Procesarea webhook-ului a eșuat; Stripe va reîncerca.")
    return {"received": True, "event_type": evt.event_type, "session_id": evt.session_id}
