-- ============================================================================
-- LPS PERSONAL • MODULO DE CARGAS & HISTORICO DE PROGRESSAO (EXERCISE_LOGS)
-- ============================================================================

create table if not exists public.exercise_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  workout_id uuid,
  exercise_id text,
  exercise_name text not null,
  load_kg numeric(8,2) not null default 0,
  sets integer not null default 1,
  reps text not null default '8-10',
  volume_kg numeric(10,2) not null default 0,
  performed_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_exercise_logs_athlete_exercise_date unique (athlete_id, exercise_name, performed_date)
);

create index if not exists idx_exercise_logs_athlete_date
  on public.exercise_logs (athlete_id, performed_date desc);

create index if not exists idx_exercise_logs_athlete_exercise
  on public.exercise_logs (athlete_id, exercise_name);

create or replace function public.set_exercise_logs_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_exercise_logs_updated_at on public.exercise_logs;
create trigger trg_exercise_logs_updated_at
  before update on public.exercise_logs
  for each row
  execute function public.set_exercise_logs_updated_at();

alter table public.exercise_logs enable row level security;

drop policy if exists "Permitir leitura de historico de cargas" on public.exercise_logs;
create policy "Permitir leitura de historico de cargas"
  on public.exercise_logs
  for select
  to authenticated, anon
  using (true);

drop policy if exists "Permitir insercao de historico de cargas" on public.exercise_logs;
create policy "Permitir insercao de historico de cargas"
  on public.exercise_logs
  for insert
  to authenticated, anon
  with check (true);

drop policy if exists "Permitir atualizacao de historico de cargas" on public.exercise_logs;
create policy "Permitir atualizacao de historico de cargas"
  on public.exercise_logs
  for update
  to authenticated, anon
  using (true)
  with check (true);

drop policy if exists "Permitir exclusao de historico de cargas" on public.exercise_logs;
create policy "Permitir exclusao de historico de cargas"
  on public.exercise_logs
  for delete
  to authenticated, anon
  using (true);
