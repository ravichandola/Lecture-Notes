create schema notestream;
revoke all on schema notestream from public, anon, authenticated;

create table notestream.operators (
  user_id uuid primary key references auth.users on delete cascade
);
create table notestream.features (
  key text primary key,
  label text not null,
  module text not null,
  position integer not null,
  available boolean not null default true,
  free boolean not null default false,
  pro boolean not null default true
);
insert into notestream.features (key, label, module, position, free) values
 ('capture', 'Lecture capture', 'Capture', 10, true),
 ('screenshots', 'Lecture screenshots', 'Capture', 20, true),
 ('studio', 'Study Studio', 'Study Studio', 30, true),
 ('ask', 'Ask this lecture', 'Study Studio', 40, true),
 ('practice', 'Quizzes and interview practice', 'Study Studio', 50, true),
 ('flashcards', 'Flashcards and review', 'Study Studio', 60, true),
 ('exams', 'Exam Planner and Exam Packs', 'Study Studio', 70, false),
 ('player', 'Local Player', 'Local Player', 80, true),
 ('hindi-audio', 'Hindi audio', 'Local Player', 90, false),
 ('exports', 'Note and flashcard exports', 'Exports', 100, true),
 ('export-packages', 'Advanced export packages', 'Exports', 110, false);

create table notestream.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 100),
  kind text not null check (kind in ('company', 'personal')),
  personal_owner uuid unique references auth.users on delete cascade,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  check ((kind = 'personal') = (personal_owner is not null))
);
create index workspace_directory on notestream.workspaces (created_at desc);
create table notestream.members (
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index member_workspaces on notestream.members (user_id, workspace_id);
create unique index one_workspace_owner on notestream.members (workspace_id) where role = 'owner';
create table notestream.contracts (
  workspace_id uuid primary key references notestream.workspaces on delete cascade,
  reference text not null check (length(trim(reference)) between 1 and 120),
  amount_minor bigint not null check (amount_minor between 0 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cadence text not null check (cadence in ('month', 'year', 'custom')),
  seats integer not null check (seats between 1 and 100000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  grants text[] not null default '{}',
  check (ends_at > starts_at)
);
create unique index unique_contract_reference on notestream.contracts (lower(reference));
create table notestream.invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  email text not null check (email = lower(trim(email)) and length(email) between 3 and 254),
  role text not null check (role in ('owner', 'admin', 'member')),
  token_hash bytea not null unique,
  expires_at timestamptz not null default (now() + interval '7 days'),
  state text not null default 'pending' check (state in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now()
);
create index pending_workspace_invites on notestream.invites (workspace_id, expires_at) where state = 'pending';
create table notestream.workspace_features (
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  feature text not null references notestream.features,
  enabled boolean not null,
  primary key (workspace_id, feature)
);
create table notestream.member_features (
  workspace_id uuid not null,
  user_id uuid not null,
  feature text not null references notestream.features,
  enabled boolean not null,
  primary key (workspace_id, user_id, feature),
  foreign key (workspace_id, user_id) references notestream.members on delete cascade
);
create table notestream.audit (
  id bigint generated always as identity primary key,
  workspace_id uuid references notestream.workspaces on delete cascade,
  actor_id uuid references auth.users on delete set null,
  action text not null,
  details jsonb not null default '{}',
  occurred_at timestamptz not null default now()
);
create index workspace_audit on notestream.audit (workspace_id, id desc);
create table notestream.checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references notestream.workspaces on delete cascade,
  price_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 hour')
);
create index checkout_workspace_attempts on notestream.checkout_attempts (workspace_id, created_at desc);
create table notestream.subscriptions (
  workspace_id uuid primary key references notestream.workspaces on delete cascade,
  attempt_id uuid not null references notestream.checkout_attempts on delete cascade,
  external_subscription text not null unique,
  external_customer text not null,
  status text not null,
  period_end timestamptz not null,
  cancel_at_period_end boolean not null,
  observation bigint not null default 0
);
create table notestream.billing_events (
  external_id text primary key,
  received_at timestamptz not null default now()
);
create sequence notestream.billing_observations;

alter table notestream.operators enable row level security;
alter table notestream.features enable row level security;
alter table notestream.workspaces enable row level security;
alter table notestream.members enable row level security;
alter table notestream.contracts enable row level security;
alter table notestream.invites enable row level security;
alter table notestream.workspace_features enable row level security;
alter table notestream.member_features enable row level security;
alter table notestream.audit enable row level security;
alter table notestream.checkout_attempts enable row level security;
alter table notestream.subscriptions enable row level security;
alter table notestream.billing_events enable row level security;

create function notestream.is_operator() returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from notestream.operators where user_id = auth.uid())
    and coalesce(auth.jwt() ->> 'aal' = 'aal2', false);
$$;

create function notestream.require_operator() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not notestream.is_operator() then
    raise sqlstate '42501' using message = 'Platform operator access requires MFA.';
  end if;
end;
$$;

create function notestream.can_manage(p_workspace uuid) returns boolean
language sql stable set search_path = '' as $$
  select notestream.is_operator() or exists (
    select 1 from notestream.members m join notestream.workspaces w on w.id = m.workspace_id
    where m.workspace_id = p_workspace and m.user_id = auth.uid()
      and m.role in ('owner', 'admin') and w.kind = 'company' and w.status = 'active'
  );
$$;

create function notestream.write_audit(p_workspace uuid, p_action text, p_details jsonb) returns void
language sql set search_path = '' as $$
  insert into notestream.audit (workspace_id, actor_id, action, details)
  values (p_workspace, auth.uid(), p_action, p_details);
$$;

create function notestream.plan(p_workspace uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when w.status = 'suspended' then 'suspended'
    when w.kind = 'company' and now() >= c.starts_at and now() < c.ends_at then 'company'
    when w.kind = 'company' then 'inactive'
    when s.status in ('active', 'trialing') and s.period_end > now() then 'pro'
    else 'free' end
  from notestream.workspaces w
  left join notestream.contracts c on c.workspace_id = w.id
  left join notestream.subscriptions s on s.workspace_id = w.id
  where w.id = p_workspace;
$$;

create function notestream.effective_features(p_workspace uuid, p_user uuid default null) returns text[]
language sql stable set search_path = '' as $$
  with decorated as (
    select f.key, f.position, f.available, coalesce(m.enabled, true) member_allowed,
      case notestream.plan(p_workspace)
        when 'company' then coalesce(x.enabled, f.key = any(c.grants))
        when 'pro' then coalesce(x.enabled, f.pro)
        when 'free' then coalesce(x.enabled, f.free)
        else false end as workspace_allowed
    from notestream.features f
    left join notestream.contracts c on c.workspace_id = p_workspace
    left join notestream.workspace_features x on x.workspace_id = p_workspace and x.feature = f.key
    left join notestream.member_features m on m.workspace_id = p_workspace and m.feature = f.key and m.user_id = p_user
  ), eligible as (
    select * from decorated where available and member_allowed and workspace_allowed
  )
  select coalesce(array_agg(key order by position), '{}') from eligible
  where (key <> 'screenshots' or exists (select 1 from eligible where key = 'capture'))
    and (key not in ('ask', 'practice', 'flashcards', 'exams') or exists (select 1 from eligible where key = 'studio'))
    and (key <> 'hindi-audio' or exists (select 1 from eligible where key = 'player'))
    and (key <> 'export-packages' or exists (select 1 from eligible where key = 'exports'));
$$;

create function public.ns_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
begin
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise sqlstate '42501' using message = 'Verify your email first.'; end if;
  return jsonb_build_object(
    'email', v_email, 'userId', auth.uid(),
    'operator', notestream.is_operator(),
    'operatorMfaNeeded', exists (select 1 from notestream.operators where user_id = auth.uid()) and not notestream.is_operator(),
    'workspaces', coalesce((select jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'kind', w.kind, 'status', w.status, 'role', m.role,
      'plan', notestream.plan(w.id), 'features', notestream.effective_features(w.id, auth.uid()),
      'periodEnd', s.period_end, 'cancelAtPeriodEnd', s.cancel_at_period_end, 'hasBilling', s.workspace_id is not null
    ) order by w.kind desc, w.name)
    from notestream.members m join notestream.workspaces w on w.id = m.workspace_id
    left join notestream.subscriptions s on s.workspace_id = w.id where m.user_id = auth.uid()), '[]'::jsonb)
  );
