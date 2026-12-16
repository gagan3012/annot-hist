import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PGlite} from '@electric-sql/pglite';
import {restore} from '../src/server/restore-rrze.mjs';
import {openHostedStore} from '../src/server/hosted-store.mjs';

test('private assignments, rotation, stale writes and portable drafts', async t=>{
  const db = new PGlite();
  const tmp = await mkdtemp(join(tmpdir(),'histo-restore-'));
  t.after(async()=>{ await db.close(); await rm(tmp,{recursive:true,force:true}); });
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean);
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.actor',true),'')::uuid$$;
    insert into auth.users values ('00000000-0000-0000-0000-000000000001','admin@example.org',now(),false),
      ('00000000-0000-0000-0000-000000000002','outsider@example.org',now(),false);`);
  await db.exec(await readFile(new URL('../src/supabase/setup.sql', import.meta.url),'utf8'));
  const rpc=async(op,args={})=>(await db.query('select public.histo_api($1,$2::jsonb) as result',[op,JSON.stringify(args)])).rows[0].result;
  await db.exec("insert into histobias.allowed_emails values ('admin@example.org'); set role anon");
  await assert.rejects(db.query('select * from histobias.assignments'));
  await assert.rejects(rpc('list'));
  await db.exec("set role authenticated; set app.actor='00000000-0000-0000-0000-000000000002'");
  await assert.rejects(rpc('workspace'));
  await db.exec("set app.actor='00000000-0000-0000-0000-000000000001'");
  await rpc('save_workspace',{revision:0,state:{readings:{}}});
  assert.equal((await rpc('workspace')).revision,1);
  const assignment={name:'Test',language:'pl',email:'reader@example.org',sections:['1.1'],schema:{},workflowDirection:'passes',
    passages:[{id:'p',text:'Hi',sampleUnits:[{start:0,end:2,paragraph:0}]}]};
  await assert.rejects(rpc('create',{assignment:{...assignment,language:'xx'}}));
  const {id,password}=await rpc('create',{assignment});
  const access={id,password};
  const state={readings:{p:{A:{sampleWorkflow:{0:{cycles:{C2:{saved:true}}}}}}}};
  await db.exec("set role anon; set app.actor=''");
  await assert.rejects(rpc('open',{id,password:'wrong'}));
  await assert.rejects(rpc('backup'));
  await assert.rejects(rpc('responses',{id}));
  assert.equal((await rpc('open',access)).assignment.id,id);
  const save={...access,state,revision:0,finished:0};
  assert.equal((await rpc('save',save)).revision,1);
  assert.equal((await rpc('save',save)).revision,null);
  await db.exec("set role authenticated; set app.actor='00000000-0000-0000-0000-000000000001'");
  assert.deepEqual((await rpc('responses',{id})).readings,state.readings);
  await db.exec("reset role; insert into histobias.allowed_emails values ('outsider@example.org'); set role authenticated; set app.actor='00000000-0000-0000-0000-000000000002'");
  await assert.rejects(rpc('responses',{id}));
  await db.exec("set app.actor='00000000-0000-0000-0000-000000000001'");
  const rotated=await rpc('rotate',{id});
  await assert.rejects(rpc('open',access));
  assert.deepEqual((await rpc('open',{id,...rotated})).state,state);
  const [summary] = await rpc('list');
  assert.equal(summary.language,'pl');
  assert.equal(summary.status,'in-progress');
  assert.deepEqual(summary.passCounts,{C1:0,C2:1,C3:0});
  assert.ok(Date.parse(summary.lastSaved));
  assert.equal(summary.draft,undefined);
  const backup=await rpc('backup');
  assert.ok(!JSON.stringify(backup).includes(rotated.password));
  const file=join(tmp,'backup.json'),directory=join(tmp,'restored');
  await writeFile(file,JSON.stringify(backup));
  await restore(file,directory,'rrze-user');
  const store=await openHostedStore(directory);
  try {
    assert.equal(store.forCoordinator('rrze-user')[0].language,'pl');
    assert.equal(store.forCoordinator('rrze-user')[0].id,id);
    assert.deepEqual(store.draft(id).state,state);
  } finally {store.close();}
  await assert.rejects(restore(file,directory,'rrze-user'));
});