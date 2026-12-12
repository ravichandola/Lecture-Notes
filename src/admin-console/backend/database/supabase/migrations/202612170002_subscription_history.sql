-- Keeps every change to a subscription, so the activity graph can count active Pro workspaces for each day.
-- Existing subscriptions are recorded from their checkout attempt, the earliest moment they can be dated to.
-- Their status is the current one, so Pro days before this migration are approximate.
create table notestream.subscription_history (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  status text not null,
  period_end timestamptz not null,
  changed_at timestamptz not null default now()
);
create index subscription_history_latest on notestream.subscription_history (workspace_id, changed_at desc, id desc);
alter table notestream.subscription_history enable row level security;
revoke all on notestream.subscription_history from public, anon, authenticated, service_role;

create function notestream.record_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into notestream.subscription_history (workspace_id, status, period_end) values (old.workspace_id, 'removed', old.period_end);
    return old;
  end if;
  if tg_op = 'UPDATE' and (old.status, old.period_end) is not distinct from (new.status, new.period_end) then
    return new;
  end if;
  insert into notestream.subscription_history (workspace_id, status, period_end) values (new.workspace_id, new.status, new.period_end);
  return new;
end;
$$;

create trigger record_subscription after insert or update or delete on notestream.subscriptions
for each row execute function notestream.record_subscription();

insert into notestream.subscription_history (workspace_id, status, period_end, changed_at)
select s.workspace_id, s.status, s.period_end, a.created_at
from notestream.subscriptions s join notestream.checkout_attempts a on a.id = s.attempt_id;

-- Daily series for the platform activity graph. Days are Indian calendar days (Asia/Kolkata).
-- The kind names must match describeActivity() in saas/public/app.js.
create or replace function public.ns_activity_series(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_start date := v_today - (v_days - 1);
  v_from timestamptz := v_start::timestamp at time zone 'Asia/Kolkata';
  v_before integer;
begin
  perform notestream.require_operator();
  select count(*) into v_before from notestream.workspaces where created_at < v_from;
  return (
    with days as (
      select (v_start + g)::date as sday from generate_series(0, v_days - 1) g
    ),
    events as (
      select (a.occurred_at at time zone 'Asia/Kolkata')::date as sday,
        case a.action
          when 'catalog.changed' then case when a.details ? 'free' then 'Free plan' else 'Availability' end
          when 'workspace-feature' then 'Access'
          when 'member-feature' then 'Access'
          when 'status' then 'Workspace'
          when 'workspace.created' then 'Workspace'
          when 'contract.saved' then 'Contract'
          when 'subscription.updated' then 'Billing'
          when 'invite.issued' then 'Members'
          when 'invite.accepted' then 'Members'
          when 'revoke-invite' then 'Members'
          when 'remove-member' then 'Members'
          else 'Other'
        end kind
      from notestream.audit a
      where a.occurred_at >= v_from
    ),
    kinds as (
      select sday, jsonb_object_agg(kind, n) parts from (select sday, kind, count(*) n from events group by sday, kind) k group by sday
    ),
    created as (
      select (w.created_at at time zone 'Asia/Kolkata')::date as sday, count(*) n
      from notestream.workspaces w where w.created_at >= v_from group by sday
    ),
    series as (
      select d.sday, coalesce(c.n, 0) created,
        (select count(*) from (
          select distinct on (h.workspace_id) h.status, h.period_end
          from notestream.subscription_history h
          where h.changed_at < ((d.sday + 1)::timestamp at time zone 'Asia/Kolkata')
          order by h.workspace_id, h.changed_at desc, h.id desc
        ) latest
        where latest.status in ('active', 'trialing') and latest.period_end > ((d.sday + 1)::timestamp at time zone 'Asia/Kolkata')
        ) pro
      from days d left join created c on c.sday = d.sday
    )
    select jsonb_build_object(
      'from', v_start,
      'to', v_today,
      'days', coalesce((select jsonb_agg(jsonb_build_object(
          'day', r.sday,
          'events', coalesce(k.parts, '{}'::jsonb),
          'created', r.created,
          'total', r.total,
          'pro', r.pro
        ) order by r.sday)
        from (select sday, created, pro, v_before + sum(created) over (order by sday) total from series) r
        left join kinds k on k.sday = r.sday), '[]'::jsonb),
      'workspaces', (select count(*) from notestream.workspaces),
      'pro', (select count(*) from notestream.subscriptions where status in ('active', 'trialing') and period_end > now())
    )
  );
end;
$$;

revoke all on function public.ns_activity_series(integer) from public, anon, authenticated, service_role;
grant execute on function public.ns_activity_series(integer) to authenticated;
