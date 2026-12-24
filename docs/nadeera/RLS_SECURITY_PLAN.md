# Nadeera - RLS Security Integration Plan

## Current schema
- users.id: UUID
- property_users.user_id: UUID
- property_users.property_id: UUID
- Auth identity mapping: To be confirmed

## Required security
1. Hotel-level data isolation
2. Role-based permissions
3. Secure authentication mapping
4. Append-only audit history
5. Restricted emission factor updates
6. Fresh approval for corrected submissions

## Proposed implementation
- Confirm Supabase Auth identity mapping.
- Add an explicit Auth user mapping if required.
- Implement RLS in an agreed new migration.
- Restrict access to factor and audit tables.
- Test permissions using real authenticated test roles.
- Verify cross-hotel access is blocked.

## Acceptance tests
- Hotel A cannot read Hotel B data.
- Unauthorized users cannot update factors.
- Application users cannot delete audit events.
- Corrected submissions require fresh approval.
- Historical factor versions remain reproducible.

Status: Design review pending.
