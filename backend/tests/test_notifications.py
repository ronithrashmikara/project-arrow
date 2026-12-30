import os
import unittest
from datetime import date, timedelta
from unittest.mock import patch
from app.notifications.events import safe_email, login_key, reminder_bucket, reminder_events, email_content
from app.auth.endpoint_policy import permits

UID='11111111-1111-4111-8111-111111111111'
DAY=date(2026,12,30)

class NotificationTests(unittest.TestCase):
    def hotel(self, days=7, status='APPROVED', verification='VERIFIED'):
        return dict(id=42,status=status,registration_verification_status=verification,
                    registration_valid_to=DAY+timedelta(days=days))

    def test_header_validation(self):
        self.assertEqual(safe_email('test@example.org'),'test@example.org')
        for address in ('bad','x@@example.org','a@example.org\nBcc: b@example.org',None,'a\x00@example.org'):
            self.assertIsNone(safe_email(address))

    def test_login_key_dedup(self):
        self.assertEqual(login_key(UID,123),login_key(UID,123))
        self.assertNotEqual(login_key(UID,123),login_key(UID,124))
        for value in (None,False,0,-1,'123'):
            with self.assertRaises(ValueError): login_key(UID,value)

    def test_buckets(self):
        for days,bucket in [(31,None),(30,'30'),(8,'30'),(7,'7'),(2,'7'),(1,'1'),(0,'TODAY'),(-2,'OVERDUE')]:
            match=reminder_bucket(self.hotel(days),DAY)
            self.assertEqual(match[1] if match else None,bucket)

    def test_disabled_hotel(self):
        self.assertEqual(reminder_events(self.hotel(status='REJECTED'),[UID],DAY),[])

    def test_verification_week(self):
        hotel=self.hotel(verification='PENDING')
        self.assertEqual(reminder_bucket(hotel,DAY),reminder_bucket(hotel,DAY+timedelta(days=1)))
        self.assertNotEqual(reminder_bucket(hotel,DAY),reminder_bucket(hotel,DAY+timedelta(days=7)))

    def test_recipients_and_dedup(self):
        rows=reminder_events(self.hotel(),[UID],DAY)
        self.assertEqual({r[1] for r in rows},{'ADMIN','HOTEL','USER'})
        self.assertEqual(len({r[0] for r in rows}),3)
        self.assertEqual(rows,reminder_events(self.hotel(),[UID],DAY))
        self.assertEqual(rows[2][2],UID)

    def test_no_sensitive_email_details(self):
        for event in ('HOTEL_REGISTERED','HOTEL_STATUS','ROLE_ASSIGNED','ROLE_UPDATED','LOGIN','REMINDER'):
            subject,body=email_content(event,'SECRET')
            self.assertNotIn('SECRET',subject+body)

    def test_auth_policy(self):
        self.assertTrue(permits('ADMIN','aal2','POST','/auth/login-alert'))
        for role in ('ADMIN','OWNER','REPRESENTATIVE','VERIFIER','POLICY_ANALYST','RESEARCHER'):
            self.assertFalse(permits(role,'aal1','POST','/auth/login-alert'))
        self.assertFalse(permits('OWNER','aal2','POST','/auth/login-alert'))
        self.assertFalse(permits('ADMIN','aal2','GET','/auth/login-alert'))

if __name__=='__main__': unittest.main()
