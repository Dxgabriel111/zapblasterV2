-- Enable pg_cron and pg_net extensions (required for server-side scheduling)
-- pg_cron: available in Supabase Dashboard → Settings → Database → Extensions
-- pg_net: usually already enabled; enable via Extensions if not
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- Schedule the check-scheduled Edge Function to run every minute
-- This makes scheduled campaigns fire even when the browser is closed
select cron.schedule(
  'fire-scheduled-campaigns',   -- job name
  '* * * * *',                  -- every minute
  $$
  select net.http_post(
    url     := 'https://usruayscvslclywtsakf.supabase.co/functions/v1/check-scheduled',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVzcnVheXNjdnNsY2x5d3RzYWtmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg3MTE5MzIsImV4cCI6MjA5NDI4NzkzMn0.8izXVSh_XLmz5wtUQG44c4WXWqRTZnf1N4k6_TGn3V8"}'::jsonb,
    body    := '{}'::jsonb
  ) as request_id;
  $$
);
