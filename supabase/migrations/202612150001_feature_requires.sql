-- A feature can need another one. The relationship lives on the catalog row, so access checks and the console agree.
alter table notestream.features add column requires text references notestream.features;
update notestream.features set requires = 'capture' where key = 'screenshots';
update notestream.features set requires = 'studio' where key in ('ask', 'practice', 'flashcards', 'exams');
update notestream.features set requires = 'player' where key = 'hindi-audio';
update notestream.features set requires = 'exports' where key = 'export-packages';

update notestream.features set label = 'NoteStream Player' where key = 'player';
update notestream.features set module = 'NoteStream Player' where module = 'Local Player';

create or replace function notestream.effective_features(p_workspace uuid, p_user uuid default null) returns text[]
language sql stable set search_path = '' as $$
  with decorated as (
    select f.key, f.position, f.requires, f.available, coalesce(m.enabled, true) member_allowed,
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
  select coalesce(array_agg(key order by position), '{}') from eligible e
  where e.requires is null or exists (select 1 from eligible parent where parent.key = e.requires);
$$;

create or replace function public.ns_free_features() returns jsonb
language sql stable security definer set search_path = '' as $$
  with free as (select key, position, requires from notestream.features where free and available)
  select coalesce(jsonb_agg(key order by position), '[]'::jsonb) from free f
  where f.requires is null or exists (select 1 from free parent where parent.key = f.requires);
$$;
