-- Apply once per Supabase project in the SQL editor. No user is an admin by default.
begin;
create schema if not exists histobias;
revoke all on schema histobias from public, anon, authenticated;
create table if not exists histobias.allowed_emails (email text primary key);
alter table histobias.allowed_emails enable row level security;
-- Private int8 MiniLM indexes, bundled with aligned sentence metadata.
create table if not exists histobias.ppc_indexes (
  language text primary key check(language in ('de','en','it','pl','tr')),
  digest text not null,
  payload bytea not null,
  check(digest = encode(sha256(payload),'hex'))
);
alter table histobias.ppc_indexes enable row level security;
create table if not exists histobias.ppc_pools (like histobias.ppc_indexes including all);
alter table histobias.ppc_pools enable row level security;
revoke all on histobias.ppc_pools from public,anon,authenticated;
create table if not exists histobias.codebook (id boolean primary key default true check(id), sections jsonb not null);
alter table histobias.codebook enable row level security;
create table if not exists histobias.organizers (
  id uuid primary key references auth.users(id), workspace jsonb, revision integer not null default 0
);
create table if not exists histobias.ppc_reviews (
  owner_id uuid not null references histobias.organizers(id) on delete cascade,
  fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
  review jsonb not null check(jsonb_typeof(review)='object' and octet_length(review::text)<=65536),
  created_at timestamptz not null default now(),
  primary key(owner_id,fingerprint)
);
alter table histobias.ppc_reviews enable row level security;
revoke all on histobias.ppc_reviews from public,anon,authenticated;
create table if not exists histobias.assignments (
  id uuid primary key, owner_id uuid not null references histobias.organizers,
  created_at timestamptz not null default now(), snapshot jsonb not null, password_digest bytea not null,
  total integer not null check(total > 0), finished integer not null default 0,
  revision integer not null default 0, draft jsonb
);
alter table histobias.assignments add column if not exists last_saved timestamptz;
alter table histobias.organizers enable row level security;
alter table histobias.assignments enable row level security;
revoke all on all tables in schema histobias from public, anon, authenticated;

