begin;

alter table public.energy_analyses add column automation_key text unique;
alter table public.energy_analyses add unique (owner_id, id);

create table public.telegram_connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  chat_id bigint check (chat_id > 0),
  link_hash text unique check (link_hash ~ '^[a-f0-9]{64}$'),
  link_expires timestamptz,
  pending_chat bigint check (pending_chat > 0),
  confirm_hash text check (confirm_hash ~ '^[a-f0-9]{64}$'),
  confirm_expires timestamptz,
  confirmation_attempts int not null default 0,
  enabled boolean not null default false,
  connection_version uuid not null default gen_random_uuid(),
  installation_id uuid,
  delivery_time time not null default '08:00',
  timezone text not null default 'Asia/Karachi',
  plan_day int not null default 0 check (plan_day in (0, 1)),
  unique (chat_id),
  foreign key (owner_id, installation_id)
    references public.household_installations(owner_id, id) on delete set null (installation_id)
);

create table public.telegram_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now()
);

create table public.telegram_command_limits (
  chat_id bigint primary key,
  last_command timestamptz not null default now()
);

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  installation_id uuid,
  analysis_id uuid,
  notification_type text not null check (notification_type in ('daily','test')),
  scheduled_for timestamptz not null,
  expires_at timestamptz not null,
  target_date date,
  connection_version uuid not null,
  status text not null default 'pending'
    check (status in ('pending','sending','sent','failed','unknown','cancelled')),
  attempts int not null default 0,
  last_attempt_at timestamptz,
  error_category text,
  sent_at timestamptz,
  idempotency_key text not null unique,
  foreign key (owner_id, analysis_id) references public.energy_analyses(owner_id, id)
    on delete set null (analysis_id),
  foreign key (owner_id, installation_id)
    references public.household_installations(owner_id, id) on delete cascade
);
create index notification_owner_schedule on public.notification_deliveries(owner_id, scheduled_for desc);

create table public.energy_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  notification_id uuid references public.notification_deliveries(id) on delete cascade,
  kind text not null check (kind in ('weather','twin','analysis','delivery')),
  status text not null default 'pending' check (status in ('pending','running','completed','failed')),
  due_at timestamptz not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  error_category text,
  idempotency_key text not null unique
);
create index energy_jobs_due on public.energy_jobs(due_at) where status = 'pending';
create index energy_jobs_leases on public.energy_jobs(lease_until) where status = 'running';

create table public.energy_scheduler_lease (
  id int primary key check (id = 1),
  lease_id uuid,
  lease_until timestamptz not null
);

alter table public.telegram_connections enable row level security;
alter table public.telegram_updates enable row level security;
alter table public.telegram_command_limits enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.energy_jobs enable row level security;
alter table public.energy_scheduler_lease enable row level security;
revoke all on public.telegram_connections, public.telegram_updates, public.telegram_command_limits,
  public.notification_deliveries, public.energy_jobs, public.energy_scheduler_lease
  from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_connections, public.telegram_updates,
  public.telegram_command_limits, public.notification_deliveries, public.energy_jobs,
  public.energy_scheduler_lease to service_role;
grant select, insert on public.energy_analyses to service_role;
grant select on public.household_installations to service_role;

