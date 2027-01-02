-- Project Arrow R1
-- Local OCR human-confirmation provenance foundation.
-- Only trusted backend confirmation logic may write records.

CREATE TABLE IF NOT EXISTS public.ocr_confirmation_provenance (
    id UUID PRIMARY KEY,
    bill_id UUID NOT NULL UNIQUE
        REFERENCES public.confirmed_utility_bills(id),
    draft_id UUID NOT NULL
        REFERENCES public.ocr_drafts(id),
    property_id UUID NOT NULL
        REFERENCES public.properties(id),
    submission_id UUID NOT NULL
        REFERENCES public.monthly_submissions(id),
    reviewer_user_id UUID NOT NULL
        REFERENCES public.users(id),
    confirmed_at TIMESTAMPTZ NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmation_method VARCHAR(40) NOT NULL
        CHECK (confirmation_method = 'authorized_human_review')
);

REVOKE ALL ON public.ocr_confirmation_provenance
FROM PUBLIC;

REVOKE ALL ON public.ocr_confirmation_provenance
FROM arrow_local_rls_reader;

GRANT SELECT ON public.ocr_confirmation_provenance
TO arrow_local_rls_reader;

ALTER TABLE public.ocr_confirmation_provenance
ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS
ocr_confirmation_provenance_representative_read
ON public.ocr_confirmation_provenance;

CREATE POLICY ocr_confirmation_provenance_representative_read
ON public.ocr_confirmation_provenance
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id =
            NULLIF(current_setting('app.current_user_id', true), '')::uuid
          AND u.is_active = TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id =
              ocr_confirmation_provenance.property_id
    )
);
