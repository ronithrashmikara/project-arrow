from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SQL = (ROOT / 'sql' / '008_nadeera_rls_REVIEW_ONLY.sql').read_text(encoding='utf-8')

class SecurityDraftTests(unittest.TestCase):
    def test_review_gate(self):
        self.assertIn("current_setting('arrow.auth_mapping_approved', true)", SQL)
        self.assertIn('RAISE EXCEPTION', SQL)

    def test_definer_is_locked_down(self):
        self.assertIn('SECURITY DEFINER', SQL)
        self.assertIn("SET search_path = ''", SQL)
        self.assertIn('REVOKE ALL ON FUNCTION', SQL)

    def test_property_membership_protected(self):
        self.assertIn('ALTER TABLE public.property_users ENABLE ROW LEVEL SECURITY', SQL)
        self.assertIn('user_id = (SELECT auth.uid())', SQL)

    def test_canonical_property_tables_covered(self):
        for name in ['monthly_submissions','energy_entries','water_entries','evidence','emission_results']:
            self.assertIn("'"+name+"'", SQL)

    def test_legacy_null_bridge_not_exposed(self):
        self.assertIn('property_uuid IS NOT NULL', SQL)

    def test_audit_append_only_client_permissions(self):
        self.assertIn('REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs', SQL)

    def test_factor_client_writes_restricted(self):
        self.assertIn('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.factor_versions, public.emission_factors', SQL)

    def test_no_unreviewed_write_policies(self):
        self.assertNotIn('FOR UPDATE TO authenticated', SQL)
        self.assertNotIn('FOR INSERT TO authenticated', SQL)

if __name__ == '__main__':
    unittest.main()
