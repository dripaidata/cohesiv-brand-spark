-- GitHub Wrapped runs. One row per finished recap.
-- Stores: the email the person typed, their GitHub username, the year and the recap stats.
-- Never stores: access tokens, code, repo names or commit messages.
-- Only the github-wrapped edge function writes here (service role). The public can't read or write it.
CREATE TABLE public.wrapped_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 255),
  github_login TEXT NOT NULL CHECK (char_length(github_login) BETWEEN 1 AND 100),
  year INT NOT NULL,
  stats JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX wrapped_runs_created_at_idx ON public.wrapped_runs (created_at DESC);
CREATE INDEX wrapped_runs_email_idx ON public.wrapped_runs (lower(email));

REVOKE ALL ON public.wrapped_runs FROM anon, authenticated;
GRANT ALL ON public.wrapped_runs TO service_role;

ALTER TABLE public.wrapped_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Deny public access to GitHub Wrapped runs"
  ON public.wrapped_runs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Daily totals for a quick look in the Supabase table editor.
CREATE VIEW public.wrapped_run_counts
WITH (security_invoker = true) AS
SELECT
  date_trunc('day', created_at)::date AS day,
  count(*) AS runs,
  count(DISTINCT lower(email)) AS unique_emails,
  count(DISTINCT lower(github_login)) AS unique_github_users
FROM public.wrapped_runs
GROUP BY 1
ORDER BY 1 DESC;

REVOKE ALL ON public.wrapped_run_counts FROM anon, authenticated;
GRANT SELECT ON public.wrapped_run_counts TO service_role;
