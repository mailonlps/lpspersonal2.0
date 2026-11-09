-- ============================================================================
-- LPS PERSONAL • FASE 4: ENGENHARIA DE TREINO (TABELAS WORKOUTS E EXERCISES + RLS)
-- ============================================================================

-- 1. Tabela de Fichas de Treino (workouts)
create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  trainer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Microciclo A • Hipertrofia & Força',
  status text not null default 'ativo' check (status in ('ativo', 'arquivado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_workouts_athlete_id on public.workouts(athlete_id);
create index if not exists idx_workouts_trainer_id on public.workouts(trainer_id);

alter table public.workouts enable row level security;

drop policy if exists "Treinadores visualizam apenas fichas dos próprios atletas" on public.workouts;
create policy "Treinadores visualizam apenas fichas dos próprios atletas"
  on public.workouts
  for select
  to authenticated
  using (
    auth.uid() = trainer_id
    and exists (
      select 1 from public.athletes a
      where a.id = workouts.athlete_id
        and a.trainer_id = auth.uid()
    )
  );

drop policy if exists "Treinadores criam fichas apenas para os próprios atletas" on public.workouts;
create policy "Treinadores criam fichas apenas para os próprios atletas"
  on public.workouts
  for insert
  to authenticated
  with check (
    auth.uid() = trainer_id
    and exists (
      select 1 from public.athletes a
      where a.id = workouts.athlete_id
        and a.trainer_id = auth.uid()
    )
  );

drop policy if exists "Treinadores editam apenas fichas dos próprios atletas" on public.workouts;
create policy "Treinadores editam apenas fichas dos próprios atletas"
  on public.workouts
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

drop policy if exists "Treinadores removem apenas fichas dos próprios atletas" on public.workouts;
create policy "Treinadores removem apenas fichas dos próprios atletas"
  on public.workouts
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 2. Tabela de Exercícios da Ficha (exercises)
create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts(id) on delete cascade,
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  trainer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  muscle_group text not null default 'Cadeia Principal',
  order_index integer not null default 0,
  sets integer not null default 4,
  reps text not null default '8-10',
  load_kg numeric(6,2) not null default 40,
  rest_seconds integer not null default 90,
  cadence text not null default '3010',
  rpe_target numeric(3,1) not null default 8.0,
  completed_in_gym boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_exercises_workout_id on public.exercises(workout_id, order_index);
create index if not exists idx_exercises_athlete_id on public.exercises(athlete_id);
create index if not exists idx_exercises_trainer_id on public.exercises(trainer_id);

alter table public.exercises enable row level security;

drop policy if exists "Treinadores visualizam apenas exercícios dos próprios atletas" on public.exercises;
create policy "Treinadores visualizam apenas exercícios dos próprios atletas"
  on public.exercises
  for select
  to authenticated
  using (
    auth.uid() = trainer_id
    and exists (
      select 1 from public.athletes a
      where a.id = exercises.athlete_id
        and a.trainer_id = auth.uid()
    )
  );

drop policy if exists "Treinadores inserem exercícios apenas para os próprios atletas" on public.exercises;
create policy "Treinadores inserem exercícios apenas para os próprios atletas"
  on public.exercises
  for insert
  to authenticated
  with check (
    auth.uid() = trainer_id
    and exists (
      select 1 from public.athletes a
      where a.id = exercises.athlete_id
        and a.trainer_id = auth.uid()
    )
  );

drop policy if exists "Treinadores atualizam apenas exercícios dos próprios atletas" on public.exercises;
create policy "Treinadores atualizam apenas exercícios dos próprios atletas"
  on public.exercises
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

drop policy if exists "Treinadores removem apenas exercícios dos próprios atletas" on public.exercises;
create policy "Treinadores removem apenas exercícios dos próprios atletas"
  on public.exercises
  for delete
  to authenticated
  using (auth.uid() = trainer_id);
