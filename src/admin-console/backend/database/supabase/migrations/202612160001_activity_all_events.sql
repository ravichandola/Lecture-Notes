-- The activity feed now includes workspace events (members, access, contract, billing), with the workspace name, not only catalog changes.
create or replace function public.ns_directory(p_search text default '', p_kind text default '', p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  return (
    with matched as (
      select w.id, w.name, w.kind, w.status, w.created_at, c.seats,
        case when w.kind = 'personal' then u.email else owner_user.email end owner_email
      from notestream.workspaces w left join auth.users u on u.id = w.personal_owner
      left join notestream.members owner_member on owner_member.workspace_id = w.id and owner_member.role = 'owner'
      left join auth.users owner_user on owner_user.id = owner_member.user_id
      left join notestream.contracts c on c.workspace_id = w.id
      where (p_kind = '' or w.kind = p_kind) and position(lower(trim(coalesce(p_search, ''))) in lower(w.name || ' ' || coalesce(u.email, owner_user.email, '') || ' ' || coalesce(c.reference, ''))) > 0
    )
    select jsonb_build_object(
      'counts', (select jsonb_build_object('companies', count(*) filter (where kind = 'company'),
        'personal', count(*) filter (where kind = 'personal'), 'suspended', count(*) filter (where status = 'suspended'),
        'pro', (select count(*) from notestream.subscriptions where status in ('active', 'trialing') and period_end > now())) from notestream.workspaces),
      'total', (select count(*) from matched),
      'workspaces', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id) from (
        select m.*, notestream.plan(m.id) plan, (select count(*) from notestream.members where workspace_id = m.id) members
        from matched m order by m.created_at desc, m.id limit 26 offset greatest(p_offset, 0)
      ) d), '[]'::jsonb),
      'audit', coalesce((select jsonb_agg(to_jsonb(a) order by id desc) from (
        select a.id, a.action, a.details, a.occurred_at, u.email actor, a.workspace_id, w.name workspace_name from notestream.audit a
        left join auth.users u on a.actor_id = u.id left join notestream.workspaces w on w.id = a.workspace_id
        order by a.id desc limit 30
      ) a), '[]'::jsonb)
    )
  );
end;
$$;
