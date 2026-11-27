-- ============================================================================
-- LPS PERSONAL • ETAPA 3B: BLINDAGEM MULTI-TENANT E RLS ESTRITO (5 TABELAS)
-- Tabelas protegidas:
--   1. public.athletes
--   2. public.workouts
--   3. public.exercise_logs
--   4. public.appointments
--   5. public.training_checkins
-- Preserva 100% dos dados atuais via backfill seguro e mantem Storage funcional.
-- ============================================================================

-- 1. Garantir coluna trainer_id com FK para auth.users(id) e default auth.uid()
alter table public.athletes
  add column if not exists trainer_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.athletes
  alter column trainer_id set default auth.uid();

alter table public.workouts
  add column if not exists trainer_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.workouts
  alter column trainer_id set default auth.uid();

alter table public.exercise_logs
  add column if not exists trainer_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.exercise_logs
  alter column trainer_id set default auth.uid();

alter table public.appointments
  add column if not exists trainer_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.appointments
  alter column trainer_id set default auth.uid();

alter table public.training_checkins
  add column if not exists trainer_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.training_checkins
  alter column trainer_id set default auth.uid();

-- 2. Backfill seguro antes de ativar o bloqueio RLS (nenhum dado atual some)
do $$
declare
  -- IMPORTANTE: Caso exista mais de um usuario em auth.users, informe abaixo
  -- o e-mail exato da conta principal dona dos registros atuais.
  -- Exemplo: v_owner_email text := 'treinador@seudominio.com';
  v_owner_email text := null;
  v_primary_trainer_id uuid;
begin
  if v_owner_email is not null and btrim(v_owner_email) <> '' then
    select id
      into v_primary_trainer_id
      from auth.users
     where lower(email) = lower(btrim(v_owner_email))
     limit 1;
  else
    select id
      into v_primary_trainer_id
      from auth.users
     order by created_at asc
     limit 1;
  end if;

  if v_primary_trainer_id is null then
    raise notice '[LPS RLS Backfill] Nenhum usuario encontrado em auth.users. Backfill ignorado.';
  else
    update public.athletes
       set trainer_id = v_primary_trainer_id
     where trainer_id is null;

    update public.workouts w
       set trainer_id = coalesce(
         (select a.trainer_id from public.athletes a where a.id = w.athlete_id),
         v_primary_trainer_id
       )
     where w.trainer_id is null;

    update public.exercise_logs l
       set trainer_id = coalesce(
         (select a.trainer_id from public.athletes a where a.id = l.athlete_id),
         v_primary_trainer_id
       )
     where l.trainer_id is null;

    update public.appointments ap
       set trainer_id = coalesce(
         (select a.trainer_id from public.athletes a where a.id = ap.athlete_id),
         v_primary_trainer_id
       )
     where ap.trainer_id is null;

    update public.training_checkins tc
       set trainer_id = coalesce(
         (select a.trainer_id from public.athletes a where a.id = tc.athlete_id),
         v_primary_trainer_id
       )
     where tc.trainer_id is null;

    -- Aplica NOT NULL somente quando nao restar nenhum registro nulo
    if not exists (select 1 from public.athletes where trainer_id is null) then
      alter table public.athletes alter column trainer_id set not null;
    end if;
    if not exists (select 1 from public.workouts where trainer_id is null) then
      alter table public.workouts alter column trainer_id set not null;
    end if;
    if not exists (select 1 from public.exercise_logs where trainer_id is null) then
      alter table public.exercise_logs alter column trainer_id set not null;
    end if;
    if not exists (select 1 from public.appointments where trainer_id is null) then
      alter table public.appointments alter column trainer_id set not null;
    end if;
    if not exists (select 1 from public.training_checkins where trainer_id is null) then
      alter table public.training_checkins alter column trainer_id set not null;
    end if;
  end if;
end $$;

