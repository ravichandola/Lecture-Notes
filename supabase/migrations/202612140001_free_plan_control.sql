-- Operators choose what the Free plan contains. Signed-out extensions read the same list.
create function public.ns_free_features() returns jsonb
language sql stable security definer set search_path = '' as $$
  with free as (select key, position from notestream.features where free and available)
  select coalesce(jsonb_agg(key order by position), '[]'::jsonb) from free
  where (key <> 'screenshots' or exists (select 1 from free where key = 'capture'))
    and (key not in ('ask', 'practice', 'flashcards', 'exams') or exists (select 1 from free where key = 'studio'))
    and (key <> 'hindi-audio' or exists (select 1 from free where key = 'player'))
    and (key <> 'export-packages' or exists (select 1 from free where key = 'exports'));
$$;

create function public.ns_catalog_plan(p_feature text, p_free boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform notestream.require_operator();
  update notestream.features set free = p_free where key = p_feature;
  if not found then raise sqlstate '22023' using message = 'Unknown catalog feature.'; end if;
  perform notestream.write_audit(null, 'catalog.changed', jsonb_build_object('feature', p_feature, 'free', p_free));
end;
$$;

revoke all on function public.ns_free_features(), public.ns_catalog_plan(text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.ns_free_features() to anon, authenticated;
grant execute on function public.ns_catalog_plan(text, boolean) to authenticated;
