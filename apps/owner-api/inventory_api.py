"""Read-only, single-property integration app. No fallback to SQLite or demo data."""
import csv
from datetime import date
from decimal import Decimal
import hashlib
import io
import os
from pathlib import Path
import secrets
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import psycopg
from psycopg.rows import dict_row
from reportlab.pdfgen import canvas


def create_app(dsn: str, property_id: str, token: str):
    hotel = UUID(property_id)
    if not token.strip() or not dsn.strip():
        raise ValueError('Database and property token required')
    app = FastAPI(title='Owner inventory integration', docs_url=None, redoc_url=None)
    bearer = HTTPBearer(auto_error=False)

    def authorize(credentials: HTTPAuthorizationCredentials = Depends(bearer)):
        if not credentials or not secrets.compare_digest(credentials.credentials.encode(), token.encode()):
            raise HTTPException(401, 'Property token required', headers={'WWW-Authenticate': 'Bearer'})

    @app.middleware('http')
    async def no_cache(request, call_next):
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.get('/')
    def dashboard():
        return FileResponse(Path(__file__).with_name('inventory.html'))

    def snapshot(year: int = Query(ge=2000, le=2099), revision: str | None = None,
                 authorized=Depends(authorize)):
        with psycopg.connect(dsn, row_factory=dict_row, connect_timeout=5) as conn:
            conn.execute('SET TRANSACTION READ ONLY')
            conn.execute('SET LOCAL search_path = pg_catalog, public')
            rows = conn.execute('''
                SELECT to_char(m.period, 'YYYY-MM') AS period, m.revision_number,
                       m.result_id, m.total_kg, m.guest_nights,
                       r.scope1_kg, r.scope2_kg, r.scope3_kg
                FROM public.inventory_months(%s, %s, %s) m
                LEFT JOIN public.emission_results r ON r.id=m.result_id AND r.property_id=%s
                ORDER BY m.period
            ''', (hotel, date(year, 1, 1), date(year, 12, 1), hotel)).fetchall()
        # One statement snapshot. Refuse to silently export another revision after a correction.
        key = hashlib.sha256(f'{hotel}:{year}:{rows}'.encode()).hexdigest()
        if revision is not None and revision != key:
            raise HTTPException(409, 'Inventory changed. Refresh the dashboard before exporting.')
        actuals = [r for r in rows if r['total_kg'] is not None]
        totals = {field: sum((r[field] or 0 for r in actuals), Decimal(0))
                  for field in ('total_kg', 'scope1_kg', 'scope2_kg', 'scope3_kg')}
        nights = sum(r['guest_nights'] or 0 for r in actuals)
        totals['guest_nights'] = nights
        totals['kg_per_guest_night'] = totals['total_kg'] / nights if nights else None
        return {'year': year, 'property_id': str(hotel), 'revision': key, 'months': rows,
                'reported_months': len(actuals), 'totals': totals}

    @app.get('/owner/overview')
    def overview(data=Depends(snapshot)):
        return data

    @app.get('/owner/report.csv')
    def csv_report(data=Depends(snapshot)):
        output = io.StringIO(newline='')
        writer = csv.DictWriter(output, fieldnames=list(data['months'][0]))
        writer.writeheader()
        writer.writerows(data['months'])
        return Response(output.getvalue(), media_type='text/csv',
                        headers={'Content-Disposition': 'attachment; filename="inventory.csv"'})

    @app.get('/owner/report.pdf')
    def pdf_report(data=Depends(snapshot)):
        output = io.BytesIO()
        pdf = canvas.Canvas(output)
        lines = [f"Verified inventory {data['year']} | {hotel}",
                 f"Annual total: {data['totals']['total_kg']:.2f} kg CO2e",
                 f"Reported months: {data['reported_months']}/12. Missing months excluded."]
        for row in data['months']:
            value = 'Missing' if row['total_kg'] is None else f"{row['total_kg']:.2f} kg | revision {row['revision_number']}"
            lines.append(f"{row['period']} | {value}")
        for idx, line in enumerate(lines):
            pdf.drawString(40, 790 - idx * 26, line)
        pdf.save()
        return Response(output.getvalue(), media_type='application/pdf')

    return app


def from_environment():
    return create_app(os.environ['ARROW_OWNER_DSN'], os.environ['ARROW_OWNER_PROPERTY'],
                      os.environ['ARROW_OWNER_TOKEN'])
