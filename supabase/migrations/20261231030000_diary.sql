-- The private diary. Everything the owner writes, the day included, is encrypted on the device before it comes here,
-- with a key that this database never gets. It holds only: when an entry was made and changed, and about how long it is.

-- The diary's key, itself locked with the password and with the recovery code. One per user; id equals the user's id.
create table public.diary_vaults (like private.sync_base including all,
  key_id uuid not null,
  data jsonb not null,
  constraint diary_vaults_own check (id = user_id));

create table public.diary_entries (like private.sync_base including all,
  -- Which key it was encrypted with.
  key_id uuid not null,
  sealed text not null default '');

do $$
declare t text;
begin
  foreach t in array array['diary_vaults', 'diary_entries'] loop
    execute format('alter table public.%I add constraint %I foreign key (user_id) references auth.users(id) on delete cascade', t, t || '_user_fk');
    execute format('create index %I on public.%I (user_id, updated_at, id)', t || '_sync_idx', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function private.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

-- Saves entries without letting an old offline edit replace a newer one. `seen` holds the encrypted texts the device
-- knew. When there is another one by now, nothing of that edit is saved and the row comes back: the device then keeps
-- both texts. The server cannot compare what they say.
create function public.save_diary(edits jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare edit jsonb; p public.diary_entries; old public.diary_entries; answer jsonb := '[]';
begin
  for edit in select value from jsonb_array_elements(edits) loop
    p := jsonb_populate_record(null::public.diary_entries, edit->'patch');
    p.id := (edit->>'id')::uuid;
    select * into old from public.diary_entries t where t.id = p.id for update;
    if not found then
      insert into public.diary_entries (id, created_at, deleted_at, key_id, sealed)
        values (p.id, coalesce(p.created_at, now()), p.deleted_at, p.key_id, p.sealed);
      continue;
    end if;
    continue when old.sealed = p.sealed and old.deleted_at is not distinct from p.deleted_at;
    if old.sealed <> p.sealed and not coalesce(edit->'seen'->'sealed', '[]') @> to_jsonb(old.sealed) then
      answer := answer || jsonb_build_object('id', p.id, 'row', to_jsonb(old));
      continue;
    end if;
    update public.diary_entries set sealed = p.sealed, key_id = coalesce(p.key_id, old.key_id), deleted_at = p.deleted_at where id = p.id;
  end loop;
  return answer;
end $$;

-- For a forgotten password without the recovery code: empties the diary and starts one with a new key.
create function public.restart_diary(new_key uuid, new_data jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.diary_entries set sealed = '', deleted_at = coalesce(deleted_at, now()) where user_id = auth.uid();
  update public.diary_vaults set key_id = new_key, data = new_data where id = auth.uid();
end $$;
revoke all on function public.save_diary(jsonb), public.restart_diary(uuid, jsonb) from public, anon;
grant execute on function public.save_diary(jsonb), public.restart_diary(uuid, jsonb) to authenticated;
