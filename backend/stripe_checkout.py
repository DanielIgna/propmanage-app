"""Stripe Checkout client (replaces emergentintegrations.payments.stripe.checkout) on the official SDK.

Same surface the codebase already uses:
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=...)
    session = await sc.create_checkout_session(CheckoutSessionRequest(amount=12.5, currency="ron", ...))
    status = await sc.get_checkout_status(session.session_id)
    event = await sc.handle_webhook(raw_body, stripe_signature_header)   # needs STRIPE_WEBHOOK_SECRET
`amount` is in major units (lei), like the previous wrapper.
"""
from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

import stripe

# Currencies without minor units (Stripe "zero-decimal").
_ZERO_DECIMAL = {"bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf",
                 "ugx", "vnd", "vuv", "xaf", "xof", "xpf"}


def _to_minor(amount: float, currency: str) -> int:
    return int(round(float(amount))) if currency.lower() in _ZERO_DECIMAL else int(round(float(amount) * 100))


def _from_minor(amount: Optional[int], currency: str) -> float:
    if amount is None:
        return 0.0
    return float(amount) if (currency or "").lower() in _ZERO_DECIMAL else amount / 100.0


@dataclass
class CheckoutSessionRequest:
    amount: float
    currency: str
    success_url: str
    cancel_url: str
    metadata: Optional[Dict[str, Any]] = None
    product_name: str = "PropManage"


@dataclass
class CheckoutSessionResponse:
    session_id: str
    url: str


@dataclass
class CheckoutStatusResponse:
    status: str
    payment_status: str
    amount_total: float = 0.0
    currency: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)
    amount_subtotal: float = 0.0
    amount_discount: float = 0.0
    promotion_code_id: str = ""
    promotion_code: str = ""


@dataclass
class WebhookResponse:
    event_type: str
    event_id: str
    session_id: str
    payment_status: str
    metadata: Dict[str, Any] = field(default_factory=dict)


# Backwards-compatible names used by the old wrapper.
CheckoutSession = CheckoutSessionResponse
CheckoutStatus = CheckoutStatusResponse
WebhookEvent = WebhookResponse


def _get(obj: Any, key: str) -> Any:
    """Citește un câmp din StripeObject (SDK 15, nu e dict) sau din dict (teste / payload webhook)."""
    if obj is None:
        return None
    if isinstance(obj, dict):
        return obj.get(key)
    try:
        return obj[key]
    except (KeyError, TypeError, AttributeError):
        return getattr(obj, key, None)


def _as_dict(obj: Any) -> Dict[str, Any]:
    """StripeObject în SDK 15 nu mai e dict: `dict(obj)` și `obj.get` nu merg."""
    if not obj:
        return {}
    if isinstance(obj, dict):
        return dict(obj)
    to_dict = getattr(obj, "to_dict", None)
    return dict(to_dict()) if callable(to_dict) else {}


class WebhookNotConfigured(RuntimeError):
    """Lipsește STRIPE_WEBHOOK_SECRET: webhook-ul se refuză (503), niciodată acceptat nesemnat."""


class StripeCheckout:
    def __init__(self, api_key: str, webhook_url: str = ""):
        if not api_key:
            raise RuntimeError("STRIPE_API_KEY not configured")
        self.api_key = api_key
        self.webhook_url = webhook_url

    async def create_checkout_session(self, req: CheckoutSessionRequest) -> CheckoutSessionResponse:
        meta = {str(k): str(v) for k, v in (req.metadata or {}).items()}
        params = {
            "mode": "payment",
            "line_items": [{
                "quantity": 1,
                "price_data": {
                    "currency": req.currency.lower(),
                    "unit_amount": _to_minor(req.amount, req.currency),
                    "product_data": {"name": meta.get("product_name") or req.product_name},
                },
            }],
            "allow_promotion_codes": True,
            "locale": "ro",
            "success_url": req.success_url,
            "cancel_url": req.cancel_url,
            "metadata": meta,
            "payment_intent_data": {"metadata": meta},
        }
        session = await asyncio.to_thread(stripe.checkout.Session.create, api_key=self.api_key, **params)
        return CheckoutSessionResponse(session_id=session.id, url=session.url)

    async def get_checkout_status(self, session_id: str) -> CheckoutStatusResponse:
        """Sumele sunt în unități majore (EUR, RON), deja convertite din cenți."""
        s = await asyncio.to_thread(stripe.checkout.Session.retrieve, session_id,
                                    api_key=self.api_key, expand=["total_details.breakdown"])
        cur = _get(s, "currency") or ""
        total_details = _get(s, "total_details") or {}
        promo_id = ""
        breakdown = _get(total_details, "breakdown") or {}
        for d in (_get(breakdown, "discounts") or []):
            disc = _get(d, "discount") or {}
            pc = _get(disc, "promotion_code")
            if pc:
                promo_id = pc if isinstance(pc, str) else (_get(pc, "id") or "")
                break
        promo_code = ""
        if promo_id:
            try:  # best-effort: textul codului, doar pentru evidență
                pc_obj = await asyncio.to_thread(stripe.PromotionCode.retrieve, promo_id, api_key=self.api_key)
                promo_code = _get(pc_obj, "code") or ""
            except Exception:  # noqa: BLE001
                promo_code = ""
        return CheckoutStatusResponse(
            status=_get(s, "status") or "", payment_status=_get(s, "payment_status") or "",
            amount_total=_from_minor(_get(s, "amount_total"), cur), currency=cur,
            metadata=_as_dict(_get(s, "metadata")),
            amount_subtotal=_from_minor(_get(s, "amount_subtotal"), cur),
            amount_discount=_from_minor(_get(total_details, "amount_discount"), cur),
            promotion_code_id=promo_id, promotion_code=promo_code,
        )

    async def handle_webhook(self, body: bytes, signature: str) -> WebhookResponse:
        """Verifică semnătura (obligatoriu). WebhookNotConfigured fără secret; orice altă
        excepție = semnătură / payload invalid."""
        secret = os.environ.get("STRIPE_WEBHOOK_SECRET") or ""
        if not secret:
            raise WebhookNotConfigured("STRIPE_WEBHOOK_SECRET not configured; refusing unsigned webhook")
        event = stripe.Webhook.construct_event(body, signature, secret)  # raises on bad signature
        obj = _get(_get(event, "data"), "object") or {}
        is_session = _get(obj, "object") == "checkout.session"
        return WebhookResponse(
            event_type=_get(event, "type") or "", event_id=_get(event, "id") or "",
            session_id=(_get(obj, "id") or "") if is_session else "",
            payment_status=(_get(obj, "payment_status") or "") if is_session else "",
            metadata=_as_dict(_get(obj, "metadata")),
        )
