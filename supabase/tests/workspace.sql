-- Run against an isolated Supabase Postgres or the stand-alone test harness.
\set ON_ERROR_STOP on
begin;
create function pg_temp.assert(p_ok boolean, p_message text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception '%', p_message; end if;
end;
$$;
insert into auth.users (id, email, email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001', 'operator@example.test', now()),
 ('00000000-0000-4000-8000-000000000002', 'owner@example.test', now()),
 ('00000000-0000-4000-8000-000000000003', 'other@example.test', now()),
 ('00000000-0000-4000-8000-000000000004', 'employee@example.test', now());
insert into notestream.operators values ('00000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal1"}', true);
select pg_temp.assert((public.ns_account() ->> 'operatorMfaNeeded')::boolean, 'operator requires MFA');
do $$ begin
  perform public.ns_directory();
  raise exception 'an aal1 session was allowed into the operator console';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select public.ns_create_company('Acorn Learning', 'owner@example.test', jsonb_build_object(
 'reference', 'ACORN-1', 'amount_minor', 199900, 'currency', 'INR', 'cadence', 'year', 'seats', 2,
 'starts_at', now() - interval '1 day', 'ends_at', now() + interval '1 year', 'grants', array['capture','studio','ask','exams'])) as company \gset
select (:'company'::jsonb ->> 'id') as company_id, (:'company'::jsonb ->> 'token') as owner_invite \gset
select public.ns_create_company('Elm Learning', 'other@example.test', jsonb_build_object(
 'reference', 'ELM-1', 'amount_minor', 300000, 'currency', 'INR', 'cadence', 'year', 'seats', 1,
 'starts_at', now() - interval '1 day', 'ends_at', now() + interval '1 year', 'grants', array['studio'])) as other \gset
select (:'other'::jsonb ->> 'id') as other_id, (:'other'::jsonb ->> 'token') as other_invite \gset
select pg_temp.assert(jsonb_array_length(public.ns_directory('ACORN-1')->'workspaces') = 1, 'contract reference search');
select pg_temp.assert(public.ns_workspace(:'company_id')->'features' ? 'ask', 'contract entitlement granted');
select public.ns_workspace_action(:'company_id', 'workspace-feature', '{"feature":"studio","enabled":false}');
select pg_temp.assert(not (public.ns_workspace(:'company_id')->'features' ? 'ask'), 'studio dependency denied');
select public.ns_workspace_action(:'company_id', 'workspace-feature', '{"feature":"studio","enabled":null}');
select public.ns_catalog_toggle('ask', false);
select pg_temp.assert(not (public.ns_workspace(:'company_id')->'features' ? 'ask'), 'global disable overrides contract');
select public.ns_catalog_toggle('ask', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","aal":"aal1"}', true);
select public.ns_accept_invite(:'other_invite');
select set_config('ns_test.company', :'company_id', true);
select set_config('ns_test.invite', :'owner_invite', true);
do $$ begin
  perform public.ns_accept_invite(current_setting('ns_test.invite'));
  raise exception 'wrong verified email accepted an invitation';
exception when invalid_parameter_value then null;
end $$;
do $$ begin
  perform public.ns_workspace(current_setting('ns_test.company')::uuid);
  raise exception 'another company was readable';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from notestream.workspaces;
  raise exception 'authenticated role could read private tables';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal1"}', true);
select public.ns_accept_invite(:'owner_invite');
select public.ns_issue_invite(:'company_id', 'employee@example.test', 'member') as employee_invite \gset
do $$ begin
  perform public.ns_issue_invite(current_setting('ns_test.company')::uuid, 'extra@example.test', 'member');
  raise exception 'pending seat reservation was ignored';
exception when invalid_parameter_value then null;
end $$;
do $$ begin
  perform public.ns_workspace_action(current_setting('ns_test.company')::uuid, 'workspace-feature', '{"feature":"ask","enabled":true}');
  raise exception 'a tenant owner changed a commercial feature';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.ns_checkout_attempt(current_setting('ns_test.company')::uuid, auth.uid(), 'price_self');
  raise exception 'authenticated role could call the privileged billing RPC';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}', true);
select public.ns_accept_invite(:'employee_invite');
select public.ns_personal_workspace() as personal_id \gset
select pg_temp.assert(public.ns_personal_workspace() = :'personal_id'::uuid, 'personal workspace provisioning is idempotent');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select public.ns_workspace_action(:'company_id', 'member-feature', '{"user":"00000000-0000-4000-8000-000000000004","feature":"ask","enabled":false}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}', true);
select pg_temp.assert(not exists (select from jsonb_array_elements(public.ns_account()->'workspaces') w where w->>'id' = :'company_id' and (w->'features') ? 'ask'), 'member override takes effect');
select pg_temp.assert(not exists (select from jsonb_array_elements(public.ns_account()->'workspaces') w where w->>'id' = :'personal_id' and (w->'features') ? 'exams'), 'Free excludes Exam Planner');

set local role service_role;
select set_config('request.jwt.claims', '{}', true);
select (public.ns_checkout_attempt(:'personal_id', '00000000-0000-4000-8000-000000000004', 'price_month') ->> 'id') as attempt \gset
select public.ns_sync_subscription('evt_active', :'attempt', 'price_month', 'sub_first', 'cus_first', 'active', now() + interval '1 month', false, 2);
select public.ns_sync_subscription('evt_old', :'attempt', 'price_month', 'sub_first', 'cus_first', 'past_due', now(), false, 1);
select public.ns_sync_subscription('evt_active', :'attempt', 'price_month', 'sub_first', 'cus_first', 'past_due', now(), false, 3);
reset role;
select pg_temp.assert(notestream.plan(:'personal_id') = 'pro', 'paid access survives duplicate and stale events');
set local role service_role;
select pg_temp.assert(public.ns_checkout_link(:'attempt', 'sub_first', 'https://rzp.example/1') ->> 'checkout_url' = 'https://rzp.example/1', 'payment page stored');
select pg_temp.assert(public.ns_checkout_link(:'attempt', 'sub_other', 'https://rzp.example/2') ->> 'checkout_url' = 'https://rzp.example/1', 'first payment page wins');
select public.ns_sync_subscription('evt_scheduled', :'attempt', 'price_month', 'sub_first', 'cus_first', 'active', now() + interval '1 month', true, 3);
select public.ns_sync_subscription('evt_after_schedule', :'attempt', 'price_month', 'sub_first', 'cus_first', 'active', now() + interval '1 month', false, 4);
reset role;
select pg_temp.assert((select cancel_at_period_end from notestream.subscriptions where external_subscription = 'sub_first'), 'later events keep the scheduled cancellation');
set local role service_role;
select public.ns_sync_subscription('evt_cancel', :'attempt', 'price_month', 'sub_first', 'cus_first', 'canceled', now(), false, 5);
select public.ns_sync_subscription('evt_stale_active', :'attempt', 'price_month', 'sub_first', 'cus_first', 'active', now() + interval '1 month', false, 6);
reset role;
select pg_temp.assert(notestream.plan(:'personal_id') = 'free', 'terminal cancellation cannot restore paid access');
set local role anon;
select pg_temp.assert(not (public.ns_free_features() ? 'exams') and public.ns_free_features() ? 'player', 'public Free list');
do $$ begin
  perform public.ns_catalog_plan('exams', true);
  raise exception 'anonymous caller changed the plan';
exception when insufficient_privilege then null;
end $$;
reset role;
update notestream.features set free = true where key = 'exams';
select pg_temp.assert(public.ns_free_features() ? 'exams', 'Free list follows the catalog');
update notestream.features set free = false where key = 'studio';
select pg_temp.assert(not (public.ns_free_features() ? 'exams') and not (public.ns_free_features() ? 'ask'), 'dependent features follow Study Studio');
update notestream.contracts set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' where workspace_id = :'company_id';
select pg_temp.assert(notestream.effective_features(:'company_id') = '{}'::text[], 'expired contract revokes access');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select pg_temp.assert(jsonb_array_length(public.ns_activity_series(30)->'days') = 30, 'activity graph covers 30 days');
select pg_temp.assert((public.ns_activity_series(30)->>'workspaces')::int >= 2, 'activity graph counts workspaces');
select pg_temp.assert((public.ns_activity_series(30)->'days'->-1->>'total')::int = (public.ns_activity_series(30)->>'workspaces')::int, 'total workspaces reaches the current count');
select pg_temp.assert((public.ns_activity_series(30)->'days'->-1->'events') ? 'Members' and (public.ns_activity_series(30)->'days'->-1->'events') ? 'Contract', 'activity graph groups events by kind');
reset role;
set local role anon;
do $$ begin
  perform public.ns_activity_series(30);
  raise exception 'anonymous caller read the activity graph';
exception when insufficient_privilege then null;
end $$;
reset role;
reset role;
insert into notestream.checkout_attempts (id, workspace_id, price_id) values ('00000000-0000-4000-8000-0000000000aa', :'company_id', 'price_test');
insert into notestream.subscriptions (workspace_id, attempt_id, external_subscription, external_customer, status, period_end, cancel_at_period_end)
  values (:'company_id', '00000000-0000-4000-8000-0000000000aa', 'sub_test', 'cus_test', 'active', now() + interval '30 days', false);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select pg_temp.assert((public.ns_activity_series(30)->'days'->-1->>'pro')::int = 1, 'active subscription counts as Pro today');
reset role;
update notestream.subscriptions set status = 'cancelled' where workspace_id = :'company_id';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select pg_temp.assert((public.ns_activity_series(30)->'days'->-1->>'pro')::int = 0, 'cancelled subscription leaves the Pro count');
reset role;
select pg_temp.assert((select count(*) from notestream.subscription_history where workspace_id = :'company_id') >= 2, 'subscription changes are recorded');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select pg_temp.assert(jsonb_array_length(public.ns_activity('', 2, 0)->'rows') = 2, 'activity page respects the row count');
select pg_temp.assert(jsonb_array_length(public.ns_activity('', 50, 0)->'rows') >= 2, 'activity page lists events');
select pg_temp.assert((public.ns_activity('', 50, 0)->>'total')::int >= 2, 'activity total counts every event');
select pg_temp.assert(not exists (select 1 from jsonb_array_elements(public.ns_activity('Members', 50, 0)->'rows') r where r->>'action' not like 'invite%' and r->>'action' not in ('remove-member','revoke-invite')), 'activity kind filter');
select pg_temp.assert((public.ns_activity('', 1, 1)->'rows'->0->>'id') <> (public.ns_activity('', 1, 0)->'rows'->0->>'id'), 'activity offset pages through');
reset role;
set local role anon;
do $$ begin
  perform public.ns_activity('', 10, 0);
  raise exception 'anonymous caller read the activity feed';
exception when insufficient_privilege then null;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true);
select pg_temp.assert((public.ns_activity('', 50, 0, to_char(((now() at time zone 'Asia/Kolkata')::date), 'YYYY-MM-DD'))->>'total')::int >= 2, 'activity feed narrows to today');
select pg_temp.assert((public.ns_activity('', 50, 0, '2000-01-01')->>'total')::int = 0, 'activity feed day with no events is empty');
reset role;
rollback;
