-- Theme sales: operators decide which plans include each theme, and can grant or withhold one theme for one workspace.
-- Only the non-franchise themes are listed here. The check keeps franchise themes from ever being sold or granted.
create table notestream.themes (
  id text primary key check (id in ('scholar-ascent', 'sunrise-sprint', 'cosmic-desk', 'wizarding-hall', 'galactic-saber',
    'winterfell-frost', 'neon-edgerunner', 'nichirin-ember', 'cursed-indigo', 'matcha-sanctuary', 'dualsense-pulse',
    'erdtree-gold', 'vice-horizon', 'sunset-heist', 'heavy-chrome', 'midnight-lofi')),
  available boolean not null default true,
  free boolean not null default true,
  pro boolean not null default true
);
insert into notestream.themes (id) values ('scholar-ascent'), ('sunrise-sprint'), ('cosmic-desk'), ('wizarding-hall'),
  ('galactic-saber'), ('winterfell-frost'), ('neon-edgerunner'), ('nichirin-ember'), ('cursed-indigo'), ('matcha-sanctuary'),
  ('dualsense-pulse'), ('erdtree-gold'), ('vice-horizon'), ('sunset-heist'), ('heavy-chrome'), ('midnight-lofi');

-- A per-workspace add-on: true grants the theme, false withholds it, no row follows the plan.
create table notestream.workspace_themes (
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  theme text not null references notestream.themes,
  granted boolean not null,
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, theme)
);

alter table notestream.themes enable row level security;
alter table notestream.workspace_themes enable row level security;
revoke all on notestream.themes, notestream.workspace_themes from public, anon, authenticated, service_role;

-- Resolves like effective_features: a suspended or lapsed workspace gets nothing, even with a grant.
-- Contracts do not list themes, so a company workspace in contract follows the Pro flag.
create function notestream.entitled_themes(p_workspace uuid) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(t.id order by t.id), '{}') from notestream.themes t
  left join notestream.workspace_themes x on x.workspace_id = p_workspace and x.theme = t.id
  where t.available and case notestream.plan(p_workspace)
    when 'company' then coalesce(x.granted, t.pro)
    when 'pro' then coalesce(x.granted, t.pro)
    when 'free' then coalesce(x.granted, t.free)
    else false end;
$$;
revoke all on function notestream.entitled_themes(uuid) from public, anon, authenticated, service_role;

create function public.ns_theme_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  return (select jsonb_agg(to_jsonb(t) order by t.id) from notestream.themes t);
end;
$$;

create function public.ns_theme_plan(p_theme text, p_available boolean, p_free boolean, p_pro boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  update notestream.themes set available = p_available, free = p_free, pro = p_pro where id = p_theme;
  if not found then raise sqlstate '22023' using message = 'Unknown catalog theme.'; end if;
  perform notestream.write_audit(null, 'theme.catalog', jsonb_build_object(
    'theme', p_theme, 'available', p_available, 'free', p_free, 'pro', p_pro));
end;
$$;

create function public.ns_theme_grant(p_workspace uuid, p_theme text, p_granted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  -- The same row lock as ns_theme_assign, so a grant cannot change while an assignment is being checked.
  perform 1 from notestream.workspaces where id = p_workspace for update;
  if not found then raise sqlstate '22023' using message = 'Workspace unavailable.'; end if;
  if not exists (select 1 from notestream.themes where id = p_theme) then
    raise sqlstate '22023' using message = 'Unknown catalog theme.';
  end if;
  if p_granted is null then
    delete from notestream.workspace_themes where workspace_id = p_workspace and theme = p_theme;
  else
    insert into notestream.workspace_themes (workspace_id, theme, granted, updated_by)
    values (p_workspace, p_theme, p_granted, auth.uid())
    on conflict (workspace_id, theme) do update set granted = excluded.granted, updated_by = excluded.updated_by, updated_at = now();
  end if;
  perform notestream.write_audit(p_workspace, 'theme.granted', jsonb_build_object('theme', p_theme, 'granted', p_granted));
end;
$$;

-- Signed-out extensions read this, like ns_free_features.
create function public.ns_free_themes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from notestream.themes where free and available;
$$;

-- Members see what they may use. Operators may read any workspace, and also get its overrides to manage them.
create function public.ns_workspace_themes(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_operator boolean := notestream.is_operator();
  v_themes text[];
begin
  if not v_operator and not exists (select 1 from notestream.members where workspace_id = p_workspace and user_id = auth.uid()) then
    raise sqlstate '42501' using message = 'Workspace membership required.';
  end if;
  v_themes := notestream.entitled_themes(p_workspace);
  return jsonb_build_object(
    'themes', to_jsonb(v_themes),
    'locked', coalesce((select jsonb_agg(id order by id) from notestream.themes where id <> all (v_themes)), '[]'::jsonb)
  ) || case when v_operator then jsonb_build_object('overrides',
    coalesce((select jsonb_object_agg(theme, granted) from notestream.workspace_themes where workspace_id = p_workspace), '{}'::jsonb))
  else '{}'::jsonb end;
end;
$$;

-- As before, plus: a listed theme can only be assigned to a workspace entitled to it. Unlisted themes are unaffected.
create or replace function public.ns_theme_assign(p_workspace uuid, p_user uuid, p_skin text, p_locked boolean) returns void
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
  if exists (select 1 from notestream.themes where id = p_skin) and p_skin <> all (notestream.entitled_themes(p_workspace)) then
    raise sqlstate '22023' using message = 'This theme is not included for this workspace.';
  end if;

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

revoke all on function public.ns_theme_catalog(), public.ns_theme_plan(text, boolean, boolean, boolean),
  public.ns_theme_grant(uuid, text, boolean), public.ns_free_themes(), public.ns_workspace_themes(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ns_free_themes() to anon, authenticated;
grant execute on function public.ns_theme_catalog(), public.ns_theme_plan(text, boolean, boolean, boolean),
  public.ns_theme_grant(uuid, text, boolean), public.ns_workspace_themes(uuid) to authenticated;
