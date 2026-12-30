"""Queue only server-validated Admin MFA events; never send SMTP in an API request."""
import os
from contextlib import closing
from app.common.database import get_connection
from app.auth.session_window import admin_session_valid
from app.notifications.events import login_key

def queue_login(identity):
    if os.getenv("ARROW_NOTIFICATION_QUEUE_ENABLED")!="1":
        return "disabled"
    if identity.aal!="aal2" or not admin_session_valid(identity.mfa_verified_at):
        raise ValueError("Active MFA required")
    with closing(get_connection()) as conn, conn, conn.cursor() as cur:
        cur.execute("""INSERT INTO public.arrow_notification_outbox
          (event_key,event_type,recipient_kind,target_user,detail)
          VALUES (%s,'LOGIN','USER',%s,'MFA') ON CONFLICT DO NOTHING""",
          (login_key(identity.user_id,identity.mfa_verified_at),identity.user_id))
        return "queued" if cur.rowcount else "already_queued"
