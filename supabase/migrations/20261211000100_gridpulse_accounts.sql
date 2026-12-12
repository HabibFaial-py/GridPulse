begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 80),
  timezone text not null default 'Asia/Karachi' check (length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_installations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  household_size int not null default 4 check (household_size between 1 and 30),
  schema_version int not null default 1 check (schema_version > 0),
  configuration jsonb not null check (
    jsonb_typeof(configuration) = 'object' and
    configuration ?& array['latitude','longitude','solar','battery','tariff','load','risk','policy','scheduled_outage_slots']
    and pg_column_size(configuration) <= 65536
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.user_preferences (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  default_installation_id uuid,
  timezone text not null default 'Asia/Karachi' check (length(timezone) between 1 and 64),
  analysis_preferences jsonb not null default '{}' check (
    jsonb_typeof(analysis_preferences) = 'object' and pg_column_size(analysis_preferences) <= 8192
  ),
  notifications_enabled boolean not null default false,
  notification_time time not null default '08:00',
  notification_channel text not null default 'telegram' check (notification_channel in ('telegram','email')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, default_installation_id)
    references public.household_installations(owner_id, id) on delete set null (default_installation_id)
);

create table public.energy_analyses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  installation_id uuid not null,
  analysis_date date not null,
  created_at timestamptz not null default now(),
  configuration_snapshot jsonb not null check (jsonb_typeof(configuration_snapshot) = 'object'),
  forecast_metadata jsonb not null check (jsonb_typeof(forecast_metadata) = 'object'),
  optimization_result jsonb not null check (jsonb_typeof(optimization_result) = 'object'),
  baseline_result jsonb not null check (jsonb_typeof(baseline_result) = 'object' and not (baseline_result ? 'scenarios')),
  risk_result jsonb not null check (jsonb_typeof(risk_result) = 'object' and not (risk_result ? 'scenarios')),
  recommendations jsonb not null check (jsonb_typeof(recommendations) = 'object'),
  summary_metrics jsonb not null check (jsonb_typeof(summary_metrics) = 'object'),
  analysis_version int not null default 1 check (analysis_version > 0),
  solver_status text not null check (solver_status = 'optimal'),
  foreign key (owner_id, installation_id)
    references public.household_installations(owner_id, id) on delete cascade
);

create index energy_analyses_owner_created on public.energy_analyses(owner_id, created_at desc, id desc);
create index energy_analyses_installation_day on public.energy_analyses(owner_id, installation_id, analysis_date desc);
create index user_preferences_installation on public.user_preferences(owner_id, default_installation_id);

create function public.gridpulse_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.gridpulse_touch_updated_at() from public;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.gridpulse_touch_updated_at();
create trigger installations_touch before update on public.household_installations
  for each row execute function public.gridpulse_touch_updated_at();
create trigger preferences_touch before update on public.user_preferences
  for each row execute function public.gridpulse_touch_updated_at();

alter table public.profiles enable row level security;
alter table public.household_installations enable row level security;
alter table public.user_preferences enable row level security;
alter table public.energy_analyses enable row level security;
revoke all on public.profiles, public.household_installations, public.user_preferences,
  public.energy_analyses from public, anon, authenticated;
grant select, insert on public.profiles, public.user_preferences to authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;
grant update (default_installation_id, timezone, analysis_preferences, notifications_enabled,
  notification_time, notification_channel) on public.user_preferences to authenticated;
grant select, insert, delete on public.household_installations, public.energy_analyses to authenticated;
grant update (name, household_size, configuration, schema_version)
  on public.household_installations to authenticated;

create policy profile_owner on public.profiles to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy installation_owner on public.household_installations to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy preferences_owner on public.user_preferences to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy analysis_owner on public.energy_analyses to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create function public.save_gridpulse_preferences(
  p_display_name text, p_timezone text, p_default_installation_id uuid,
  p_analysis_preferences jsonb, p_notifications_enabled boolean,
  p_notification_time time, p_notification_channel text
) returns void language sql security invoker set search_path = '' as $$
  insert into public.profiles (id, display_name, timezone)
    values ((select auth.uid()), p_display_name, p_timezone)
    on conflict (id) do update set display_name = excluded.display_name, timezone = excluded.timezone;

  insert into public.user_preferences (default_installation_id, timezone, analysis_preferences,
    notifications_enabled, notification_time, notification_channel)
    values (p_default_installation_id, p_timezone, p_analysis_preferences,
            p_notifications_enabled, p_notification_time, p_notification_channel)
    on conflict (owner_id) do update set default_installation_id = excluded.default_installation_id,
      timezone = excluded.timezone, analysis_preferences = excluded.analysis_preferences,
      notifications_enabled = excluded.notifications_enabled,
      notification_time = excluded.notification_time, notification_channel = excluded.notification_channel;
$$;
revoke all on function public.save_gridpulse_preferences(text,text,uuid,jsonb,boolean,time,text)
  from public, anon, authenticated;
grant execute on function public.save_gridpulse_preferences(text,text,uuid,jsonb,boolean,time,text)
  to authenticated;

commit;
