begin;

create table public.digital_twin_reference (
  id text primary key check (id = 'karachi'),
  name text not null,
  configuration jsonb not null check (jsonb_typeof(configuration) = 'object'),
  schema_version int not null default 1 check (schema_version > 0)
);

insert into public.digital_twin_reference(id, name, configuration) values (
  'karachi', 'Karachi reference household',
  '{"latitude":24.8607,"longitude":67.0011,"solar":{"rated_dc_kw":6,"inverter_ac_kw":5,"system_loss_fraction":0.15,"panel_azimuth_deg":180,"panel_tilt_deg":25},"midnight_soc":0.6,"scheduled_outage_slots":[22,23,38,39]}'::jsonb
);

create table public.digital_twin_analyses (
  id bigint generated always as identity primary key,
  reference_id text not null references public.digital_twin_reference(id) on delete cascade,
  analysis_date date not null,
  forecast_retrieved_at timestamptz,
  generated_at timestamptz not null,
  freshness text not null check (freshness in ('live','cached','stale','synthetic')),
  analysis jsonb not null check (jsonb_typeof(analysis) = 'object'),
  summary jsonb not null check (jsonb_typeof(summary) = 'object'),
  unique (reference_id, analysis_date, generated_at),
  check (not (analysis->'optimized' ? 'scenarios') and not (analysis->'baseline' ? 'scenarios'))
);
create index digital_twin_latest on public.digital_twin_analyses(reference_id, generated_at desc);
alter table public.digital_twin_reference enable row level security;
alter table public.digital_twin_analyses enable row level security;
revoke all on public.digital_twin_reference, public.digital_twin_analyses
  from public, anon, authenticated;
grant select on public.digital_twin_reference, public.digital_twin_analyses to anon, authenticated;
grant insert, select on public.digital_twin_analyses to service_role;
grant usage on sequence public.digital_twin_analyses_id_seq to service_role;
create policy public_reference on public.digital_twin_reference for select to anon, authenticated
  using (id = 'karachi');
create policy public_twin_analysis on public.digital_twin_analyses for select to anon, authenticated
  using (reference_id = 'karachi');

commit;
