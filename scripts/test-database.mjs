import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { buildDatabase } from './build-database.mjs';
import fs from 'node:fs';
const db=new PGlite({extensions:{pgcrypto}});
try {
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create schema extensions;
 create table auth.users(id uuid primary key default gen_random_uuid(),email text,raw_user_meta_data jsonb default '{}',last_sign_in_at timestamptz,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 alter default privileges in schema public grant all on tables to anon,authenticated;
 alter default privileges in schema public grant all on sequences to anon,authenticated;
 grant usage on schema auth to authenticated,anon;
 grant execute on function auth.uid() to authenticated,anon;`);
 const {output,manifest}=buildDatabase();
 const sql=fs.readFileSync(output,'utf8');
 try {await db.exec(sql);}
 catch(error){if(error.position){const before=sql.slice(0,Number(error.position));console.error(before.slice(before.lastIndexOf('-- SOURCE:')).slice(0,150));console.error(sql.slice(Math.max(0,Number(error.position)-180),Number(error.position)+180));}throw error;}
 console.log(`PASS atomic clean installation (${manifest.length} SQL sources)`);
 for(const name of fs.readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')&&name!=='20261212000100_clean_inventory.sql').sort()) {
  await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
  console.log('PASS follow-up migration '+name);
 }
 const {runWorkflows}=await import('./test-workflows.mjs');
 await runWorkflows(db);
} catch(error){ console.error(error.message); if(error.detail)console.error(error.detail); if(error.where)console.error(error.where); process.exitCode=1; }
finally {await db.close();}
