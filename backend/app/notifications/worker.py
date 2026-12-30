"""Separate opt-in worker for local R1 notifications. Never run with an API/superuser login."""
import argparse
from contextlib import closing
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import os
import smtplib
import ssl
import time
from urllib.parse import urlparse
from uuid import UUID

import httpx
import psycopg2
from psycopg2.extras import RealDictCursor
from app.notifications.events import safe_email, email_content, reminder_events, reminder_bucket


def today_sl():
    return datetime.now(timezone(timedelta(hours=5, minutes=30))).date()


def connection():
    host=os.getenv("ARROW_NOTIFY_DB_HOST","127.0.0.1")
    mode=os.getenv("ARROW_NOTIFY_DB_SSLMODE","prefer")
    if host not in {"localhost","127.0.0.1","::1"} and mode!="verify-full":
        raise ValueError("Remote notification DB requires verify-full TLS")
    kwargs={k:os.environ[v] for k,v in {"dbname":"ARROW_NOTIFY_DB_NAME","user":"ARROW_NOTIFY_DB_USER","password":"ARROW_NOTIFY_DB_PASSWORD"}.items()}
    conn=psycopg2.connect(host=host,port=os.getenv("ARROW_NOTIFY_DB_PORT","5432"),sslmode=mode,connect_timeout=5,**kwargs)
    try:
        with conn.cursor() as cur:
            cur.execute("""SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,
                 pg_has_role(current_user,'arrow_notification_worker','USAGE'),
                 current_user = pg_get_userbyid(c.relowner)
                 FROM pg_roles r CROSS JOIN pg_class c
                 WHERE r.rolname=current_user AND c.oid='public.arrow_notification_outbox'::regclass""")
            result=cur.fetchone()
            if not result or any(result[:4]) or not result[4] or result[5]:
                raise ValueError("Use a restricted notification worker database login")
        conn.rollback()
        return conn
    except Exception:
        conn.close()
        raise


def verified_user_email(user_id):
    # Optional, separate worker-only credential approved by the shared Auth owner.
    key=os.getenv("ARROW_NOTIFY_SUPABASE_ADMIN_KEY")
    url=os.getenv("ARROW_NOTIFY_SUPABASE_URL","").rstrip("/")
    if not key or not url:
        raise RuntimeError("User email lookup not configured")
    parsed=urlparse(url)
    if parsed.scheme!="https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Invalid Auth provider URL")
    uid=str(UUID(str(user_id)))
    response=httpx.get(f"{url}/auth/v1/admin/users/{uid}",
                       headers={"apikey":key,"Authorization":f"Bearer {key}"},
                       timeout=8,follow_redirects=False)
    if response.status_code==404:
        return None
    response.raise_for_status()
    data=response.json()
    if str(data.get("id"))!=uid or not data.get("email_confirmed_at"):
        return None
    return safe_email(data.get("email"))


