begin;

alter table public.notification_deliveries
  add column channel text not null default 'telegram' check (channel in ('telegram', 'email')),
  add column recipient_hash bytea check (octet_length(recipient_hash) = 32),
  add column provider_message_id text check (length(provider_message_id) between 1 and 500);
alter table public.notification_deliveries alter column channel set default 'email';

create table public.email_notification_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  installation_id uuid,
  enabled boolean not null default false,
  recipient_hash bytea check (octet_length(recipient_hash) = 32),
  revision uuid not null default gen_random_uuid(),
  timezone text not null default 'Asia/Karachi',
  delivery_time time not null default '08:00',
  plan_day int not null default 0 check (plan_day in (0, 1)),
  foreign key (owner_id, installation_id)
    references public.household_installations(owner_id, id) on delete set null (installation_id)
);

create table public.notification_email_budget (
  utc_day date primary key,
  attempts int not null check (attempts between 1 and 200),
  test_attempts int not null check (test_attempts between 0 and attempts)
);

alter table public.email_notification_preferences enable row level security;
alter table public.notification_email_budget enable row level security;
revoke all on public.email_notification_preferences, public.notification_email_budget
  from public, anon, authenticated;
grant select on public.email_notification_preferences to service_role;
grant select, insert, update on public.notification_email_budget to service_role;

-- Keep historical outcomes. Pending Telegram jobs cannot enter the email queue.
update public.notification_deliveries
  set status=case when status='sending' then 'unknown' else 'cancelled' end,
      error_category=case when status='sending' then 'abandoned_send' else 'channel_retired' end
  where channel='telegram' and status in ('pending','sending');

update public.energy_jobs j set status='failed',lease_id=null,lease_until=null,error_category='channel_retired'
  where j.status in ('pending','running') and exists (
    select 1 from public.notification_deliveries d
      where d.id=j.notification_id and d.channel='telegram');

revoke execute on function public.gp_telegram_account(text,text,jsonb),
  public.gp_telegram_update(bigint,bigint,text,text,text),
  public.gp_begin_delivery(uuid,uuid)
  from public, anon, authenticated, service_role;

