-- Operators must verify an authenticator (aal2) before any platform function runs.
-- Restores the check that 202612110002_disable_operator_mfa.sql removed for local development.
create or replace function notestream.is_operator() returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from notestream.operators where user_id = auth.uid())
    and coalesce(auth.jwt() ->> 'aal' = 'aal2', false);
$$;
