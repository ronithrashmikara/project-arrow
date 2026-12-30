import os
import unittest
from unittest.mock import patch, MagicMock
from app.notifications import worker
from app.notifications import login
from app.auth.authentication import Identity

UID='11111111-1111-4111-8111-111111111111'

class WorkerTests(unittest.TestCase):
    def test_disabled_does_not_connect_or_send(self):
        with patch.dict(os.environ,{},clear=True),patch.object(worker,'connection') as db,patch.object(worker,'send_smtp') as send:
            worker.run_once()
            db.assert_not_called()
            send.assert_not_called()

    def test_smtp_tls_then_send(self):
        with patch.dict(os.environ,{'ARROW_SMTP_USER':'sender@example.org','ARROW_SMTP_PASSWORD':'fake'},clear=True),patch.object(worker.smtplib,'SMTP') as smtp, patch.object(worker.ssl,'create_default_context') as tls:
            client=smtp.return_value.__enter__.return_value
            worker.send_smtp('recipient@example.org','test','body')
            self.assertEqual([m[0] for m in client.method_calls],['ehlo','starttls','ehlo','login','send_message'])

    def test_unconfirmed_user_not_sent(self):
        with patch.dict(os.environ,{'ARROW_NOTIFY_SUPABASE_URL':'https://example.org','ARROW_NOTIFY_SUPABASE_ADMIN_KEY':'fake'},clear=True),patch.object(worker.httpx,'get') as get:
            get.return_value.status_code=200
            get.return_value.json.return_value={'id':UID,'email':'test@example.org'}
            self.assertIsNone(worker.verified_user_email(UID))
            get.return_value.json.return_value['email_confirmed_at']='2026-12-30T00:00:00Z'
            self.assertEqual(worker.verified_user_email(UID),'test@example.org')

    def test_disabled_login_queue(self):
        with patch.dict(os.environ,{},clear=True),patch.object(login,'get_connection') as db:
            self.assertEqual(login.queue_login(Identity(UID,'aal2',1)),'disabled')
            db.assert_not_called()

    def test_login_requires_valid_mfa(self):
        with patch.dict(os.environ,{'ARROW_NOTIFICATION_QUEUE_ENABLED':'1'},clear=True),patch.object(login,'get_connection') as db:
            for identity in (Identity(UID,'aal1',None),Identity(UID,'aal2',1)):
                with self.assertRaises(ValueError): login.queue_login(identity)
            db.assert_not_called()

if __name__=='__main__': unittest.main()
