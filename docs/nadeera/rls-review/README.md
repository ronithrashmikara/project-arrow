# Project Arrow — Nadeera Step 52: RLS review package

**Status: CODE REVIEW ONLY. Do not execute the migration against a real database yet.**

The draft is based on the shared PR #6 `001–007` schema, and specifically targets Issue #3 (per-hotel access). Its assumed user identity mapping (`public.users.id = auth.users.id`) **has not been confirmed**. The migration starts with a guard that raises an error unless the database session has been explicitly set to the approved `direct_uuid` mapping. This guard is not a replacement for a security review.

## Contents

- `sql/00_preflight_readonly.sql`: read-only metadata query to run in Supabase SQL Editor **on development DB only**.
- `sql/008_nadeera_rls_REVIEW_ONLY.sql`: proposed read-only property RLS, protection of legacy nullable `property_uuid`, factor edit restrictions, and blocked direct client access to sensitive audit records.
- `tests/test_rls_draft.py`: eight **static** checks; they cannot prove RLS is secure in the real database.

## Run static tests (PowerShell)

```powershell
cd 'C:\dev\workspace\nadeera_step52_rls'
python -m unittest discover -s tests -v
```

## Carefully review before use

1. Confirm with Ronith/Sithum whether `public.users.id` is the Supabase Auth UUID. If a separate `auth_user_id` is agreed, **revise the helper and users/membership policies before running**.
2. Coordinate migration number (`008` is a placeholder; other branches may already use it).
3. Check existing RLS policies and grants. PostgreSQL policies are **permissive by default and combine with OR**, so an existing broad policy could bypass these new restrictions. Inspect and remove conflicting policies under review.
4. The helper uses SECURITY DEFINER. Its function owner must be a trusted migration role and `arrow_private` must not be an exposed API schema. Test for privilege escalation.
5. Current draft implements **read** access only. It intentionally omits client write policies and does not implement an approval/revision state machine. Service-role operations can bypass RLS and must be separately authorized.
6. This draft is **not complete security**: `notifications`, `consents`, `import_jobs`, `reports`, analytics views, Supabase Storage, analyst/researcher, MFA, and approval flow need additional review/tests.
7. Authenticated cross-hotel tests must use **real low-privilege test sessions**, not a service-role/admin connection. Also test inserts/updates, not just reads.
8. Avoid running in a production database. The file contains DDL operations (policies, functions, grants); `00_preflight_readonly.sql` is the safe nonmutating inspection script.

## Team-ready note

> I prepared a guarded RLS draft using the PR #6 property membership bridge. Before implementation, please confirm whether public.users.id equals auth.users.id or we need auth_user_id, and reserve a migration number. The draft enforces property-level reads and blocks direct client audit access and factor writes but still requires real authenticated cross-hotel tests, revision approval logic, and Supabase Storage policy review.
