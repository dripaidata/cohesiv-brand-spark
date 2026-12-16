-- Compiled runs. One row per finished recap.
-- Stores: the email the person typed, their GitHub username, the year and the recap stats.
-- Never stores: access tokens, code, repo names or commit messages.
-- Only the github-compiled edge function writes here (service role). The public can't read or write it.
CREATE TABLE public.compiled_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 255),
  github_login TEXT NOT NULL CHECK (char_length(github_login) BETWEEN 1 AND 100),
  year INT NOT NULL,
  stats JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX compiled_runs_created_at_idx ON public.compiled_runs (created_at DESC);
CREATE INDEX compiled_runs_email_idx ON public.compiled_runs (lower(email));

REVOKE ALL ON public.compiled_runs FROM anon, authenticated;
GRANT ALL ON public.compiled_runs TO service_role;

ALTER TABLE public.compiled_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Deny public access to Compiled runs"
  ON public.compiled_runs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Daily totals for a quick look in the Supabase table editor.
CREATE VIEW public.compiled_run_counts
WITH (security_invoker = true) AS
SELECT
  date_trunc('day', created_at)::date AS day,
  count(*) AS runs,
  count(DISTINCT lower(email)) AS unique_emails,
  count(DISTINCT lower(github_login)) AS unique_github_users
FROM public.compiled_runs
GROUP BY 1
ORDER BY 1 DESC;

REVOKE ALL ON public.compiled_run_counts FROM anon, authenticated;
GRANT SELECT ON public.compiled_run_counts TO service_role;