end;
$$;

create function public.ns_personal_workspace() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.ns_account();
  insert into notestream.workspaces (name, kind, personal_owner) values ('Personal workspace', 'personal', auth.uid())
  on conflict (personal_owner) do nothing returning id into v_id;
  if v_id is not null then
    insert into notestream.members (workspace_id, user_id, role) values (v_id, auth.uid(), 'owner');
  else
    select id into v_id from notestream.workspaces where personal_owner = auth.uid();
  end if;
  return v_id;
end;
$$;

create function notestream.save_contract(p_workspace uuid, p_contract jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  v_seats integer := (p_contract ->> 'seats')::integer;
  v_grants text[] := array(select distinct jsonb_array_elements_text(p_contract -> 'grants'));
  v_previous jsonb;
begin
  perform 1 from notestream.workspaces where id = p_workspace and kind = 'company' for update;
  if not found then raise sqlstate '22023' using message = 'Company workspace required.'; end if;
  if exists (select 1 from unnest(v_grants) k where k is null or not exists (select 1 from notestream.features where key = k)) then
    raise sqlstate '22023' using message = 'Unknown contract feature.';
  end if;
  if v_seats < (select count(*) from notestream.members where workspace_id = p_workspace) +
    (select count(*) from notestream.invites where workspace_id = p_workspace and expires_at > now() and state = 'pending') then
    raise sqlstate '22023' using message = 'Seat limit is below assigned and reserved seats.';
  end if;
  select to_jsonb(c) - 'workspace_id' into v_previous from notestream.contracts c where workspace_id = p_workspace;
  insert into notestream.contracts (workspace_id, reference, amount_minor, currency, cadence, seats, starts_at, ends_at, grants)
  values (p_workspace, trim(p_contract ->> 'reference'), (p_contract ->> 'amount_minor')::bigint,
    upper(p_contract ->> 'currency'), p_contract ->> 'cadence', v_seats,
    (p_contract ->> 'starts_at')::timestamptz, (p_contract ->> 'ends_at')::timestamptz, v_grants)
  on conflict (workspace_id) do update set reference = excluded.reference, amount_minor = excluded.amount_minor,
    currency = excluded.currency, cadence = excluded.cadence, seats = excluded.seats,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, grants = excluded.grants;
  perform notestream.write_audit(p_workspace, 'contract.saved', jsonb_build_object('before', v_previous, 'after', p_contract));
end;
$$;

create function notestream.issue_invite(p_workspace uuid, p_email text, p_role text) returns text
language plpgsql set search_path = '' as $$
declare
  v_limit integer;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_email text := lower(trim(p_email));
begin
  perform 1 from notestream.workspaces where id = p_workspace and kind = 'company' and status = 'active' for update;
  if not found then raise sqlstate '22023' using message = 'Active company workspace required.'; end if;
  select seats into v_limit from notestream.contracts where workspace_id = p_workspace and ends_at > now();
  if v_limit is null then raise sqlstate '22023' using message = 'Renew the company agreement before inviting members.'; end if;
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_role not in ('owner', 'admin', 'member') then
    raise sqlstate '22023' using message = 'A valid email and role are required.';
  end if;
  if exists (select 1 from notestream.members m join auth.users u on u.id = m.user_id where m.workspace_id = p_workspace and lower(u.email) = v_email) then
    raise sqlstate '22023' using message = 'This email is already a member.';
  end if;
  if p_role = 'owner' and (exists (select 1 from notestream.members where workspace_id = p_workspace and role = 'owner')
     or exists (select 1 from notestream.invites where workspace_id = p_workspace and role = 'owner' and state = 'pending' and expires_at > now() and email <> v_email)) then
    raise sqlstate '22023' using message = 'This company already has an owner or owner invitation.';
  end if;
  if exists (select 1 from notestream.invites where workspace_id = p_workspace and email = v_email and role = 'owner' and state = 'pending' and p_role <> 'owner') then
    raise sqlstate '22023' using message = 'The owner invitation must be managed by a platform operator.';
  end if;
  update notestream.invites set state = 'revoked' where workspace_id = p_workspace and email = v_email and state = 'pending';
  if v_limit <= (select count(*) from notestream.members where workspace_id = p_workspace) +
    (select count(*) from notestream.invites where workspace_id = p_workspace and expires_at > now() and state = 'pending') then
    raise sqlstate '22023' using message = 'All contracted seats are assigned or reserved.';
  end if;
  insert into notestream.invites (workspace_id, email, role, token_hash)
  values (p_workspace, v_email, p_role, sha256(convert_to(v_token, 'UTF8')));
  perform notestream.write_audit(p_workspace, 'invite.issued', jsonb_build_object('email', v_email, 'role', p_role));
  return v_token;
end;
$$;

create function public.ns_create_company(p_name text, p_email text, p_contract jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform notestream.require_operator();
  insert into notestream.workspaces (name, kind) values (trim(p_name), 'company') returning id into v_id;
  perform notestream.write_audit(v_id, 'workspace.created', jsonb_build_object('name', trim(p_name)));
  perform notestream.save_contract(v_id, p_contract);
  return jsonb_build_object('id', v_id, 'token', notestream.issue_invite(v_id, p_email, 'owner'));
end;
$$;

create function public.ns_accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_invite notestream.invites;
  v_workspace uuid;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select workspace_id into v_workspace from notestream.invites where token_hash = sha256(convert_to(p_token, 'UTF8'));
  perform 1 from notestream.workspaces where id = v_workspace and status = 'active' for update;
  if not found then raise sqlstate '22023' using message = 'Invitation is unavailable.'; end if;
  select * into v_invite from notestream.invites
    where workspace_id = v_workspace and token_hash = sha256(convert_to(p_token, 'UTF8')) and email = v_email;
  if not found or v_invite.state <> 'pending' or v_invite.expires_at <= now() or not exists (
    select 1 from notestream.contracts where workspace_id = v_workspace and ends_at > now()
  ) then raise sqlstate '22023' using message = 'Invitation is unavailable for this email.'; end if;
  insert into notestream.members (workspace_id, user_id, role) values (v_workspace, auth.uid(), v_invite.role);
  update notestream.invites set state = 'accepted' where id = v_invite.id;
  perform notestream.write_audit(v_workspace, 'invite.accepted', jsonb_build_object('role', v_invite.role));
  return v_workspace;
end;
$$;

create function public.ns_issue_invite(p_workspace uuid, p_email text, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from notestream.workspaces where id = p_workspace for update;
  if not notestream.can_manage(p_workspace) or (p_role = 'owner' and not notestream.is_operator()) then
    raise sqlstate '42501' using message = 'You do not have access to issue this invitation.';
  end if;
  return notestream.issue_invite(p_workspace, p_email, p_role);
end;
$$;

create function public.ns_workspace_action(p_workspace uuid, p_action text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_feature text;
  v_enabled boolean;
begin
  perform 1 from notestream.workspaces where id = p_workspace for update;
  if not notestream.can_manage(p_workspace) then raise sqlstate '42501' using message = 'Workspace administration required.'; end if;
  if not found then raise sqlstate '22023' using message = 'Workspace unavailable.'; end if;
  if p_action in ('contract', 'status', 'workspace-feature', 'member-feature') then perform notestream.require_operator(); end if;
  case p_action
    when 'contract' then perform notestream.save_contract(p_workspace, p_data); return;
    when 'status' then update notestream.workspaces set status = p_data ->> 'status' where id = p_workspace;
    when 'workspace-feature' then
      v_feature := p_data ->> 'feature';
      v_enabled := (p_data ->> 'enabled')::boolean;
      if v_enabled is null then
        delete from notestream.workspace_features where workspace_id = p_workspace and feature = v_feature;
      else
        insert into notestream.workspace_features values (p_workspace, v_feature, v_enabled)
        on conflict (workspace_id, feature) do update set enabled = excluded.enabled;
      end if;
    when 'member-feature' then
      v_user := (p_data ->> 'user')::uuid;
      v_feature := p_data ->> 'feature';
      v_enabled := (p_data ->> 'enabled')::boolean;
      if v_enabled is null then
        delete from notestream.member_features where workspace_id = p_workspace and user_id = v_user and feature = v_feature;
      else
        insert into notestream.member_features values (p_workspace, v_user, v_feature, v_enabled)
        on conflict (workspace_id, user_id, feature) do update set enabled = excluded.enabled;
      end if;
    when 'revoke-invite' then
      update notestream.invites set state = 'revoked' where workspace_id = p_workspace and id = (p_data ->> 'id')::uuid
        and state = 'pending' and (role <> 'owner' or notestream.is_operator());
      if not found then raise sqlstate '22023' using message = 'Invitation unavailable.'; end if;
    when 'remove-member' then
      v_user := (p_data ->> 'user')::uuid;
      delete from notestream.members where workspace_id = p_workspace and user_id = v_user and role <> 'owner'
        and (role = 'member' or notestream.is_operator() or exists (select 1 from notestream.members where workspace_id = p_workspace and user_id = auth.uid() and role = 'owner'));
      if not found then raise sqlstate '42501' using message = 'You cannot remove this member.'; end if;
    else raise sqlstate '22023' using message = 'Unknown workspace action.';
  end case;
  perform notestream.write_audit(p_workspace, p_action, p_data);
end;
$$;

create function public.ns_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(to_jsonb(f) - 'position' order by position) from notestream.features f;
$$;

create function public.ns_catalog_toggle(p_feature text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  update notestream.features set available = p_enabled where key = p_feature;
  if not found then raise sqlstate '22023' using message = 'Unknown catalog feature.'; end if;
  perform notestream.write_audit(null, 'catalog.changed', jsonb_build_object('feature', p_feature, 'available', p_enabled));
end;
$$;

create function public.ns_directory(p_search text default '', p_kind text default '', p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  return jsonb_build_object(
    'counts', (select jsonb_build_object('companies', count(*) filter (where kind = 'company'),
      'personal', count(*) filter (where kind = 'personal'), 'suspended', count(*) filter (where status = 'suspended'),
      'pro', (select count(*) from notestream.subscriptions where status in ('active', 'trialing') and period_end > now())) from notestream.workspaces),
    'workspaces', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id) from (
      select w.id, w.name, w.kind, w.status, w.created_at, notestream.plan(w.id) plan,
        c.seats, (select count(*) from notestream.members where workspace_id = w.id) members,
        case when w.kind = 'personal' then u.email else owner_user.email end owner_email
      from notestream.workspaces w left join auth.users u on u.id = w.personal_owner
      left join notestream.members owner_member on owner_member.workspace_id = w.id and owner_member.role = 'owner'
      left join auth.users owner_user on owner_user.id = owner_member.user_id
      left join notestream.contracts c on c.workspace_id = w.id
      where (p_kind = '' or w.kind = p_kind) and position(lower(trim(coalesce(p_search, ''))) in lower(w.name || ' ' || coalesce(u.email, owner_user.email, '') || ' ' || coalesce(c.reference, ''))) > 0
      order by w.created_at desc, w.id limit 26 offset greatest(p_offset, 0)
    ) d), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(to_jsonb(a) order by id desc) from (
      select a.id, a.action, a.details, a.occurred_at, u.email actor from notestream.audit a
      left join auth.users u on a.actor_id = u.id where a.workspace_id is null order by a.id desc limit 30
    ) a), '[]'::jsonb)
  );
end;
$$;

create function public.ns_workspace(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not notestream.can_manage(p_workspace) then raise sqlstate '42501' using message = 'Workspace administration required.'; end if;
  return (select jsonb_build_object('id', w.id, 'name', w.name, 'kind', w.kind, 'status', w.status,
    'plan', notestream.plan(w.id), 'features', notestream.effective_features(w.id),
    'contract', (select to_jsonb(c) - 'workspace_id' from notestream.contracts c where c.workspace_id = w.id),
    'subscription', (select jsonb_build_object('status', s.status, 'periodEnd', s.period_end, 'cancelAtPeriodEnd', s.cancel_at_period_end,
      'priceId', a.price_id) from notestream.subscriptions s join notestream.checkout_attempts a on a.id = s.attempt_id where s.workspace_id = w.id),
    'overrides', coalesce((select jsonb_object_agg(feature, enabled) from notestream.workspace_features where workspace_id = w.id), '{}'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'email', u.email, 'role', m.role,
      'features', notestream.effective_features(w.id, m.user_id),
      'overrides', coalesce((select jsonb_object_agg(feature, enabled) from notestream.member_features x where x.workspace_id = w.id and x.user_id = m.user_id), '{}')) order by m.created_at)
      from notestream.members m join auth.users u on u.id = m.user_id where m.workspace_id = w.id), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'role', role, 'expires_at', expires_at) order by created_at desc)
      from notestream.invites where workspace_id = w.id and state = 'pending' and expires_at > now()), '[]'),
    'audit', coalesce((select jsonb_agg(to_jsonb(a) order by id desc) from (
      select a.id, a.action, a.details, a.occurred_at, u.email actor from notestream.audit a
      left join auth.users u on a.actor_id = u.id where a.workspace_id = w.id order by a.id desc limit 50
    ) a), '[]')
  ) from notestream.workspaces w where w.id = p_workspace);
