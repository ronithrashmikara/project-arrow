"""Integration tests for a migrated disposable PostgreSQL database."""

import csv
import os
from decimal import Decimal
from io import BytesIO, StringIO

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader


@pytest.fixture
def database():
    dsn = os.getenv('ARROW_TEST_DSN')
    if not dsn:
        pytest.skip('Set ARROW_TEST_DSN to a migrated disposable database')
    import psycopg

    with psycopg.connect(dsn) as db:
        yield db, dsn


def add_result(db, hotel, submission, kg):
    return db.execute(
        """INSERT INTO emission_results
           (property_id, submission_id, factor_version_id, calculation_version, total_kg, scope2_kg)
           VALUES (%s, %s, (SELECT version_id FROM emission_factors LIMIT 1), 'v1', %s, %s)
           RETURNING id""", (hotel, submission, kg, kg)
    ).fetchone()[0]


def approve(db, hotel, submission):
    db.execute("UPDATE monthly_submissions SET status='submitted' WHERE id=%s", (submission,))
    db.execute(
        "INSERT INTO verifications(submission_id, property_id, decision) VALUES (%s, %s, 'approved')",
        (submission, hotel),
    )


def seed(db, kg, nights):
    hotel = db.execute(
        "INSERT INTO properties(name, pseudonym) VALUES ('Hotel', gen_random_uuid()::text) RETURNING id"
    ).fetchone()[0]
    submission = db.execute(
        """INSERT INTO monthly_submissions(property_id, period, guest_nights)
           VALUES (%s, '2030-01-01', %s) RETURNING id""", (hotel, nights)
    ).fetchone()[0]
    result = add_result(db, hotel, submission, kg)
    approve(db, hotel, submission)
    return hotel, submission, result


def check_reports(client, result, revision, kg, nights):
    def get(endpoint):
        response = client.get(f'/owner/{endpoint}?year=2030', headers={'Authorization': 'Bearer test-token'})
        assert response.status_code == 200
        return response

    overview = get('overview').json()
    months = overview['months']
    assert [m['period'] for m in months] == [f'2030-{i:02}' for i in range(1, 13)]
    assert months[0]['result_id'] == str(result)
    assert months[0]['revision_number'] == revision
    assert Decimal(str(months[0]['total_kg'])) == kg
    assert months[0]['guest_nights'] == nights
    fields = ('result_id', 'revision_number', 'total_kg', 'guest_nights')
    for month in months[1:]:
        assert all(month[field] is None for field in fields)
    totals = overview['totals']
    assert Decimal(str(totals['total_kg'])) == kg
    if nights:
        assert Decimal(str(totals['kg_per_guest_night'])) == Decimal(kg) / nights
    else:
        assert totals['kg_per_guest_night'] is None

    rows = list(csv.DictReader(StringIO(get('report.csv').content.decode('utf-8-sig'))))
    assert len(rows) == 12
    for row, month in zip(rows, months):
        assert row['period'] == month['period']
        for field in fields:
            if month[field] is None:
                assert row[field] == ''
            elif field == 'total_kg':
                assert Decimal(row[field]) == Decimal(str(month[field]))
            else:
                assert row[field] == str(month[field])

    pdf = PdfReader(BytesIO(get('report.pdf').content))
    text = '\n'.join(page.extract_text() for page in pdf.pages)
    assert f'2030-01 | {kg:.2f} kg' in text
    assert f'Annual total: {kg:.2f} kg CO2e' in text
    assert '999.00 kg' not in text and '998.00 kg' not in text


def test_owner_inventory_reports(database):
    from inventory_api import create_app

    db, dsn = database
    hotel, submission, original = seed(db, 15, 2)
    other, _, other_result = seed(db, 70, 0)
    model = db.execute(
        "INSERT INTO forecast_models(name, version) VALUES (gen_random_uuid()::text, '1') RETURNING id"
    ).fetchone()[0]
    db.execute(
        """INSERT INTO forecast_results(property_id, model_id, period, predicted_kg)
           VALUES (%s, %s, '2030-01-01', 999), (%s, %s, '2030-02-01', 998)""",
        (hotel, model, hotel, model),
    )
    db.commit()  # Requests use separate connections.

    with TestClient(create_app(dsn, str(hotel), 'test-token')) as client:
        for endpoint in ('overview', 'report.csv', 'report.pdf'):
            assert client.get(f'/owner/{endpoint}?year=2030').status_code in (401, 403)
        check_reports(client, original, 1, 15, 2)
        headers = {'Authorization': 'Bearer test-token'}
        snapshot = client.get('/owner/overview?year=2030', headers=headers).json()['revision']
        assert client.get('/owner/overview?year=2030', headers={'Authorization': 'Bearer wrong'}).status_code == 401
        with TestClient(create_app(dsn, str(other), 'test-token')) as second:
            check_reports(second, other_result, 1, 70, 0)

        correction = db.execute('SELECT start_correction(%s)', (submission,)).fetchone()[0]
        corrected = add_result(db, hotel, correction, 22)
        approve(db, hotel, correction)
        db.commit()
        for fmt in ('pdf', 'csv'):
            stale = client.get(f'/owner/report.{fmt}?year=2030&revision={snapshot}', headers=headers)
            assert stale.status_code == 409
        check_reports(client, corrected, 2, 22, 2)
