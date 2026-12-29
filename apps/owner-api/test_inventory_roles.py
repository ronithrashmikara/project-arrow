"""Opt-in local role test. Requires a disposable cluster and an administrative DSN."""
import os
import secrets

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo

from inventory_api import create_app
from test_inventory_api import check_reports, seed


@pytest.mark.skipif(os.getenv('ARROW_TEST_ROLES') != '1', reason='Requires disposable cluster')
def test_property_roles():
    dsn = os.environ['ARROW_TEST_DSN']
    roles = []
    with psycopg.connect(dsn, autocommit=True) as admin:
        try:
            with admin.transaction():
                for kg in (15, 70):
                    hotel, _, result = seed(admin, kg, 2)
                    role = 'owner_' + secrets.token_hex(8)
                    password = secrets.token_hex(24)
                    name = sql.Identifier(role)
                    admin.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {}').format(
                        name, sql.Literal(password)))
                    admin.execute(sql.SQL('''GRANT SELECT ON properties, monthly_submissions,
                        emission_results, districts, sltda_categories, vw_monthly_property_summary
                        TO {}''').format(name))
                    for table in ('properties', 'monthly_submissions', 'emission_results'):
                        column = 'id' if table == 'properties' else 'property_id'
                        admin.execute(sql.SQL('ALTER TABLE {} ENABLE ROW LEVEL SECURITY').format(
                            sql.Identifier(table)))
                        admin.execute(sql.SQL('CREATE POLICY {} ON {} FOR SELECT TO {} USING ({} = {})').format(
                            name, sql.Identifier(table), name, sql.Identifier(column), sql.Literal(hotel)))
                    roles.append((role, make_conninfo(dsn, user=role, password=password), hotel, result, kg))
            for role, restricted, hotel, result, kg in roles:
                other = next(row[2] for row in roles if row[2] != hotel)
                with psycopg.connect(restricted) as conn:
                    assert conn.execute('SELECT current_user').fetchone()[0] == role
                    assert conn.execute('SELECT property_id FROM emission_results').fetchall() == [(hotel,)]
                    assert conn.execute("""SELECT result_id, total_kg FROM inventory_months(
                        %s, '2030-01-01', '2030-01-01')""", (other,)).fetchall() == [(None, None)]
                with TestClient(create_app(restricted, str(hotel), 'test-token')) as client:
                    check_reports(client, result, 1, kg, 2)
        finally:
            for role, *_ in roles:
                if admin.execute('SELECT 1 FROM pg_roles WHERE rolname=%s', (role,)).fetchone():
                    admin.execute(sql.SQL('DROP OWNED BY {}').format(sql.Identifier(role)))
                    admin.execute(sql.SQL('DROP ROLE {}').format(sql.Identifier(role)))