-- 3. Indices compostos com trainer_id para alta performance sob RLS
create index if not exists idx_athletes_trainer_status
  on public.athletes (trainer_id, status, created_at desc);

create index if not exists idx_workouts_trainer_athlete
  on public.workouts (trainer_id, athlete_id, created_at desc);

create index if not exists idx_exercise_logs_trainer_athlete_date
  on public.exercise_logs (trainer_id, athlete_id, performed_date desc);

create index if not exists idx_appointments_trainer_date
  on public.appointments (trainer_id, appointment_date, start_time);

create index if not exists idx_training_checkins_trainer_date
  on public.training_checkins (trainer_id, checkin_date desc);

-- 4. Remover TODAS as politicas antigas (permissivas / anon / legadas) das 5 tabelas
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in (
         'athletes',
         'workouts',
         'exercise_logs',
         'appointments',
         'training_checkins'
       )
  loop
    execute format(
      'drop policy if exists %I on %I.%I;',
      pol.policyname,
      pol.schemaname,
      pol.tablename
    );
  end loop;
end $$;

-- 5. Ativar RLS estrito exclusivamente TO AUTHENTICATED (auth.uid() = trainer_id)

-- 5.1 public.athletes
alter table public.athletes enable row level security;

create policy "athletes_select_own"
  on public.athletes
  for select
  to authenticated
  using (auth.uid() = trainer_id);

create policy "athletes_insert_own"
  on public.athletes
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

create policy "athletes_update_own"
  on public.athletes
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

create policy "athletes_delete_own"
  on public.athletes
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 5.2 public.workouts
alter table public.workouts enable row level security;

create policy "workouts_select_own"
  on public.workouts
  for select
  to authenticated
  using (auth.uid() = trainer_id);

create policy "workouts_insert_own"
  on public.workouts
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

create policy "workouts_update_own"
  on public.workouts
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

create policy "workouts_delete_own"
  on public.workouts
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 5.3 public.exercise_logs
alter table public.exercise_logs enable row level security;

create policy "exercise_logs_select_own"
  on public.exercise_logs
  for select
  to authenticated
  using (auth.uid() = trainer_id);

create policy "exercise_logs_insert_own"
  on public.exercise_logs
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

create policy "exercise_logs_update_own"
  on public.exercise_logs
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

create policy "exercise_logs_delete_own"
  on public.exercise_logs
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 5.4 public.appointments
alter table public.appointments enable row level security;

create policy "appointments_select_own"
  on public.appointments
  for select
  to authenticated
  using (auth.uid() = trainer_id);

create policy "appointments_insert_own"
  on public.appointments
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

create policy "appointments_update_own"
  on public.appointments
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

create policy "appointments_delete_own"
  on public.appointments
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 5.5 public.training_checkins
alter table public.training_checkins enable row level security;

create policy "training_checkins_select_own"
  on public.training_checkins
  for select
  to authenticated
  using (auth.uid() = trainer_id);

create policy "training_checkins_insert_own"
  on public.training_checkins
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

create policy "training_checkins_update_own"
  on public.training_checkins
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

create policy "training_checkins_delete_own"
  on public.training_checkins
  for delete
  to authenticated
  using (auth.uid() = trainer_id);

-- 6. Garantir que o bucket publico exercise-media continue funcional para midias, check-ins e avatars
insert into storage.buckets (id, name, public)
values ('exercise-media', 'exercise-media', true)
on conflict (id) do update set public = true;

drop policy if exists "Anyone can view exercise media" on storage.objects;
create policy "Anyone can view exercise media"
  on storage.objects
  for select
  to public
  using (bucket_id = 'exercise-media');

drop policy if exists "Trainers can upload exercise media" on storage.objects;
create policy "Trainers can upload exercise media"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'exercise-media');

drop policy if exists "Trainers can update own exercise media" on storage.objects;
create policy "Trainers can update own exercise media"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'exercise-media');
