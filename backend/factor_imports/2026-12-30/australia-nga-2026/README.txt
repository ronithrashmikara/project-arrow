PROJECT ARROW - AUSTRALIA NGA 2026 SOURCE FACTORS
================================================
51 new DRAFT records: fuel 21, waste 11, electricity 9, diesel 5,
petrol 2, LPG 2, kerosene 1.

Source: DCCEEW 2026, Australian National Greenhouse Accounts Factors,
Department of Climate Change, Energy, the Environment and Water,
Canberra, August. CC BY 4.0.
https://www.dcceew.gov.au/sites/default/files/documents/national-greenhouse-accounts-factors-2026.pdf
https://creativecommons.org/licenses/by/4.0/
Adaptations: shortened names, specific Arrow category/scope, unit conversions,
and explicit source references and applicability notes. Tables 1,4,5,8,9,15,16.

These are Australian reference factors, NOT Sri Lankan grid or landfill
defaults, and not project-approved. Fuel factors use source gross calorific
value conversions; do NOT apply an additional NCV conversion. Combustion is
direct Scope 1; electricity is location-based Scope 2; landfill is lifetime
Scope 3 without landfill gas capture. Mobile and stationary factors are
distinct. No upstream, biomass or missing-value factors were introduced.
Mixed and individual waste factors are alternatives, not additive for the
same waste. No arbitrary validity dates are added. No water/laundry records
in this wave. Ensure applicable reporting dates before approval.

Compared against the prior 3,066-row export plus the 216 ADEME import CSV.
No exact duplicate code/version or name/unit/value detected. This does not
prove semantic uniqueness; the live import checks keys again.

Run from the extracted directory in PowerShell:
  psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=false -f ".\Import-Australia-DRAFT.sql"
Review preview (expect 51 records to insert on first import and no errors).
  psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=true -f ".\Import-Australia-DRAFT.sql"
  psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -f ".\Verify-Australia.sql"

The import defaults to rollback/preview. Only apply=true inserts. Existing
APPROVED rows protected; identical keys skipped; differing keys abort.
Expected total if previous counts have not changed: 3333 (3314 DRAFT,19 APPROVED).
Do not auto-approve or use these for official Sri Lankan reporting.
Source values and CSV validations checked; SQL adapted from previous working
import. Not executed against your live PostgreSQL or tested in this environment.
No application source code, Git commits or database credentials changed.
