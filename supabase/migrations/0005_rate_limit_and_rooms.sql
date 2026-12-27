-- Three small gaps, all server side. Run in the Supabase SQL Editor after 0004.
--
-- 1. check_rate_limit counted, then inserted, so requests sent at the same moment all
--    read the same count and all got through. An advisory lock per bucket makes them
--    take turns; it is released when the call ends.
-- 2. Nothing ever called cleanup_rate_limits(), so every address that created or joined
--    a room stayed in rate_limit_events for good. One call in fifty now clears what is
--    older than a day (the longest window is an hour).
-- 3. Members could read their own room's row, token hash included, over PostgREST with
--    the realtime token. Nothing in the browser reads rooms: the page and the API
--    routes use the service role.

create or replace function check_rate_limit(
  p_bucket text,
  p_max int,
  p_window_seconds int
) returns boolean
language plpgsql
as $$
declare
  recent_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_bucket, 0));

  if random() < 0.02 then
    delete from rate_limit_events where created_at < now() - interval '1 day';
  end if;

  select count(*) into recent_count
  from rate_limit_events
  where bucket = p_bucket
    and created_at > now() - (p_window_seconds || ' seconds')::interval;

  if recent_count >= p_max then
    return false;
  end if;

  insert into rate_limit_events (bucket) values (p_bucket);
  return true;
end;
$$;

revoke select on rooms from anon, authenticated;
