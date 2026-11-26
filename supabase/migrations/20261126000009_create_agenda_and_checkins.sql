-- ============================================================================
-- LPS PERSONAL • MODULO DE AGENDA & FREQUENCIA (APPOINTMENTS + TRAINING_CHECKINS)
-- ============================================================================

create or replace function public.set_agenda_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Tabela de Agendamentos e Bloqueios de Horário (public.appointments)
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid references public.athletes(id) on delete cascade,
  title text,
  is_block boolean not null default false,
  appointment_date date not null default current_date,
  start_time text not null,
  end_time text not null,
  modality text not null default 'presencial' check (modality in ('presencial', 'online')),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'missed', 'rescheduled')),
  recurrence_group_id uuid,
  recurrence_days integer[],
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_appointments_date
  on public.appointments (appointment_date, start_time);

create index if not exists idx_appointments_athlete_id
  on public.appointments (athlete_id, appointment_date desc);

create index if not exists idx_appointments_recurrence_group
  on public.appointments (recurrence_group_id)
  where recurrence_group_id is not null;

drop trigger if exists trg_appointments_updated_at on public.appointments;
create trigger trg_appointments_updated_at
  before update on public.appointments
  for each row
  execute function public.set_agenda_updated_at();

alter table public.appointments enable row level security;

drop policy if exists "Permitir leitura de agendamentos" on public.appointments;
create policy "Permitir leitura de agendamentos"
  on public.appointments
  for select
  to authenticated, anon
  using (true);

drop policy if exists "Permitir insercao de agendamentos" on public.appointments;
create policy "Permitir insercao de agendamentos"
  on public.appointments
  for insert
  to authenticated, anon
  with check (true);

drop policy if exists "Permitir atualizacao de agendamentos" on public.appointments;
create policy "Permitir atualizacao de agendamentos"
  on public.appointments
  for update
  to authenticated, anon
  using (true)
  with check (true);

drop policy if exists "Permitir exclusao de agendamentos" on public.appointments;
create policy "Permitir exclusao de agendamentos"
  on public.appointments
  for delete
  to authenticated, anon
  using (true);

-- 2. Tabela de Check-ins de Frequência (public.training_checkins)
create table if not exists public.training_checkins (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  workout_id uuid,
  checkin_date date not null default current_date,
  session_type text not null default 'with_trainer' check (session_type in ('with_trainer', 'solo')),
  photo_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_training_checkins_date
  on public.training_checkins (checkin_date desc);

create index if not exists idx_training_checkins_athlete_date
  on public.training_checkins (athlete_id, checkin_date desc);

create index if not exists idx_training_checkins_appointment_id
  on public.training_checkins (appointment_id)
  where appointment_id is not null;

drop trigger if exists trg_training_checkins_updated_at on public.training_checkins;
create trigger trg_training_checkins_updated_at
  before update on public.training_checkins
  for each row
  execute function public.set_agenda_updated_at();

alter table public.training_checkins enable row level security;

drop policy if exists "Permitir leitura de checkins de treino" on public.training_checkins;
create policy "Permitir leitura de checkins de treino"
  on public.training_checkins
  for select
  to authenticated, anon
  using (true);

drop policy if exists "Permitir insercao de checkins de treino" on public.training_checkins;
create policy "Permitir insercao de checkins de treino"
  on public.training_checkins
  for insert
  to authenticated, anon
  with check (true);

drop policy if exists "Permitir atualizacao de checkins de treino" on public.training_checkins;
create policy "Permitir atualizacao de checkins de treino"
  on public.training_checkins
  for update
  to authenticated, anon
  using (true)
  with check (true);

drop policy if exists "Permitir exclusao de checkins de treino" on public.training_checkins;
create policy "Permitir exclusao de checkins de treino"
  on public.training_checkins
  for delete
  to authenticated, anon
  using (true);
