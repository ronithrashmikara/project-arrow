"""Conservative Supabase MFA window checks. No OTP code handling here."""
import time
from numbers import Integral

ADMIN_MFA_WINDOW_SECONDS = 30 * 60


def latest_mfa_timestamp(amr):
    """Return most recent actual second-factor timestamp in Supabase AMR, if valid."""
    if not isinstance(amr, list):
        return None
    stamps = []
    for entry in amr:
        if not isinstance(entry, dict) or entry.get("method") not in {"totp", "recovery"}:
            continue
        value = entry.get("timestamp")
        if isinstance(value, Integral) and not isinstance(value, bool) and value > 0:
            stamps.append(int(value))
    return max(stamps) if stamps else None


def admin_session_valid(mfa_verified_at, now=None):
    """Fail closed on missing/invalid or expired second-factor authentication."""
    if not isinstance(mfa_verified_at, Integral) or isinstance(mfa_verified_at, bool):
        return False
    now = time.time() if now is None else now
    # No future-dated MFA evidence accepted; compare against auth server time (UTC epoch).
    elapsed = now - mfa_verified_at
    return 0 <= elapsed < ADMIN_MFA_WINDOW_SECONDS
