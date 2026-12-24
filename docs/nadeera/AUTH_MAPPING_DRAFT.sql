-- Project Arrow - Proposed Supabase Auth Mapping
-- REVIEW ONLY: Do not execute before integration approval.

ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS auth_user_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS
idx_users_auth_user_id
ON public.users(auth_user_id);

-- Future decision:
-- Whether auth_user_id should reference auth.users(id)
-- depends on the agreed Supabase authentication setup.
