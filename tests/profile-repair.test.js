import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { admin, call, previewDatabase } from '../server/demo.js';

test('The optional profile repair restores signup without granting portal access', async (t) => {
  const sql = await readFile(new URL('../supabase/repairs/missing_profiles.sql', import.meta.url), 'utf8');
  const db = await previewDatabase(false);
  t.after(() => db.close());
  const original = await call(db, admin);
  await assert.rejects(db.exec(sql), /trigger, owner or columns differ/);

  await db.exec(`
    create role service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter table auth.users add column raw_user_meta_data jsonb;
    create function public.handle_new_auth_user() returns trigger
    language plpgsql security definer set search_path='' as $$
    begin
      insert into public.profiles (id, email, full_name, role)
        values (new.id, new.email, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'role');
      return new;
    end $$;
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_auth_user();
  `);
  const signup = () => db.query(`
    insert into auth.users (id, email, raw_user_meta_data)
      values (gen_random_uuid(), 'new@example.invalid', '{"full_name":"New User","role":"admin"}')
      returning id
  `);
  await assert.rejects(signup(), { code: '42P01' });
  assert.equal((await db.exec(sql)).at(-1).rows[0].result, 'Profiles ready');
  const { id } = (await signup()).rows[0];
  assert.deepEqual((await db.query('select id, full_name from public.profiles')).rows, [
    { id, full_name: 'New User' },
  ]);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const result = await db.query(
      "select has_table_privilege($1, 'public.profiles', 'SELECT,INSERT,UPDATE,DELETE') as allowed",
      [role],
    );
    assert.equal(result.rows[0].allowed, false);
  }
  await assert.rejects(call(db, id), { code: '42501' });
  assert.deepEqual(await call(db, admin), original);
  await assert.rejects(db.exec(sql), /already exists/);
});