-- The authenticated flow exposes statuses only, with no access to Telegram identifiers.
create function public.gp_telegram_account(
  action text, value text default null, config jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  link public.telegram_connections;
  requested uuid;
  moment timestamptz := now();
  notice_id uuid;
begin
  if uid is null then raise insufficient_privilege; end if;
  if action = 'status' then
    select * into link from public.telegram_connections where owner_id = uid;
  elsif action = 'issue' then
    insert into public.telegram_connections(owner_id) values (uid) on conflict do nothing;
    update public.telegram_connections set link_hash = value, link_expires = moment + interval '10 minutes',
      pending_chat = null, confirm_hash = null, confirm_expires = null, confirmation_attempts = 0
      where owner_id = uid and chat_id is null returning * into link;
    if not found then return jsonb_build_object('error','Disconnect Telegram before linking another chat.'); end if;
  elsif action = 'confirm' then
    select * into link from public.telegram_connections where owner_id = uid for update;
    if link.pending_chat is null or link.confirm_expires < moment or link.confirmation_attempts >= 5 then
      return jsonb_build_object('error','The confirmation expired. Start a new connection.');
    end if;
    if link.confirm_hash is distinct from value then
      update public.telegram_connections set confirmation_attempts = confirmation_attempts + 1 where owner_id = uid;
      return jsonb_build_object('error','The confirmation code did not match.');
    end if;
    begin
      update public.telegram_connections set chat_id = pending_chat, pending_chat = null,
        confirm_hash = null, confirm_expires = null, enabled = false, connection_version = gen_random_uuid()
        where owner_id = uid and chat_id is null returning * into link;
    exception when unique_violation then
      return jsonb_build_object('error','This Telegram chat belongs to another GridPulse account.');
    end;
  elsif action = 'disconnect' then
    delete from public.telegram_connections where owner_id = uid;
  elsif action = 'configure' then
    requested := (config->>'installation_id')::uuid;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = config->>'timezone') or
      (requested is not null and not exists (
        select 1 from public.household_installations where owner_id=uid and id=requested
      )) or (coalesce((config->>'enabled')::boolean,false) and requested is null) then
      return jsonb_build_object('error','Choose your household and a valid timezone.');
    end if;
    update public.telegram_connections set enabled = coalesce((config->>'enabled')::boolean,false),
      installation_id = requested, timezone = config->>'timezone',
      delivery_time = (config->>'delivery_time')::time, plan_day = (config->>'plan_day')::int,
      connection_version = gen_random_uuid()
      where owner_id=uid and chat_id is not null returning * into link;
    if not found then return jsonb_build_object('error','Connect and confirm your Telegram chat first.'); end if;
  elsif action = 'test' then
    select * into link from public.telegram_connections where owner_id=uid for update;
    if link.chat_id is null then return jsonb_build_object('error','Connect Telegram first.'); end if;
    if exists (select 1 from public.notification_deliveries where owner_id=uid and
               notification_type='test' and scheduled_for > moment - interval '5 minutes') then
      return jsonb_build_object('error','A test was already queued recently. Check delivery status.');
    end if;
    insert into public.notification_deliveries(owner_id, installation_id, notification_type, scheduled_for,
      expires_at, connection_version, idempotency_key)
      values(uid,link.installation_id,'test',moment,moment + interval '30 minutes',link.connection_version,
             'test:' || uid::text || ':' || floor(extract(epoch from moment)/300)::text)
      returning id into notice_id;
    insert into public.energy_jobs(owner_id,notification_id,kind,due_at,expires_at,idempotency_key)
      values(uid, notice_id,'delivery',moment,moment + interval '30 minutes','deliver:' || notice_id);
  else
    raise invalid_parameter_value;
  end if;
  if action in ('configure','disconnect') then
    update public.notification_deliveries set status='cancelled', error_category='preferences_changed'
      where owner_id=uid and status='pending';
  end if;
  return jsonb_build_object(
    'connected', link.chat_id is not null, 'awaiting_confirmation',link.pending_chat is not null
      and coalesce(link.confirm_expires > moment,false), 'enabled',coalesce(link.enabled,false),
    'installation_id',link.installation_id,'timezone',link.timezone,'delivery_time',link.delivery_time,
    'plan_day',link.plan_day, 'test_queued',notice_id is not null,
    'latest_delivery',(select jsonb_build_object('status',d.status,'type',d.notification_type,
      'scheduled_for',d.scheduled_for,'error_category',d.error_category)
      from public.notification_deliveries d where d.owner_id=uid order by d.scheduled_for desc limit 1),
    'last_sent_at',(select max(d.sent_at) from public.notification_deliveries d where d.owner_id=uid)
  );
end;
$$;