def schedule(conn):
    with conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("""SELECT id,status,registration_verification_status,registration_valid_to
                       FROM public.hotels WHERE status IN ('PENDING','APPROVED')""")
        for hotel in cur.fetchall():
            cur.execute("""SELECT user_id FROM public.user_roles WHERE hotel_id=%s
                           AND is_active AND role IN ('OWNER','REPRESENTATIVE')""",(hotel["id"],))
            users=[r["user_id"] for r in cur.fetchall()]
            for key,kind,user_id,hotel_id,detail in reminder_events(hotel,users,today_sl()):
                cur.execute("""INSERT INTO public.arrow_notification_outbox
                  (event_key,event_type,recipient_kind,target_user,hotel_id,detail)
                  VALUES (%s,'REMINDER',%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                  (key,kind,user_id,hotel_id,detail))


def recipient(cur,row):
    if row["event_type"]=="REMINDER":
        cur.execute("""SELECT id,status,registration_verification_status,registration_valid_to
                        FROM public.hotels WHERE id=%s""",(row["hotel_id"],))
        hotel=cur.fetchone()
        b=reminder_bucket(hotel,today_sl()) if hotel else None
        # Re-evaluate pending reminder validity before sending, also check current assignment.
        if not b or b[1]!=row["detail"] or not row["event_key"].startswith(f"reminder:{row['hotel_id']}:{b[0]}:"):
            return None
        if row["recipient_kind"]=="USER":
            cur.execute("""SELECT 1 FROM public.user_roles WHERE user_id=%s AND hotel_id=%s
                           AND is_active AND role IN ('OWNER','REPRESENTATIVE')""",(row["target_user"],row["hotel_id"]))
            if cur.fetchone() is None: return None
    if row["recipient_kind"]=="ADMIN":
        return safe_email(os.getenv("ARROW_NOTIFY_ADMIN_EMAIL"))
    if row["recipient_kind"]=="HOTEL":
        # Enable only after the administrator verifies the authorized hotel contacts.
        if os.getenv("ARROW_NOTIFY_HOTEL_CONTACTS")!="1":
            return None
        cur.execute("SELECT email FROM public.hotels WHERE id=%s",(row["hotel_id"],))
        hotel=cur.fetchone()
        return safe_email(hotel["email"]) if hotel else None
    return verified_user_email(row["target_user"])


def send_smtp(address,subject,body):
    sender=safe_email(os.environ["ARROW_SMTP_USER"])
    if not sender or not safe_email(address):
        raise ValueError("Invalid SMTP address")
    message=EmailMessage()
    message["From"]=sender
    message["To"]=address
    message["Subject"]=subject
    message.set_content(body)
    with smtplib.SMTP(os.getenv("ARROW_SMTP_HOST","smtp.gmail.com"),int(os.getenv("ARROW_SMTP_PORT","587")),timeout=15) as client:
        client.ehlo()
        client.starttls(context=ssl.create_default_context())
        client.ehlo()
        client.login(sender,os.environ["ARROW_SMTP_PASSWORD"])
        client.send_message(message)


def directory_configured():
    return bool(os.getenv('ARROW_NOTIFY_SUPABASE_ADMIN_KEY') and os.getenv('ARROW_NOTIFY_SUPABASE_URL'))


def deliver_one(conn):
    with conn,conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("""SELECT * FROM public.arrow_notification_outbox
                    WHERE status='PENDING' AND next_attempt<=now()
                    AND (recipient_kind<>'USER' OR %s)
                    AND (recipient_kind<>'HOTEL' OR %s)
                    ORDER BY created_at,event_key LIMIT 1 FOR UPDATE SKIP LOCKED""",
                    (directory_configured(),os.getenv('ARROW_NOTIFY_HOTEL_CONTACTS')=='1'))
        row=cur.fetchone()
        if not row: return False
        try:
            address=recipient(cur,row)
            domain = address.rsplit("@", 1)[-1].lower().rstrip(".") if address else ""
            blocked = (
                domain in {"example.com", "example.org", "example.net", "localhost"}
                or domain.endswith((".test", ".invalid", ".example", ".localhost"))
            )
            if not address or blocked:
                cur.execute("UPDATE public.arrow_notification_outbox SET status='SKIPPED' WHERE event_key=%s",(row["event_key"],))
                return True
            send_smtp(address,*email_content(row["event_type"],row["detail"]))
            cur.execute("UPDATE public.arrow_notification_outbox SET status='SENT',delivered_at=now() WHERE event_key=%s",(row["event_key"],))
        except (httpx.HTTPError, smtplib.SMTPException, OSError, ValueError, KeyError, RuntimeError):
            # No email address, credentials, or provider error body in logs.
            attempts=row["attempts"]+1
            cur.execute("""UPDATE public.arrow_notification_outbox SET attempts=%s,status=%s,
                       next_attempt=now()+interval '15 minutes' WHERE event_key=%s""",
                       (attempts,"FAILED" if attempts>=3 else "PENDING",row["event_key"]))
        return True


def run_once():
    # Worker never sends unless explicitly enabled in its own process.
    if os.getenv("ARROW_EMAIL_ENABLED")!="1":
        print("Email delivery disabled; no database or SMTP actions.")
        return
    if not safe_email(os.getenv("ARROW_SMTP_USER")) or not os.getenv("ARROW_SMTP_PASSWORD"):
        raise ValueError("SMTP sender/password configuration required")
    if not safe_email(os.getenv("ARROW_NOTIFY_ADMIN_EMAIL")):
        raise ValueError("Authorized admin recipient configuration required")
    if not directory_configured():
        print('User emails are pending until worker-only Auth directory access is configured.')
    with closing(connection()) as conn:
        schedule(conn)
        sent_or_handled=0
        for _ in range(20):
            if not deliver_one(conn): break
            sent_or_handled+=1
        print(f"Notification worker handled {sent_or_handled} queued events.")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--watch",action="store_true",help="Check every five minutes while this process is running.")
    args=parser.parse_args()
    try:
        while True:
            run_once()
            if not args.watch: break
            time.sleep(300)
    except KeyboardInterrupt:
        return 0
    except Exception:
        print("Notification worker stopped. Check local configuration and database permissions; do not share secrets.")
        return 1
    return 0

if __name__=="__main__":
    raise SystemExit(main())
