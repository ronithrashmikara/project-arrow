import unittest
from db_diagnostics import EXPECTED_TABLES, PROPERTY_TABLES, inspect_schema

class FakeCursor:
    def __init__(self, answers):
        self.answers = iter(answers)
    def __enter__(self): return self
    def __exit__(self,*args): return False
    def execute(self, query):
        assert query.strip().lower().startswith('select')
        self.current = next(self.answers)
    def fetchall(self): return self.current

class FakeConnection:
    def __init__(self, answers): self.answers=answers
    def cursor(self): return FakeCursor(self.answers)


def sample(*, enable_rls=True, with_policies=True):
    return FakeConnection([
        [(x,) for x in EXPECTED_TABLES],
        [(x,enable_rls) for x in PROPERTY_TABLES],
        [(x,'test_policy') for x in PROPERTY_TABLES] if with_policies else [],
        [('id',),('email',)],
        [('uq_emission_results_submission_version',)],
        [('id',),('name',),('is_active',),('published_at',)]
    ])

class DiagnosticsTests(unittest.TestCase):
    def test_all_tables_present(self):
        result=inspect_schema(sample())
        self.assertEqual(next(x for x in result if x.code=='SCHEMA_TABLES').state,'PASS')
    def test_rls_missing_warn(self):
        result=inspect_schema(sample(enable_rls=False))
        self.assertEqual(next(x for x in result if x.code=='RLS_ENABLED').state,'WARN')
    def test_rls_policies_missing_warn(self):
        result=inspect_schema(sample(with_policies=False))
        self.assertEqual(next(x for x in result if x.code=='RLS_POLICIES').state,'WARN')
    def test_auth_mapping_not_assumed(self):
        result=inspect_schema(sample())
        self.assertIn('confirm users.id',next(x for x in result if x.code=='AUTH_MAPPING').message)
    def test_revision_model_warn(self):
        result=inspect_schema(sample())
        self.assertEqual(next(x for x in result if x.code=='REVISION_MODEL').state,'WARN')

if __name__=='__main__': unittest.main()
