-- One name for each kind of change, shared by the activity graph, the feed and its filters.
-- The names must match describeActivity() in saas/public/app.js.
create function notestream.activity_kind(p_action text, p_details jsonb) returns text
language sql immutable set search_path = '' as $$
  select case p_action
    when 'catalog.changed' then case when p_details ? 'free' then 'Free plan' else 'Availability' end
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
  end;
$$;

-- One page of the activity feed, newest first, with the count of every kind across all history for the filter buttons.
create function public.ns_activity(p_kind text default '', p_limit integer default 10, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  perform notestream.require_operator();
  return (
    with feed as (
      select a.id, a.action, a.details, a.occurred_at, u.email actor, w.name workspace_name,
        notestream.activity_kind(a.action, a.details) kind
      from notestream.audit a
      left join auth.users u on u.id = a.actor_id
      left join notestream.workspaces w on w.id = a.workspace_id
    )
    select jsonb_build_object(
      'total', (select count(*) from feed where p_kind = '' or kind = p_kind),
      'counts', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from feed group by kind) c), '{}'::jsonb),
      'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select id, action, details, occurred_at, actor, workspace_name from feed
        where p_kind = '' or kind = p_kind
        order by id desc limit v_limit offset v_offset
      ) r), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.ns_activity(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.ns_activity(text, integer, integer) to authenticated;
revoke all on function notestream.activity_kind(text, jsonb) from public, anon, authenticated, service_role;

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
        notestream.activity_kind(a.action, a.details) as kind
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
