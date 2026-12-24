"""Read-only database readiness checks for Project Arrow migration 001-007.

IMPORTANT: Metadata checks are NOT a substitute for authenticated, cross-tenant RLS
security tests. Nothing in this module modifies a database.
"""
from dataclasses import dataclass
from typing import Sequence

EXPECTED_TABLES = (
    "users", "properties", "property_users", "monthly_submissions",
    "energy_entries", "water_entries", "evidence", "factor_versions",
    "emission_factors", "emission_results", "verifications", "audit_logs",
)
PROPERTY_TABLES = (
    "properties", "property_users", "monthly_submissions", "energy_entries",
    "water_entries", "evidence", "emission_results", "verifications",
    "audit_logs",
)

@dataclass(frozen=True)
class Diagnostic:
    code: str
    state: str  # PASS, WARN, FAIL
    message: str


def inspect_schema(connection) -> list[Diagnostic]:
    """Inspect only catalogue metadata using a read-only connection.

    Runs queries even where RLS is missing, without touching hotel records.
    Call from an isolated development/test environment with a non-superuser role.
    """
    findings = []
    with connection.cursor() as cur:
        cur.execute("""
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        """)
        actual = {r[0] for r in cur.fetchall()}
        missing = set(EXPECTED_TABLES) - actual
        findings.append(Diagnostic("SCHEMA_TABLES", "FAIL" if missing else "PASS",
             "Missing tables: " + ", ".join(sorted(missing)) if missing else
             "Expected integration tables present"))

        cur.execute("""
            SELECT tablename, rowsecurity
            FROM pg_catalog.pg_tables
            WHERE schemaname = 'public'
        """)
        rls = {name: bool(enabled) for name,enabled in cur.fetchall()}
        not_enabled = sorted(t for t in PROPERTY_TABLES if not rls.get(t, False))
        findings.append(Diagnostic("RLS_ENABLED", "WARN" if not_enabled else "PASS",
            "RLS not enabled: " + ", ".join(not_enabled) if not_enabled else
            "RLS enabled on checked property tables (policies still need testing)"))

        cur.execute("""
            SELECT tablename, policyname FROM pg_catalog.pg_policies
            WHERE schemaname = 'public'
        """)
        policies = {name for name, _ in cur.fetchall()}
        no_policy = sorted(t for t in PROPERTY_TABLES if t not in policies)
        findings.append(Diagnostic("RLS_POLICIES", "WARN" if no_policy else "PASS",
            "No policies found: " + ", ".join(no_policy) if no_policy else
            "At least one policy exists for each checked table (not a proof of safety)"))

        cur.execute("""
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'users'
        """)
        user_columns = {r[0] for r in cur.fetchall()}
        findings.append(Diagnostic("AUTH_MAPPING", "WARN",
            ("auth_user_id column exists; verify it maps to auth.users.id and is protected"
             if "auth_user_id" in user_columns else
             "No auth_user_id column: confirm users.id = auth.uid() or another approved mapping")))

        cur.execute("""
            SELECT conname FROM pg_catalog.pg_constraint
            WHERE conrelid = to_regclass('public.emission_results')
        """)
        constraints = {r[0] for r in cur.fetchall()}
        is_legacy_unique = "uq_emission_results_submission_version" in constraints
        findings.append(Diagnostic("REVISION_MODEL", "WARN" if is_legacy_unique else "WARN",
            "Legacy unique (submission_id, factor_version_id) exists; explicit revision support still needs agreement"
            if is_legacy_unique else
            "Check current submission revision/verification model with Ronith and Savinthi"))

        cur.execute("""
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'factor_versions'
        """)
        factor_columns = {r[0] for r in cur.fetchall()}
        findings.append(Diagnostic("FACTOR_APPROVAL", "WARN",
            "Check approval workflow; is_active/published_at do not prove client approval. Columns: "
            + ", ".join(sorted(factor_columns))))
    return findings


def format_report(items: Sequence[Diagnostic]) -> str:
    return "\n".join(f"[{x.state}] {x.code}: {x.message}" for x in items)
