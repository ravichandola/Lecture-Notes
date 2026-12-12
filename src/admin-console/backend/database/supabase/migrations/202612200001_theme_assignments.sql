-- Theme assignments: one default skin per company workspace, optionally overridden per member, with an optional lock.
create table notestream.theme_assignments (
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  user_id uuid,
  skin text not null check (skin in ('scholar-ascent', 'sunrise-sprint', 'cosmic-desk', 'gotham-noir', 'web-verse',
    'wizarding-hall', 'galactic-saber', 'winterfell-frost', 'neon-edgerunner', 'nichirin-ember', 'cursed-indigo',
    'matcha-sanctuary', 'dualsense-pulse', 'erdtree-gold', 'leviathan-frost', 'vice-horizon', 'sunset-heist',
    'dark-prism', 'heavy-chrome', 'midnight-lofi')),
  locked boolean not null default false,
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, user_id) references notestream.members (workspace_id, user_id) on delete cascade
);
-- A null user_id is the workspace default. Null never equals null in a plain unique index, so each case gets its own partial index.
create unique index theme_workspace_default on notestream.theme_assignments (workspace_id) where user_id is null;
create unique index theme_member_assignment on notestream.theme_assignments (workspace_id, user_id) where user_id is not null;

alter table notestream.theme_assignments enable row level security;
revoke all on notestream.theme_assignments from public, anon, authenticated, service_role;

create function public.ns_theme_assign(p_workspace uuid, p_user uuid, p_skin text, p_locked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
begin
  -- The workspace row lock serializes assignments, so the update-then-insert below cannot race.
  select kind into v_kind from notestream.workspaces where id = p_workspace for update;
  if v_kind is null or not notestream.can_manage(p_workspace) then
    raise sqlstate '42501' using message = 'Workspace administration required.';
  end if;
  if v_kind = 'personal' then raise sqlstate '22023' using message = 'Personal workspaces cannot be themed.'; end if;
  if p_user is not null and not exists (
    select 1 from notestream.members where workspace_id = p_workspace and user_id = p_user
  ) then raise sqlstate '22023' using message = 'Member unavailable.'; end if;

  if p_skin is null then
    delete from notestream.theme_assignments where workspace_id = p_workspace and user_id is not distinct from p_user;
  else
    update notestream.theme_assignments set skin = p_skin, locked = coalesce(p_locked, false),
      updated_by = auth.uid(), updated_at = now()
      where workspace_id = p_workspace and user_id is not distinct from p_user;
    if not found then
      insert into notestream.theme_assignments (workspace_id, user_id, skin, locked, updated_by)
      values (p_workspace, p_user, p_skin, coalesce(p_locked, false), auth.uid());
    end if;
  end if;
  perform notestream.write_audit(p_workspace, 'theme.assigned', jsonb_build_object(
    'user', p_user, 'skin', p_skin, 'locked', coalesce(p_locked, false)));
end;
$$;

create function public.ns_assigned_theme(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from notestream.members where workspace_id = p_workspace and user_id = auth.uid()) then
    raise sqlstate '42501' using message = 'Workspace membership required.';
  end if;
  -- A member's own row sorts before the default row (null user_id), so it wins.
  return (select jsonb_build_object('skin', t.skin, 'locked', t.locked) from notestream.theme_assignments t
    where t.workspace_id = p_workspace and (t.user_id = auth.uid() or t.user_id is null)
    order by t.user_id nulls last limit 1);
end;
$$;

create function public.ns_theme_assignments(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not notestream.can_manage(p_workspace) then raise sqlstate '42501' using message = 'Workspace administration required.'; end if;
  return jsonb_build_object(
    'default', (select jsonb_build_object('skin', t.skin, 'locked', t.locked, 'updatedAt', t.updated_at)
      from notestream.theme_assignments t where t.workspace_id = p_workspace and t.user_id is null),
    'members', coalesce((select jsonb_agg(jsonb_build_object('userId', t.user_id, 'email', u.email, 'skin', t.skin,
      'locked', t.locked, 'updatedAt', t.updated_at) order by lower(u.email), t.user_id)
      from notestream.theme_assignments t left join auth.users u on u.id = t.user_id
      where t.workspace_id = p_workspace and t.user_id is not null), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.ns_theme_assign(uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.ns_theme_assign(uuid, uuid, text, boolean) to authenticated;
revoke all on function public.ns_assigned_theme(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ns_assigned_theme(uuid) to authenticated;
revoke all on function public.ns_theme_assignments(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ns_theme_assignments(uuid) to authenticated;