end;
$$;

create function public.ns_checkout_attempt(p_workspace uuid, p_user uuid, p_price text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt notestream.checkout_attempts;
  v_subscription notestream.subscriptions;
begin
  perform 1 from notestream.workspaces where id = p_workspace and personal_owner = p_user and status = 'active' for update;
  if not found then raise sqlstate '42501' using message = 'Active personal workspace required.'; end if;
  select * into v_subscription from notestream.subscriptions where workspace_id = p_workspace;
  if v_subscription.status in ('active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused') then
    raise sqlstate '22023' using message = 'Manage the existing subscription in the billing portal.';
  end if;
  select * into v_attempt from notestream.checkout_attempts where workspace_id = p_workspace and expires_at > now()
    order by created_at desc limit 1;
  if not found or v_attempt.id = v_subscription.attempt_id then
    insert into notestream.checkout_attempts (workspace_id, price_id, expires_at)
    values (p_workspace, p_price, now() + interval '24 hours 5 minutes') returning * into v_attempt;
  elsif v_attempt.price_id <> p_price then
    raise sqlstate '22023' using message = 'Resume the existing checkout using the same billing interval.';
  end if;
  return to_jsonb(v_attempt) || jsonb_build_object('customer', v_subscription.external_customer);
end;
$$;

create function public.ns_billing_customer(p_workspace uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select s.external_customer from notestream.subscriptions s join notestream.workspaces w on w.id = s.workspace_id
  where w.id = p_workspace and w.personal_owner = p_user;
$$;

create function public.ns_billing_observation() returns bigint
language sql security definer set search_path = '' as $$
  select nextval('notestream.billing_observations');
$$;

create function public.ns_sync_subscription(p_event text, p_attempt uuid, p_price text, p_subscription text,
  p_customer text, p_status text, p_period_end timestamptz, p_cancel boolean, p_observation bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt notestream.checkout_attempts;
  v_current notestream.subscriptions;
begin
  insert into notestream.billing_events (external_id) values (p_event) on conflict do nothing;
  if not found then return; end if;
  select * into v_attempt from notestream.checkout_attempts where id = p_attempt and price_id = p_price;
  if not found then raise sqlstate '22023' using message = 'Subscription is not linked to a NoteStream checkout.'; end if;
  perform 1 from notestream.workspaces where id = v_attempt.workspace_id and kind = 'personal' for update;
  if not found then raise sqlstate '22023' using message = 'Personal workspace unavailable.'; end if;
  select * into v_current from notestream.subscriptions where workspace_id = v_attempt.workspace_id;
  if found then
    if v_current.external_subscription = p_subscription then
      if v_current.observation >= p_observation or (v_current.status in ('canceled', 'incomplete_expired') and p_status <> v_current.status) then return; end if;
    elsif v_current.status not in ('canceled', 'incomplete_expired') or v_attempt.created_at <= (
      select created_at from notestream.checkout_attempts where id = v_current.attempt_id
    ) then return;
    end if;
  end if;
  insert into notestream.subscriptions (workspace_id, attempt_id, external_subscription, external_customer,
    status, period_end, cancel_at_period_end, observation)
  values (v_attempt.workspace_id, p_attempt, p_subscription, p_customer, p_status, p_period_end, p_cancel, p_observation)
  on conflict (workspace_id) do update set attempt_id = excluded.attempt_id, external_subscription = excluded.external_subscription,
    external_customer = excluded.external_customer, status = excluded.status, period_end = excluded.period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, observation = excluded.observation;
  if v_current.status is distinct from p_status or v_current.period_end is distinct from p_period_end
    or v_current.cancel_at_period_end is distinct from p_cancel then
    perform notestream.write_audit(v_attempt.workspace_id, 'subscription.updated', jsonb_build_object(
      'status', p_status, 'periodEnd', p_period_end, 'cancelAtPeriodEnd', p_cancel));
  end if;
end;
$$;

-- Each RPC crosses into a private schema with a fixed search path and explicit role checks.
do $$
declare
  routine record;
begin
  for routine in select p.oid::regprocedure as signature, p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and left(p.proname, 3) = 'ns_'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', routine.signature);
    if routine.proname in ('ns_checkout_attempt', 'ns_billing_customer', 'ns_billing_observation', 'ns_sync_subscription') then
      execute format('grant execute on function %s to service_role', routine.signature);
    else
      execute format('grant execute on function %s to authenticated', routine.signature);
    end if;
  end loop;
end;
$$;
