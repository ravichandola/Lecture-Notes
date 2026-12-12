-- Activity feed can be narrowed to one Indian calendar day (the graph's bar click).
drop function public.ns_activity(text, integer, integer);

-- One page of the activity feed, newest first, with the count of every kind across all history for the filter buttons.
create function public.ns_activity(p_kind text default '', p_limit integer default 10, p_offset integer default 0, p_day text default '') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_day date := nullif(p_day, '')::date;
begin
  perform notestream.require_operator();
  return (
    with feed as (
      select a.id, a.action, a.details, a.occurred_at, u.email actor, w.name workspace_name,
        notestream.activity_kind(a.action, a.details) kind,
        (a.occurred_at at time zone 'Asia/Kolkata')::date as sday
      from notestream.audit a
      left join auth.users u on u.id = a.actor_id
      left join notestream.workspaces w on w.id = a.workspace_id
    )
    select jsonb_build_object(
      'total', (select count(*) from feed where (p_kind = '' or kind = p_kind) and (v_day is null or sday = v_day)),
      'counts', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from feed group by kind) c), '{}'::jsonb),
      'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select id, action, details, occurred_at, actor, workspace_name from feed
        where (p_kind = '' or kind = p_kind) and (v_day is null or sday = v_day)
        order by id desc limit v_limit offset v_offset
      ) r), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function notestream.activity_kind(text, jsonb) from public, anon, authenticated, service_role;

revoke all on function public.ns_activity(text, integer, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.ns_activity(text, integer, integer, text) to authenticated;