create function public.gp_email_account(action text, config jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pref public.email_notification_preferences;
  requested uuid;
  verified_email text;
  verified_hash bytea;
  moment timestamptz := now();
  notice_id uuid;
begin
  if uid is null then raise insufficient_privilege; end if;
  select u.email into verified_email from auth.users u
    where u.id=uid and u.email_confirmed_at is not null and nullif(u.email,'') is not null
      and (u.banned_until is null or u.banned_until<=moment);
  verified_hash := sha256(convert_to(lower(verified_email),'UTF8'));

  if action = 'status' then
    select * into pref from public.email_notification_preferences where owner_id=uid;
  elsif action in ('configure','unsubscribe','test') then
    insert into public.email_notification_preferences(owner_id) values(uid) on conflict do nothing;
    select * into pref from public.email_notification_preferences where owner_id=uid for update;
    if action='configure' then
      requested := (config->>'installation_id')::uuid;
      if not exists (select 1 from pg_catalog.pg_timezone_names where name=config->>'timezone')
        or (requested is not null and not exists (
          select 1 from public.household_installations where owner_id=uid and id=requested))
        or (coalesce((config->>'enabled')::boolean,false) and requested is null) then
        return jsonb_build_object('error','Choose your household and a valid timezone.');
      end if;
      if coalesce((config->>'enabled')::boolean,false) and verified_hash is null then
        return jsonb_build_object('error','Verify your account email before enabling daily email.');
      end if;
      update public.email_notification_preferences set
        enabled=coalesce((config->>'enabled')::boolean,false),
        installation_id=requested, timezone=config->>'timezone',
        delivery_time=(config->>'delivery_time')::time, plan_day=(config->>'plan_day')::int,
        recipient_hash=case when (config->>'enabled')::boolean then verified_hash end,
        revision=gen_random_uuid()
      where owner_id=uid returning * into pref;
    elsif action='unsubscribe' then
      update public.email_notification_preferences set
        enabled=false, recipient_hash=null, revision=gen_random_uuid()
      where owner_id=uid returning * into pref;
    else
      if verified_hash is null then return jsonb_build_object('error','Verify your account email first.'); end if;
      if exists (
          select 1 from public.notification_deliveries where owner_id=uid and channel='email'
            and notification_type='test' and scheduled_for > moment-interval '10 minutes'
        ) or (
          select count(*) from public.notification_deliveries where owner_id=uid and channel='email'
            and notification_type='test' and scheduled_for > moment-interval '24 hours'
        ) >= 3 then
        return jsonb_build_object('error','Test email limit reached. Check the latest delivery status.',
                                  'rate_limited',true);
      end if;
      insert into public.notification_deliveries(owner_id,channel,notification_type,scheduled_for,
        expires_at,connection_version,recipient_hash,idempotency_key)
      values(uid,'email','test',moment,moment+interval '30 minutes',pref.revision,verified_hash,
        'email-test:' || uid || ':' || floor(extract(epoch from moment)/600)::text)
      returning id into notice_id;
      insert into public.energy_jobs(owner_id,notification_id,kind,due_at,expires_at,idempotency_key)
        values(uid,notice_id,'delivery',moment,moment+interval '30 minutes','deliver:' || notice_id);
    end if;
  else
    raise invalid_parameter_value;
  end if;

  if action in ('configure','unsubscribe') then
    update public.notification_deliveries set status='cancelled',error_category='preferences_changed'
      where owner_id=uid and channel='email' and status='pending';
  end if;
  return jsonb_build_object(
    'email',verified_email, 'enabled',
      coalesce(pref.enabled and pref.installation_id is not null and pref.recipient_hash=verified_hash,false),
    'installation_id',pref.installation_id, 'timezone',pref.timezone, 'delivery_time',pref.delivery_time,
    'plan_day',pref.plan_day, 'test_queued',notice_id is not null,
    'latest_delivery',(select jsonb_build_object('status',d.status,'type',d.notification_type,
      'scheduled_for',d.scheduled_for,'error_category',d.error_category)
      from public.notification_deliveries d where d.owner_id=uid and d.channel='email'
      order by d.scheduled_for desc limit 1),
    'last_sent_at',(select max(d.sent_at) from public.notification_deliveries d
      where d.owner_id=uid and d.channel='email')
  );
end;
$$;

create or replace function public.gp_enqueue_jobs(daily_enabled boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  bucket timestamptz := date_bin(interval '1 hour',now(),timestamptz '2000-01-01 00:00:00+00');
begin
  insert into public.energy_jobs(kind,due_at,expires_at,idempotency_key)
    values ('weather',now(),bucket+interval '2 hours','weather:' || extract(epoch from bucket)::text),
           ('twin',now(),bucket+interval '2 hours','twin:' || extract(epoch from bucket)::text)
    on conflict(idempotency_key) do nothing;

  if daily_enabled then
    with local_slots as (
      select p.*, d.day, ((d.day + p.delivery_time) at time zone p.timezone) as intended
      from public.email_notification_preferences p
      cross join lateral (values ((now() at time zone p.timezone)::date),
                                  ((now() at time zone p.timezone)::date-1)) d(day)
      where p.enabled and p.installation_id is not null and p.recipient_hash is not null
    ), due as (
      insert into public.notification_deliveries(owner_id,installation_id,channel,notification_type,
        scheduled_for,expires_at,target_date,connection_version,recipient_hash,idempotency_key)
      select owner_id,installation_id,'email','daily',intended,intended+interval '90 minutes',
        (intended at time zone 'Asia/Karachi')::date+plan_day,revision,recipient_hash,
        'email-daily:' || owner_id || ':' || day::text
      from local_slots s where intended > now()-interval '90 minutes' and intended<=now()
        and not exists (select 1 from public.notification_deliveries n
          where n.idempotency_key='email-daily:' || s.owner_id || ':' || s.day::text)
      order by intended,owner_id limit 100
      on conflict(idempotency_key) do nothing
      returning id,owner_id,expires_at
    )
    insert into public.energy_jobs(owner_id,notification_id,kind,due_at,expires_at,idempotency_key)
      select owner_id,id,'analysis',now(),expires_at,'analyze:' || id from due;
  end if;
end;
$$;

create function public.gp_begin_email_delivery(job_id uuid, run_id uuid, daily_budget int)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  j public.energy_jobs;
  d public.notification_deliveries;
  p public.email_notification_preferences;
  verified_email text;
  test_attempt int;
begin
  if daily_budget is null or daily_budget not between 1 and 200 then raise invalid_parameter_value; end if;
  select * into j from public.energy_jobs where id=job_id and lease_id=run_id and kind='delivery'
    and status='running' and lease_until>now() for update;
  if not found then return null; end if;
  select * into d from public.notification_deliveries where id=j.notification_id;
  if d.channel is distinct from 'email' or d.status is distinct from 'pending'
    or d.expires_at<=now() then return null; end if;
  select * into p from public.email_notification_preferences where owner_id=d.owner_id for update;
  if p.revision is distinct from d.connection_version
    or (d.notification_type='daily' and (not p.enabled or p.installation_id is distinct from d.installation_id)) then
    return null;
  end if;
  select u.email into verified_email from auth.users u where u.id=d.owner_id
    and u.email_confirmed_at is not null and nullif(u.email,'') is not null
    and (u.banned_until is null or u.banned_until<=now());
  if verified_email is null or d.recipient_hash is distinct from sha256(convert_to(lower(verified_email),'UTF8')) then
    return null;
  end if;
  test_attempt := case when d.notification_type='test' then 1 else 0 end;
  insert into public.notification_email_budget(utc_day,attempts,test_attempts)
    values((now() at time zone 'UTC')::date,1,test_attempt)
  on conflict(utc_day) do update set
    attempts=notification_email_budget.attempts+1,
    test_attempts=notification_email_budget.test_attempts+test_attempt
  where notification_email_budget.attempts<daily_budget
    and (test_attempt=0 or notification_email_budget.test_attempts<greatest(1,daily_budget/10));
  if not found then return jsonb_build_object('budget_exhausted',true); end if;
  update public.notification_deliveries set status='sending',attempts=attempts+1,last_attempt_at=now()
    where id=d.id and status='pending';
  if not found then return null; end if;
  return jsonb_build_object('email',verified_email);
end;
$$;

create function public.gp_finish_email_job(job_id uuid, run_id uuid, outcome text, category text,
  retry_seconds int, saved_analysis uuid, provider_id text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  notice_id uuid;
begin
  select notification_id into notice_id from public.energy_jobs
    where id=job_id and lease_id=run_id and status='running' and lease_until>now() for update;
  if not found then return; end if;
  perform public.gp_finish_job(job_id,run_id,outcome,category,retry_seconds,saved_analysis);
  if outcome='sent' and provider_id is not null then
    update public.notification_deliveries set provider_message_id=provider_id
      where id=notice_id and channel='email' and status='sent';
  end if;
end;
$$;

-- Resolve the verified Auth address behind a service-only function. The API
-- never grants service_role direct access to the Auth Users table.
alter function public.gp_begin_email_delivery(uuid,uuid,int) security definer;
revoke all on function public.gp_email_account(text,jsonb),
  public.gp_begin_email_delivery(uuid,uuid,int),
  public.gp_finish_email_job(uuid,uuid,text,text,int,uuid,text)
  from public, anon, authenticated;
grant execute on function public.gp_email_account(text,jsonb) to authenticated;
grant execute on function public.gp_begin_email_delivery(uuid,uuid,int),
  public.gp_finish_email_job(uuid,uuid,text,text,int,uuid,text) to service_role;

commit;
