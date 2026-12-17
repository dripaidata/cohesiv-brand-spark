-- Repo Compiled: every hour, ask github-compiled to uninstall the GitHub app wherever it is due.
-- This keeps the promise to disconnect within 24 hours. The call carries no secrets: the function
-- decides what is due, so calling it early or twice does no harm.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Scheduling under the same name replaces the earlier job.
SELECT cron.schedule(
  'compiled-disconnect-sweep',
  '17 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://qlwhoyxetrqwqjridvwn.supabase.co/functions/v1/github-compiled',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "sweep"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
