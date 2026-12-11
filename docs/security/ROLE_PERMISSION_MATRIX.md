# Project Arrow — proposed role permission matrix

Review status: proposed module-level access contract. Current R1 behavior is listed separately. Default deny. A = administrative action, R = read, C = create, U = update, V = verify. Scope restrictions apply to every action, including exports, direct API calls and object downloads. A dash means deny unless a later, reviewed requirement explicitly grants a narrow permission.

| Resource | Admin (AAL2) | Owner | Representative | Verifier | Policy analyst | Researcher |
|---|---|---|---|---|---|---|
| Own identity/session | R | R | R | R | R | R |
| Account/role administration | A | - | - | - | - | - |
| Hotel registry | A | R own | R assigned | R minimal assigned | - | - |
| Registration verification | A | - | - | - | - | - |
| Factor library management | A | - | - | - | - | - |
| Approved factor calculation | execute | execute | execute | execute | - | - |
| Classifier suggestions | execute | - | execute | - | - | - |
| Raw OCR/bill evidence | - by default | - | C/R own tenant | R assigned submission only | - | - |
| Draft activity | - | - | C/R/U same tenant, draft only | - | - | - |
| Submission workflow | - | R own verified summary | submit own; R own | R/V assigned | - | - |
| Verified GHG results | - by default | R own | R own | R assigned | R released aggregate | R approved dataset |
| Owner forecasts / budget | - | C/R/U own | - | - | - | - |
| Verification decision | - | R own outcome | R own outcome | V assigned; no raw edit | - | - |
| Peer rule management | A | - | - | - | - | - |
| Admin audit | R | - | - | - | - | - |
| Resource audit | - by default | R own safe events | R own safe events | R assigned safe events | - | - |
| Consent / access requests | review own admin tasks | own consent | - | - | approved purpose | own requests |
| Research export | - by default | - | - | - | approved aggregates | approved deidentified releases |
| Policy/LLM assistant | - by default | scoped own if agreed | - | - | scoped aggregate | scoped release |

**Current R1 behavior (not the entire matrix):** in Supabase mode, protected Admin endpoints require active ADMIN and AAL2. Non-admin OWNER, REPRESENTATIVE, VERIFIER can POST /ghg/calculate; REPRESENTATIVE can POST /classifier/predict and /classifier/predict-batch. /auth/session reports own session/assignment. Other non-admin access is denied by this Admin middleware. Existing factor RLS grants authenticated context access to approved factors, not arbitrary raw module tables; review with team to narrow grants/role checks where required. Never change current R1 middleware to allow routes belonging to another module just because they appear in this matrix.

## Team decisions still needed

- Ronith: owner dashboard safe projection, read-only verified aggregates, approved forecast inputs.
- Sithum: property_id -> hotel ID mapping, OCR draft/bill/manual entry API scope, server-controlled confirmation actor, audit naming collision.
- Savinthi: assignment and evidence scope, state changes, no self-approval unless explicitly approved; audit ownership.
- Akarsha: aggregation/release contract, suppression, consent, research export and assistant tool restrictions.
- Nadeera: role matrix coordinator, reusable RLS patterns, audit contract, R1 security regression and shared integration checklist.

Treat raw evidence access as separate from verified summary access. No all-tenant permission is implied by ADMIN or VERIFIER; additional support access would require explicit requirements, logging and approval.