create function public.gp_telegram_update(
  incoming_id bigint, incoming_chat bigint, command text, token_hash text, code_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  link public.telegram_connections;
  record jsonb;
  use_date date;
begin
  insert into public.telegram_updates(update_id) values(incoming_id) on conflict do nothing;
  if not found then return '{"state":"ignored"}'; end if;
  insert into public.telegram_command_limits(chat_id) values(incoming_chat)
    on conflict (chat_id) do update set last_command=now()
    where telegram_command_limits.last_command <= now() - interval '4 seconds';
  if not found then return '{"state":"ignored"}'; end if;
  if command='link' then
    if exists(select 1 from public.telegram_connections where chat_id=incoming_chat) then
      return '{"state":"conflict"}';
    end if;
    update public.telegram_connections set pending_chat=incoming_chat, confirm_hash=code_hash,
      confirm_expires=now()+interval '10 minutes', link_hash=null, link_expires=null,
      confirmation_attempts=0
      where link_hash=token_hash and link_expires>now() and chat_id is null;
    if found then return '{"state":"confirm"}'; end if;
    return '{"state":"expired"}';
  end if;

  select * into link from public.telegram_connections where chat_id=incoming_chat for update;
  if link.owner_id is null then return '{"state":"unlinked"}'; end if;
  if command='stop' then
    update public.telegram_connections set enabled=false where owner_id=link.owner_id;
    update public.notification_deliveries set status='cancelled',error_category='unsubscribed'
      where owner_id=link.owner_id and notification_type='daily' and status='pending';
    return '{"state":"stopped"}';
  end if;
  if command in ('today','tomorrow') then
    use_date := (now() at time zone 'Asia/Karachi')::date + case when command='tomorrow' then 1 else 0 end;
    select to_jsonb(a) into record from public.energy_analyses a
      join public.household_installations h on h.id=a.installation_id and h.owner_id=a.owner_id
      where a.owner_id=link.owner_id and a.installation_id=link.installation_id and a.analysis_date=use_date
        and a.created_at>=h.updated_at and a.solver_status='optimal'
      order by a.created_at desc limit 1;
    return jsonb_build_object('state',case when record is null then 'no_plan' else 'plan' end,'analysis',record);
  end if;
  return jsonb_build_object('state','linked','enabled',link.enabled,'has_installation',link.installation_id is not null);
end;
$$;

create function public.gp_scheduler_lock(run_id uuid, seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if seconds=0 then
    update public.energy_scheduler_lease set lease_until=now()
      where id=1 and lease_id=run_id;
    return found;
  end if;
  insert into public.energy_scheduler_lease(id,lease_id,lease_until)
    values(1,run_id,now()+make_interval(secs=>least(greatest(seconds,60),900)))
    on conflict(id) do update set lease_id=excluded.lease_id,lease_until=excluded.lease_until
    where energy_scheduler_lease.lease_until <= now();
  return found;
end;
$$;

create function public.gp_enqueue_jobs(daily_enabled boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  bucket timestamptz := date_bin(interval '1 hour',now(),timestamptz '2000-01-01 00:00:00+00');
begin
  delete from public.telegram_updates where received_at < now()-interval '7 days';
  delete from public.telegram_command_limits where last_command < now()-interval '1 day';
  update public.telegram_connections set link_hash=null,link_expires=null
    where link_expires<=now();
  update public.telegram_connections set pending_chat=null,confirm_hash=null,confirm_expires=null
    where confirm_expires<=now();

  insert into public.energy_jobs(kind,due_at,expires_at,idempotency_key)
    values ('weather',now(),bucket+interval '2 hours','weather:' || extract(epoch from bucket)::text),
           ('twin',now(),bucket+interval '2 hours','twin:' || extract(epoch from bucket)::text)
    on conflict(idempotency_key) do nothing;

  if daily_enabled then
    with local_slots as (
      select c.*, d.day,
        ((d.day + c.delivery_time) at time zone c.timezone) as intended
      from public.telegram_connections c
      cross join lateral (values ((now() at time zone c.timezone)::date),
                                  ((now() at time zone c.timezone)::date-1)) d(day)
      where c.chat_id is not null and c.enabled and c.installation_id is not null
    ), due as (
      insert into public.notification_deliveries(owner_id,installation_id,notification_type,
        scheduled_for,expires_at,target_date,connection_version,idempotency_key)
      select owner_id,installation_id,'daily',intended,intended+interval '90 minutes',
        (intended at time zone 'Asia/Karachi')::date + plan_day,connection_version,
        'daily:' || owner_id || ':' || day::text
      from local_slots s where intended between now()-interval '90 minutes' and now()
        and not exists (select 1 from public.notification_deliveries n
                        where n.idempotency_key = 'daily:' || s.owner_id || ':' || s.day::text)
      order by intended limit 100
      on conflict(idempotency_key) do nothing
      returning id,owner_id,expires_at
    )
    insert into public.energy_jobs(owner_id,notification_id,kind,due_at,expires_at,idempotency_key)
      select owner_id,id,'analysis',now(),expires_at,'analyze:' || id from due;
  end if;
end;
$$;

create function public.gp_claim_job(run_id uuid, seconds int, max_attempts int)
returns setof public.energy_jobs language plpgsql security invoker set search_path = '' as $$
begin
  -- Abandoned sends may already have reached Telegram. Record uncertainty without retrying.
  update public.notification_deliveries d set status='unknown',error_category='abandoned_send'
    from public.energy_jobs j where j.notification_id=d.id and j.kind='delivery'
      and j.status='running' and j.lease_until <= now() and d.status='sending';
  update public.energy_jobs j set status='failed',error_category='uncertain_delivery',
    lease_until=null,lease_id=null
    where j.status='running' and j.lease_until<=now() and j.kind='delivery' and exists(
      select 1 from public.notification_deliveries d where d.id=j.notification_id and d.status='unknown');
  update public.energy_jobs set status='pending',due_at=now(),lease_until=null,lease_id=null
    where status='running' and lease_until<=now();
  with expired as (
    update public.energy_jobs set status='failed',error_category='window_or_attempt_limit'
      where status='pending' and (expires_at<=now() or attempts>=max_attempts)
      returning notification_id
  )
  update public.notification_deliveries set status='failed',error_category='window_or_attempt_limit'
    where id in (select notification_id from expired) and status='pending';

  return query
  update public.energy_jobs j set status='running',attempts=j.attempts+1,lease_id=run_id,
    lease_until=now()+make_interval(secs=>least(greatest(seconds,60),600))
    where j.id=(select q.id from public.energy_jobs q
      where q.status='pending' and q.due_at<=now()
      order by case q.kind when 'delivery' then 0 when 'analysis' then 1 when 'weather' then 2 else 3 end,
               q.due_at,q.id
      for update skip locked limit 1)
    returning j.*;
end;
$$;

create function public.gp_begin_delivery(job_id uuid, run_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  j public.energy_jobs;
  d public.notification_deliveries;
  c public.telegram_connections;
begin
  select * into j from public.energy_jobs where id=job_id and lease_id=run_id
     and kind='delivery' and status='running' and lease_until>now() for update;
  if not found then return null; end if;
  select * into d from public.notification_deliveries where id=j.notification_id;
  select * into c from public.telegram_connections where owner_id=d.owner_id for update;
  if c.chat_id is null or c.connection_version is distinct from d.connection_version
    or (d.notification_type='daily' and not c.enabled) or d.expires_at<=now() then
    return null;
  end if;
  update public.notification_deliveries set status='sending',attempts=attempts+1,last_attempt_at=now()
    where id=d.id and status='pending';
  if not found then return null; end if;
  return jsonb_build_object('chat_id',c.chat_id);
end;
$$;

create function public.gp_finish_job(
  job_id uuid, run_id uuid, outcome text, category text, retry_seconds integer default 0,
  saved_analysis uuid default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  j public.energy_jobs;
  d public.notification_deliveries;
begin
  select * into j from public.energy_jobs where id=job_id and lease_id=run_id
    and status='running' and lease_until>now() for update;
  if not found then return; end if;
  if outcome not in ('completed','sent','failed','retry','unknown','cancelled','ready') then
    raise invalid_parameter_value;
  end if;
  if outcome='retry' and j.expires_at<=now()+make_interval(secs=>retry_seconds) then
    outcome := 'failed';
  end if;
  update public.energy_jobs set status=case
      when outcome='retry' then 'pending'
      when outcome in ('completed','sent','ready','cancelled') then 'completed'
      else 'failed' end,
    due_at=case when outcome='retry' then now()+make_interval(secs=>retry_seconds) else due_at end,
    lease_id=null,lease_until=null,error_category=category where id=j.id;
  if outcome='ready' then
    update public.notification_deliveries set analysis_id=saved_analysis
      where id=j.notification_id and status='pending' returning * into d;
    if found then
      insert into public.energy_jobs(owner_id,notification_id,kind,due_at,expires_at,idempotency_key)
        values(d.owner_id,d.id,'delivery',now(),d.expires_at,'deliver:' || d.id)
        on conflict(idempotency_key) do nothing;
    end if;
  elsif j.notification_id is not null and outcome in ('sent','failed','retry','unknown','cancelled') then
    update public.notification_deliveries set
      status=case when outcome='retry' then 'pending' else outcome end,
      error_category=category,sent_at=case when outcome='sent' then now() else sent_at end
      where id=j.notification_id and status in ('pending','sending');
  end if;
end;
$$;

revoke all on function
  public.gp_telegram_account(text,text,jsonb), public.gp_telegram_update(bigint,bigint,text,text,text),
  public.gp_scheduler_lock(uuid,integer), public.gp_enqueue_jobs(boolean),
  public.gp_claim_job(uuid,int,int), public.gp_begin_delivery(uuid,uuid),
  public.gp_finish_job(uuid,uuid,text,text,int,uuid)
  from public, anon, authenticated;
grant execute on function public.gp_telegram_account(text,text,jsonb) to authenticated;
grant execute on function public.gp_telegram_update(bigint,bigint,text,text,text),
  public.gp_scheduler_lock(uuid,integer), public.gp_enqueue_jobs(boolean),
  public.gp_claim_job(uuid,int,int), public.gp_begin_delivery(uuid,uuid),
  public.gp_finish_job(uuid,uuid,text,text,int,uuid) to service_role;

commit;
