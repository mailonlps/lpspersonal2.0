-- ============================================================================
-- LPS PERSONAL • PASSO 2 DA PLANTA MESTRA: TABELA WORKOUTS (JSONB CONTENT)
-- Execute este script no SQL Editor do Supabase.
-- ============================================================================

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid references public.athletes(id) on delete cascade,
  name text not null default 'Microciclo A • Hipertrofia & Força',
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Atualiza a tabela workouts caso já exista com estrutura anterior:
alter table public.workouts
  add column if not exists athlete_id uuid references public.athletes(id) on delete cascade,
  add column if not exists name text not null default 'Microciclo A • Hipertrofia & Força',
  add column if not exists content jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now();

-- Torna colunas legadas opcionais (caso existam) para permitir UPSERT/INSERT limpo:
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workouts' and column_name = 'title'
  ) then
    alter table public.workouts alter column title drop not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workouts' and column_name = 'trainer_id'
  ) then
    alter table public.workouts alter column trainer_id drop not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workouts' and column_name = 'student_id'
  ) then
    alter table public.workouts alter column student_id drop not null;
  end if;
end $$;

create index if not exists idx_workouts_athlete_id on public.workouts(athlete_id);

alter table public.workouts enable row level security;

drop policy if exists "Permitir leitura de treinos" on public.workouts;
create policy "Permitir leitura de treinos"
  on public.workouts
  for select
  to authenticated, anon
  using (true);

drop policy if exists "Permitir insercao de treinos" on public.workouts;
create policy "Permitir insercao de treinos"
  on public.workouts
  for insert
  to authenticated, anon
  with check (true);

drop policy if exists "Permitir atualizacao de treinos" on public.workouts;
create policy "Permitir atualizacao de treinos"
  on public.workouts
  for update
  to authenticated, anon
  using (true)
  with check (true);
