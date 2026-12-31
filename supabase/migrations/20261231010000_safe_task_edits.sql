-- Saves edits of tasks without letting an old offline edit replace a newer one from another device.
-- Each edit says what it changes (patch) and which values the device knew for those fields (seen). When the server
-- holds something else by now, nothing of that edit is saved and it comes back, so the app can ask which one to keep.
-- Edits of different fields of the same task go together. Row-level security applies as for any other request.
create function public.save_tasks(edits jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  -- These follow from other changes, so nobody is asked about them: the server's value stays.
  quiet constant text[] := array['sort_order', 'completed_at', 'progress', 'created_at'];
  edit jsonb; patch jsonb; seen jsonb; row_id uuid; old jsonb; new jsonb; k text; v jsonb;
  known boolean; clash text[]; cols text; answer jsonb := '[]';
begin
  for edit in select value from jsonb_array_elements(edits) loop
    row_id := (edit->>'id')::uuid;
    patch := (edit->'patch') - array['id', 'user_id', 'updated_at'];
    seen := coalesce(edit->'seen', '{}');
    select to_jsonb(t) into old from public.tasks t where t.id = row_id for update;
    if old is null then
      patch := patch || jsonb_build_object('id', row_id);
      select string_agg(quote_ident(key), ', ') into cols from jsonb_object_keys(patch) key;
      execute format('insert into public.tasks (%1$s) select %1$s from jsonb_populate_record(null::public.tasks, $1)', cols)
        using patch;
      continue;
    end if;
    new := to_jsonb(jsonb_populate_record(null::public.tasks, patch));
    clash := '{}';
    for k in select jsonb_object_keys(patch) loop
      if not old ? k then raise exception 'tasks has no column %', k; end if;
      continue when old->k = new->k;
      -- Deleted on both devices is the same change, at another moment.
      if k = 'deleted_at' and old->k <> 'null' and new->k <> 'null' then
        patch := patch - k;
        continue;
      end if;
      known := false;
      for v in select value from jsonb_array_elements(coalesce(seen->k, '[]')) loop
        known := known or to_jsonb(jsonb_populate_record(null::public.tasks, jsonb_build_object(k, v)))->k = old->k;
      end loop;
      continue when known;
      if k = any(quiet) then patch := patch - k; else clash := clash || k; end if;
    end loop;
    -- Changed here while another device deleted it.
    if old->'deleted_at' <> 'null' and not patch ? 'deleted_at' and not (edit->'patch') ? 'deleted_at'
       and exists (select 1 from jsonb_object_keys(patch) key where key <> all(quiet)) then
      clash := clash || 'deleted_at'::text;
    end if;
    if cardinality(clash) > 0 then
      answer := answer || jsonb_build_object('id', row_id, 'fields', to_jsonb(clash), 'row', old);
      continue;
    end if;
    select string_agg(quote_ident(key), ', ') into cols from jsonb_object_keys(patch) key;
    if cols is not null then
      execute format('update public.tasks set (%1$s) = (select %1$s from jsonb_populate_record(null::public.tasks, $1)) where id = $2', cols)
        using patch, row_id;
    end if;
  end loop;
  return answer;
end $$;
revoke all on function public.save_tasks(jsonb) from public, anon;
grant execute on function public.save_tasks(jsonb) to authenticated;
