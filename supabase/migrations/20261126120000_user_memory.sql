-- public.user_memory
--
-- Snapshot of the live table. Do not apply this file to the existing Lumo
-- Supabase project: the table already exists. Use it to recreate the same
-- shape on a new environment.
--
-- Columns and defaults verified 2026-11-29 via PostgREST OpenAPI
-- (GET /rest/v1/, definition user_memory):
--   token_hash text PRIMARY KEY (only required column)
--   usual_breakfast, usual_lunch, usual_dinner text (nullable)
--   likes, dislikes, dietary_restrictions text[] (nullable)
--   recurring_constraints jsonb (nullable)
--   updated_at timestamptz default now()
--
-- Access verified manually against the live catalog 2026-11-29:
--   relrowsecurity = true
--   pg_policies returns zero rows (no permissive policies)
--   role table grants: postgres and service_role only
--   no direct grants to anon or authenticated

CREATE TABLE IF NOT EXISTS public.user_memory (
    token_hash text PRIMARY KEY,
    usual_breakfast text,
    usual_lunch text,
    usual_dinner text,
    likes text[],
    dislikes text[],
    dietary_restrictions text[],
    recurring_constraints jsonb,
    updated_at timestamp with time zone DEFAULT now()
);

COMMENT ON TABLE public.user_memory IS
    'Per-device lasting food facts. token_hash is SHA-256(hex) of the device bearer token.';

COMMENT ON COLUMN public.user_memory.token_hash IS
    'Primary key. SHA-256 hex of the 256-bit device token. Never store the raw token.';

ALTER TABLE public.user_memory ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_memory FROM PUBLIC;
REVOKE ALL ON TABLE public.user_memory FROM anon;
REVOKE ALL ON TABLE public.user_memory FROM authenticated;

GRANT ALL ON TABLE public.user_memory TO postgres;
GRANT ALL ON TABLE public.user_memory TO service_role;
