import sys
import unittest
from decimal import Decimal
from pathlib import Path
from uuid import UUID
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from carbon_engine import normalize
from factor_repository import approved_factor, SQL_APPROVED_FACTOR
from inventory_service import ConfirmedLine, calculate_confirmed_inventory

VERSION = str(UUID('11111111-1111-4111-8111-111111111111'))

class FakeCursor:
    def __init__(self, data): self.data = data; self.calls = []
    def __enter__(self): return self
    def __exit__(self, *args): return False
    def execute(self, sql, params):
        assert '%s' in sql and len(params) == 4
        self.calls.append((sql, params))
        self.row = self.data.get((params[1], params[2], params[3]))
    def fetchone(self): return self.row

class FakeConnection:
    def __init__(self, data): self._cursor = FakeCursor(data)
    def cursor(self): return self._cursor

class FactorAndInventoryTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeConnection({
          ('grid_electricity','kWh','Scope 2'): ('grid_electricity','Scope 2','kWh',Decimal('0.5'),VERSION),
          ('lpg','kg','Scope 1'): ('lpg','Scope 1','kg',Decimal('3'),VERSION),
        })

    def test_explicit_published_factor_requirements(self):
        self.assertIn('fv.is_active = TRUE', SQL_APPROVED_FACTOR)
        self.assertIn('fv.published_at IS NOT NULL', SQL_APPROVED_FACTOR)
        self.assertIn('ef.source IS NOT NULL', SQL_APPROVED_FACTOR)

    def test_fetch_matches_exact_version_unit_scope(self):
        f = approved_factor(self.db, version_id=VERSION, activity_type='lpg',unit='kg',scope='Scope 1')
        self.assertEqual(f.kg_co2e_per_unit, Decimal('3'))
        self.assertEqual(self.db._cursor.calls[-1][1][0], VERSION)

    def test_missing_factor_fails_closed(self):
        with self.assertRaises(LookupError):
            approved_factor(self.db, version_id=VERSION,activity_type='lpg',unit='L',scope='Scope 1')

    def test_bad_version_fails_closed(self):
        with self.assertRaises(ValueError):
            approved_factor(self.db, version_id='not-a-uuid',activity_type='lpg',unit='kg',scope='Scope 1')

    def test_inventory_and_zero_nights(self):
        lines=[ConfirmedLine('a1','receipt-x','grid_electricity',Decimal('2'),'MWh','kWh','Scope 2'),
               ConfirmedLine('a2','receipt-y','lpg',Decimal('2'),'cylinders','kg','Scope 1',Decimal('12.5'))]
        r=calculate_confirmed_inventory(self.db,factor_version_id=VERSION,lines=lines,guest_nights=0)
        self.assertEqual(r['scope1_kg'],Decimal('75'))
        self.assertEqual(r['scope2_kg'],Decimal('1000'))
        self.assertEqual(r['total_kg'],Decimal('1075'))
        self.assertIsNone(r['kg_per_guest_night'])

    def test_duplicate_activity_rejected_even_if_two_photos(self):
        lines=[ConfirmedLine('a1','receipt-x','lpg',Decimal('2'),'cylinders','kg','Scope 1',Decimal('12.5'))]*2
        with self.assertRaises(ValueError):
            calculate_confirmed_inventory(self.db,factor_version_id=VERSION,lines=lines,guest_nights=10)

    def test_different_activity_ids_can_share_receipt(self):
        lines=[ConfirmedLine('a1','receipt-x','lpg',Decimal('1'),'kg','kg','Scope 1'),
               ConfirmedLine('a2','receipt-x','lpg',Decimal('2'),'kg','kg','Scope 1')]
        r=calculate_confirmed_inventory(self.db,factor_version_id=VERSION,lines=lines,guest_nights=3)
        self.assertEqual(r['total_kg'],Decimal('9'))

    def test_wrong_unit_not_silently_accepted(self):
        with self.assertRaises(ValueError): normalize(2,'L','kWh')

if __name__ == '__main__': unittest.main()
