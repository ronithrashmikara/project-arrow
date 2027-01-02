# R1 shared identity mapping: PR #8 / PR #11 compatibility

This is an R1 merge-compatibility change, not a production deployment or six-role approval.
PR #11 is stacked on PR #6 and remains a separate team-owned schema prerequisite.
The reviewed source for CI is PR #11 commit
`4ea413fa6b53beec66e063e1b3c092c487228b38`; this includes the real migrations
`db/migrations/001-009`. Do not duplicate those migrations into R1.

## Migration and merge order

1. Coordinate PR #6 (shared schema) and stacked PR #11 (inventory) with their owners.
   Integrate reviewed prerequisite migrations into the common branch before applying
   R1 policies in staging. PR #8 can be reviewed against the pinned snapshot in CI,
   but must not be deployed against an incomplete shared schema.
2. On a fresh shared PostgreSQL 15+ database, apply `db/migrations/001-009` in order.
   On existing staging, use the migration ledger; do not rerun non-idempotent 008/009.
3. The DB owner provisions `arrow_local_rls_reader` as a non-login, non-superuser,
   non-BYPASSRLS role, without CREATEROLE or CREATEDB. Review other memberships/grants
   and existing permissive policies before rollout. The separate restricted runtime
   login must be NOINHERIT, NOSUPERUSER, NOBYPASSRLS, non-owner and allowed to SET ROLE.
   It needs database CONNECT and membership of the reader, not direct table writes.
   Use an approved secret provisioner (never commit a password).
4. Apply `backend/sql/shared/004_auth_identity_mapping.sql`, then 005, 006, 007, 008.
   004 installs the missing UUID mapping and on fresh schemas the supporting identity,
   property membership, property, submission and canonical OCR read policies.
   006 uses `manual_activity_entries.property_uuid`, not its historical text ID.
   007 requires a mapped active representative membership for reference reads.
   No new privileged role mapping, business workflow, write grant, or legacy Admin
   schema migration is introduced.
5. Test in isolated CI and staging; request re-review from the shared schema owner.
   Do not merge while review has requested changes or required checks have not passed.

Example provisioning (owner only, replace the placeholder role with the approved
runtime login after verifying it is non-owner and cannot bypass RLS):
```sql
CREATE ROLE arrow_local_rls_reader NOLOGIN NOSUPERUSER NOBYPASSRLS
    NOCREATEDB NOCREATEROLE;
-- Provision the dedicated runtime login separately with approved authentication.
GRANT arrow_local_rls_reader TO approved_shared_runtime_login;
GRANT CONNECT ON DATABASE approved_shared_database TO approved_shared_runtime_login;
```
The R1 migrations grant schema USAGE and only the relevant SELECT privileges to
the reader. `shared_rls_cursor` sets a read-only transaction, validates login flags,
sets the local reader role and sets the validated Supabase subject in
`app.current_user_id`. Never expose that role or its credentials to clients.
A GUC is not authentication: only a trusted backend that validated the token can set it.

## Map existing users

The application primary key `users.id` stays unchanged, including every
`property_users.user_id` and historical FK. `auth_user_id` is nullable UUID with a
unique constraint (multiple NULLs allowed); no default and no automatic backfill.
Do not assume that the internal ID equals the Supabase UUID, or match only by
unverified email. The Auth owner must provide the verified subject and the
application owner must confirm the existing internal user. Record the approval
and review mapping duplicates/inactive status; only the trusted DB owner performs
a parameterized mapping transaction, for example:

```sql
BEGIN;
-- Example placeholders, not actual user IDs. Replace using an approved mapping.
UPDATE public.users
SET auth_user_id = :verified_auth_uuid
WHERE id = :confirmed_internal_uuid
  AND auth_user_id IS NULL;
-- Require exactly one row updated; if not, roll back and investigate.
COMMIT;
```
The unique constraint rejects duplicate subject mappings. Do not overwrite an
existing different mapping. Unmapped/inactive accounts have no tenant access.
To revoke the mapping, an approved owner can set auth_user_id to NULL and revoke
Auth sessions per the agreed operational process. Keep privileged role translation
fail-closed. The R1 reader cannot change identity mappings or roles.

## CI and evidence

The workflow `.github/workflows/shared-schema-ci.yml` uses an ephemeral PostgreSQL
service. It checks out the pinned #11 schema snapshot; if the integrated checkout
contains the shared migrations, it uses those instead and fails if 001–009 are
incomplete. It creates the restricted test login and seeds a small number of
synthetic records **before** mapping, applies the real R1 SQL, and verifies:

- original user and property membership keys preserved; multiple unmapped users;
- duplicate subject mapping rejected;
- two mapped active representatives see only their respective property, membership,
  month, energy, manual activity, OCR draft/bill and provenance records;
- inactive, unmapped, no-membership, unknown and missing identities see no tenant
  records; mapped no-membership users may see only their own user row;
- spoofed legacy string property IDs cannot override canonical UUID membership;
  unlinked rows remain hidden;
- the restricted reader cannot write mappings, memberships or submissions or read
  sensitive audit data; reference lookup access requires active representative membership;
- real `shared_rls_cursor` and `get_shared_assignment` against the restricted login.

The Admin CI and synthetic RLS lab remain separate. CI-only credentials are not
live credentials. No external Auth or SMTP calls are made. Actual passing CI run
links must be added to PR #8 after execution; do not claim them before the run.
No production migration performed. Existing live policies, privilege grants,
non-representative roles, MFA, approved backfill, deployment, and rollback remain
separate joint acceptance tasks. Rollback planning: take a backup before staging,
review dependencies on auth_user_id, and prefer disabling activation/removing
mapping access rather than dropping mapped data or the column.