-- Passwords are generated random capabilities (two UUIDs), never user-selected.
-- Only this RPC can access the private tables. All operations check the principal.
create or replace function public.histo_api(op text, args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  aid uuid := (args->>'id')::uuid;
  a histobias.assignments;
  secret text;
  result jsonb;
  n integer;
  rev integer;
  payload jsonb := args->'assignment';
begin
  if op in ('open','save') then
    select * into a from histobias.assignments where id = aid
      and password_digest = sha256(convert_to(args->>'password','UTF8')) for update;
    if not found then raise insufficient_privilege; end if;
    if op = 'open' then
      return jsonb_build_object('assignment',a.snapshot,'guidelines',(select sections from histobias.codebook),'state',a.draft,'revision',a.revision);
    end if;
    n := (args->>'finished')::integer;
    if n is null or n < 0 or n > a.total or jsonb_typeof(args->'state'->'readings') is distinct from 'object'
      then raise invalid_parameter_value; end if;
    update histobias.assignments set last_saved = now(), draft = (args->'state') - 'passages', finished = n, revision = revision + 1
      where id = aid and revision = (args->>'revision')::integer returning revision into rev;
    return jsonb_build_object('revision',rev);
  end if;
  if actor is null or not exists(
    select 1 from auth.users u join histobias.allowed_emails e on e.email = lower(u.email)
    where u.id = actor and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
  ) then raise insufficient_privilege; end if;
  insert into histobias.organizers(id) values(actor) on conflict do nothing;
  if op = 'ppc_review' then
    if args ? 'review' then
      insert into histobias.ppc_reviews(owner_id,fingerprint,review)
        values(actor,args->>'fingerprint',args->'review') on conflict do nothing;
    end if;
    select review into result from histobias.ppc_reviews
      where owner_id=actor and fingerprint=args->>'fingerprint';
    return jsonb_build_object('review',result);
  elsif op = 'ppc_pool' then
    select jsonb_build_object('digest',digest,'payload',encode(ppc_pools.payload,'base64'))
      into result from histobias.ppc_pools where language=args->>'language';
    if result is null then raise exception 'PPC pool unavailable'; end if;
    return result;
  elsif op = 'ppc_index' then
    select jsonb_build_object('digest',digest,'payload',encode(ppc_indexes.payload,'base64'))
      into result from histobias.ppc_indexes where language=args->>'language';
    if result is null then raise exception 'PPC index unavailable'; end if;
    return result;
  elsif op = 'workspace' then
    select jsonb_build_object('state',workspace,'guidelines',(select sections from histobias.codebook),'revision',revision) into result from histobias.organizers where id = actor;
    return result;
  elsif op = 'save_workspace' then
    update histobias.organizers set workspace = args->'state', revision = revision + 1
      where id = actor and revision = (args->>'revision')::integer returning revision into rev;
    return jsonb_build_object('revision',rev);
  elsif op = 'list' then
    select jsonb_agg(jsonb_build_object('id',id,'name',snapshot->'name','language',snapshot->'language','email',snapshot->'email',
      'workflowDirection',snapshot->'workflowDirection','iteration',snapshot#>'{schema,cyclePlan,iteration}',
      'lastSaved',last_saved,
      'passCounts',case when snapshot->>'workflowDirection' in ('cycles','passes') then jsonb_build_object(
        'C1',jsonb_array_length(jsonb_path_query_array(draft, '$.readings.*.A.sampleWorkflow.*.cycles.C1.saved ? (@ == true)')),
        'C2',jsonb_array_length(jsonb_path_query_array(draft, '$.readings.*.A.sampleWorkflow.*.cycles.C2.saved ? (@ == true)')),
        'C3',jsonb_array_length(jsonb_path_query_array(draft, '$.readings.*.A.sampleWorkflow.*.cycles.C3.saved ? (@ == true)'))
      ) end,
      'annotatorName',draft#>>'{profile,name}','total',total,'finished',finished,
      'status',case when finished=total then 'finished' when revision>0 then 'in-progress' else 'not-started' end)
      order by created_at desc) into result from histobias.assignments where owner_id = actor;
    return coalesce(result,'[]');
  elsif op = 'backup' then
    select jsonb_agg(jsonb_build_object('assignment',snapshot,'state',draft,'revision',revision))
      into result from histobias.assignments where owner_id = actor;
    return jsonb_build_object('format','histobias-rrze-1','assignments',coalesce(result,'[]'),
      'guidelines',(select sections from histobias.codebook),'workspace',(select workspace from histobias.organizers where id=actor));
  elsif op = 'create' then
    if payload ? 'language' and coalesce(payload->>'language','') not in ('de','en','it','pl','tr') then
      raise invalid_parameter_value;
    end if;
    aid := gen_random_uuid();
    secret := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
    select sum(jsonb_array_length(p->'sampleUnits')) into n from jsonb_array_elements(payload->'passages') p;
    insert into histobias.assignments(id,owner_id,snapshot,password_digest,total) values
      (aid,actor,payload || jsonb_build_object('id',aid),sha256(convert_to(secret,'UTF8')),n);
    return jsonb_build_object('id',aid,'password',secret,'total',n,'finished',0,'status','not-started');
  end if;
  select * into a from histobias.assignments where id=aid and owner_id=actor;
  if not found then raise insufficient_privilege; end if;
  if op = 'rotate' then
    secret := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
    update histobias.assignments set password_digest=sha256(convert_to(secret,'UTF8')) where id=aid and owner_id=actor;
    return jsonb_build_object('password',secret);
  elsif op = 'responses' then
    return jsonb_build_object('assignment',a.snapshot,'readings',coalesce(a.draft->'readings','{}'::jsonb),'profile',a.draft->'profile');
  end if;
  raise insufficient_privilege;
end;
$$;
revoke all on function public.histo_api(text,jsonb) from public;
grant execute on function public.histo_api(text,jsonb) to anon, authenticated;
commit;
