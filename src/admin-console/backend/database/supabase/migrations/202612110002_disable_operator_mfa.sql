-- Temporary local-console policy. Re-enable the aal2 check before production launch.
create or replace function notestream.is_operator() returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from notestream.operators where user_id = auth.uid());
$$;
