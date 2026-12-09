"""Resource monitor — emails admins when memory or CPU stays above a threshold.
Essential job (keeps running even when other jobs are paused). Alerts are throttled
to at most one per metric per hour to avoid spam.
"""
import logging
import os
import time


logger = logging.getLogger("propmanage.resource_monitor")

MEM_THRESHOLD = float(os.environ.get("RESOURCE_ALERT_MEM_PCT", "90"))
CPU_THRESHOLD = float(os.environ.get("RESOURCE_ALERT_CPU_PCT", "90"))
_ALERT_COOLDOWN = 3600  # seconds
_last_alert = {"mem": 0.0, "cpu": 0.0}


def _admin_emails():
    raw = os.environ.get("ADMIN_EMAILS", "") or os.environ.get("ADMIN_EMAIL", "")
    return [e.strip() for e in raw.split(",") if e.strip()]


async def run_resource_monitor():
    from feature_flags import resource_monitor as _on
    if not _on():
        return {"skipped": "ENABLE_RESOURCE_MONITOR off"}
    try:
        import psutil  # optional (requirements-optional.txt)
        mem = psutil.virtual_memory().percent
        cpu = psutil.cpu_percent(interval=1.0)
    except Exception as e:  # noqa: BLE001
        logger.warning("[resource_monitor] read failed: %s", e)
        return

    now = time.time()
    alerts = []
    if mem >= MEM_THRESHOLD and (now - _last_alert["mem"]) > _ALERT_COOLDOWN:
        alerts.append(("memorie", mem, MEM_THRESHOLD)); _last_alert["mem"] = now
    if cpu >= CPU_THRESHOLD and (now - _last_alert["cpu"]) > _ALERT_COOLDOWN:
        alerts.append(("CPU", cpu, CPU_THRESHOLD)); _last_alert["cpu"] = now
    if not alerts:
        return

    recipients = _admin_emails()
    if not recipients:
        logger.warning("[resource_monitor] over threshold but no ADMIN_EMAILS set")
        return
    try:
        from email_service import send_email, _layout
        rows = "".join(
            f"<p><strong>{name}</strong>: {val:.0f}% (prag {thr:.0f}%)</p>" for name, val, thr in alerts
        )
        html = _layout(
            title="⚠️ Consum de resurse ridicat",
            preheader="Memorie/CPU peste prag pe PropManage",
            body_html=f"<p>Serverul PropManage raportează consum ridicat:</p>{rows}"
                      f"<p>Verifică aplicația sau ia în calcul reducerea job-urilor / mărirea resurselor.</p>",
        )
        await send_email(to=recipients, subject="⚠️ PropManage — consum de resurse ridicat", html=html)
        logger.info("[resource_monitor] alert sent: %s", alerts)
    except Exception as e:  # noqa: BLE001
        logger.warning("[resource_monitor] email failed: %s", e)
