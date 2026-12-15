begin;

-- A single service-only transaction reserves a model attempt before outbound I/O.
create table public.copilot_usage (
  usage_day date not null,
  bucket text not null,
  attempts integer not null check (attempts > 0),
  primary key (usage_day, bucket)
);
alter table public.copilot_usage enable row level security;
revoke all on public.copilot_usage from public, anon, authenticated;

create function public.gp_reserve_copilot(p_user uuid, p_personal integer, p_global integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'Asia/Karachi')::date;
begin
  perform pg_advisory_xact_lock(21312022);
  delete from public.copilot_usage where usage_day < d;
  if exists (select from public.copilot_usage where usage_day = d and
      ((bucket = 'all' and attempts >= p_global) or
       (bucket = p_user::text and attempts >= p_personal))) then
    return false;
  end if;
  insert into public.copilot_usage as u values (d,'all',1),(d,p_user::text,1)
    on conflict (usage_day,bucket) do update set attempts=u.attempts+1;
  return true;
end;
$$;
revoke all on function public.gp_reserve_copilot(uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.gp_reserve_copilot(uuid,integer,integer) to service_role;

-- Confirmed advisory snapshots are separate from full risk analyses.
create table public.copilot_plans (
  id uuid primary key,
  owner_id uuid not null default auth.uid(),
  installation_id uuid not null,
  created_at timestamptz not null default now(),
  action text not null check(action in ('save_plan','update_capacity')),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and pg_column_size(snapshot)<=32768),
  foreign key (owner_id,installation_id)
    references public.household_installations(owner_id,id) on delete cascade
);
alter table public.copilot_plans enable row level security;
revoke all on public.copilot_plans from public, anon, authenticated;
grant select,delete on public.copilot_plans to authenticated;
create policy own_plans on public.copilot_plans to authenticated using(owner_id=(select auth.uid()));

-- Only the API can submit the reviewed server-held payload. Lock and recheck the version
-- in the same transaction. An action is unique even across concurrent confirmation retries.
create function public.gp_confirm_copilot(p_user uuid,p_id uuid,p_home uuid,p_version timestamptz,
 p_expires timestamptz,p_action text,p_snapshot jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v timestamptz;
  capacity numeric;
begin
  select updated_at into v from public.household_installations
    where owner_id=p_user and id=p_home for update;
  if not found then return false; end if;
  if exists(select from public.copilot_plans where id=p_id and owner_id=p_user
      and installation_id=p_home and action=p_action) then return true; end if;
  if v is distinct from p_version or clock_timestamp()>=p_expires then return false; end if;
  if p_action='update_capacity' then
    capacity := (p_snapshot->>'capacity_kwh')::numeric;
    if capacity is null or capacity not between 1 and 250 then return false; end if;
    update public.household_installations
      set configuration=jsonb_set(configuration,'{battery,capacity_kwh}',to_jsonb(capacity))
      where owner_id=p_user and id=p_home and jsonb_typeof(configuration->'battery')='object';
    if not found then return false; end if;
  end if;
  insert into public.copilot_plans(id,owner_id,installation_id,action,snapshot)
    values(p_id,p_user,p_home,p_action,p_snapshot);
  return true;
end;
$$;
revoke all on function public.gp_confirm_copilot(uuid,uuid,uuid,timestamptz,timestamptz,text,jsonb)
 from public,anon,authenticated;
grant execute on function public.gp_confirm_copilot(uuid,uuid,uuid,timestamptz,timestamptz,text,jsonb)
 to service_role;
commit;
