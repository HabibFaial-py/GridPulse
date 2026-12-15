begin;

create function public.gp_valid_printed_usage(entries jsonb, bill_month text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare item jsonb;
declare seen text[] := '{}';
declare m text;
begin
  if jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) > 13 then return false; end if;
  for item in select value from jsonb_array_elements(entries) loop
    if jsonb_typeof(item) <> 'object' or not (item ?& array['month','units']) then return false; end if;
    if (item - 'month' - 'units') <> '{}'::jsonb
        or jsonb_typeof(item->'month') <> 'string' or jsonb_typeof(item->'units') <> 'number' then
      return false;
    end if;
    m := item->>'month';
    if m !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or m >= bill_month or m = any(seen)
        or (item->>'units')::numeric not between 0 and 100000000 then return false; end if;
    seen := array_append(seen,m);
  end loop;
  return true;
end;
$$;

create table public.electricity_bills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  installation_id uuid,
  provider text not null check (provider in ('K-Electric','LESCO','IESCO','MEPCO','Other')),
  billing_month text not null check (billing_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  period_start date,
  period_end date,
  due_date date,
  tariff_category text check (tariff_category ~ '^[A-Z][A-Z0-9()/ -]{0,19}$'),
  sanctioned_kw numeric check (sanctioned_kw > 0 and sanctioned_kw <= 10000),
  multiplier numeric check (multiplier > 0 and multiplier <= 10000),
  total_units numeric not null check (total_units between 0 and 100000000),
  peak_units numeric check (peak_units between 0 and 100000000),
  off_peak_units numeric check (off_peak_units between 0 and 100000000),
  import_units numeric check (import_units between 0 and 100000000),
  export_units numeric check (export_units between 0 and 100000000),
  current_reading numeric check (current_reading between 0 and 100000000),
  previous_reading numeric check (previous_reading between 0 and 100000000),
  energy_charges numeric check (energy_charges between -100000000 and 100000000),
  fixed_charges numeric check (fixed_charges between -100000000 and 100000000),
  taxes numeric check (taxes between -100000000 and 100000000),
  surcharges numeric check (surcharges between -100000000 and 100000000),
  fuel_adjustment numeric check (fuel_adjustment between -100000000 and 100000000),
  arrears numeric check (arrears between -100000000 and 100000000),
  total_payable numeric check (total_payable between -100000000 and 100000000),
  printed_history jsonb not null default '[]' check (
    pg_column_size(printed_history) <= 4096 and public.gp_valid_printed_usage(printed_history,billing_month)
  ),
  currency text not null default 'PKR' check (currency = 'PKR'),
  source text not null check (source in ('manual','scan')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_start < period_end),
  check (due_date >= period_end),
  foreign key (owner_id,installation_id) references public.household_installations(owner_id,id) on delete cascade,
  unique nulls not distinct (owner_id,installation_id,provider,billing_month)
);
create index electricity_bills_owner_month on public.electricity_bills(owner_id,billing_month desc,id);
create trigger electricity_bills_touch before update on public.electricity_bills
  for each row execute function public.gridpulse_touch_updated_at();
alter table public.electricity_bills enable row level security;
revoke all on public.electricity_bills from public,anon,authenticated;
grant select,delete on public.electricity_bills to authenticated;
grant insert(installation_id,provider,billing_month,period_start,period_end,due_date,tariff_category,
  sanctioned_kw,multiplier,total_units,peak_units,off_peak_units,import_units,export_units,current_reading,previous_reading,
  energy_charges,fixed_charges,taxes,surcharges,fuel_adjustment,arrears,total_payable,printed_history,currency,source)
  on public.electricity_bills to authenticated;
grant update(installation_id,provider,billing_month,period_start,period_end,due_date,tariff_category,
  sanctioned_kw,multiplier,total_units,peak_units,off_peak_units,import_units,export_units,current_reading,previous_reading,
  energy_charges,fixed_charges,taxes,surcharges,fuel_adjustment,arrears,total_payable,printed_history,currency,source)
  on public.electricity_bills to authenticated;
create policy electricity_bill_owner on public.electricity_bills to authenticated
  using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
commit;
