# Admin module SOLID design review

This is a scoped review of Nadeera's Admin/GHG module, not a certification of
every teammate's module. The existing HTTP URLs, request bodies and response
shapes are retained. No database migrations are required.

## Call flow

Hotel registration, listing, status, registration verification and reminders:

    React -> FastAPI admin routes -> HotelService -> storage contracts
                                      ^
                                      |
                             FastAPI dependency provider
                                      |
                            PostgresHotelStore

The adapter owns SQL and transaction/cursor lifetime. The service owns
business decisions (eligibility, status validation, reminder rules). For a
hotel update, the row is locked, validated and written within the same
transaction; the adapter commits or rolls back and closes the connection.
The existing PostgreSQL RLS and audit triggers remain in place.

Peer matching: route injects PeerGroupMatcher, which reads active peer groups
through a callable. GHG: EmissionsService takes a FactorLookup callable.
Both policies can be tested with in-memory inputs rather than DB access.

## SOLID examples for viva

| Principle | Concrete implementation | Limit |
|---|---|---|
| Single Responsibility | routes handle HTTP, HotelService handles business rules, repository handles SQL; GHG engine and unit conversion separate | Other modules still have direct CRUD route-to-repository calls. |
| Open/Closed | New storage adapter or active-group reader can be injected without changing hotel eligibility or matching logic | New domain rules can still require business-service changes. |
| Liskov Substitution | MemoryHotelStore implements the same method contracts as PostgresHotelStore; tests exercise service behavior with that substitute | The in-memory tests alone do not demonstrate production adapter behavior under concurrency. |
| Interface Segregation | HotelReader, HotelWriter and HotelChangeSession express distinct read/write/transaction capabilities; GHG only needs FactorLookup | Other modules' storage contracts are not exhaustively reviewed. |
| Dependency Inversion | HotelService takes reader, writer and a clock; composition is in get_hotel_service; PeerGroupMatcher accepts a reader | CRUD, auth and legacy audit code have remaining concrete dependencies. |

## Evidence

- `backend/tests/test_admin_service.py`: approval policy, transaction ordering,
  invalid verification, missing hotel, no-op, injected clock, registration,
  and peer-group matching.
- Existing database integration and browser tests cover real hotel CRUD,
  registration, authorization, reminders and audit history.
- Existing GHG tests cover the interchangeable factor lookup.

Run from backend:

    python -m unittest discover -s tests -v

Run the integration suite only against a dedicated arrow_test_* database
initialized with the CI test fixture; never the application database.

## Viva exercise

Open `app/admin/service.py`, explain why it does not import psycopg2, and
explain the injection in `app/admin/routes.py`. Change the date supplied to
the in-memory test in a disposable branch, observe the expired-registration
result, and restore the test. Explain why the lock and update must use the
same database transaction.
