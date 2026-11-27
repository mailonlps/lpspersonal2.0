-- ============================================================================
-- LPS PERSONAL • MODULO CONFIGURACOES & PERFIL DO TREINADOR (TRAINER_PROFILES)
-- Multi-tenant nativo com RLS estrito por auth.uid() = user_id
-- ============================================================================

create or replace function public.set_trainer_profiles_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.trainer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  brand_name text not null default 'LPS Personal',
  avatar_url text,
  cref text,
  bio text,
  whatsapp text,
  instagram text,
  default_rest_seconds integer not null default 60,
  load_step_kg numeric(5,2) not null default 2.0,
  default_session_minutes integer not null default 60,
  default_hourly_rate numeric(10,2),
  inactive_alert_days integer not null default 5,
  whatsapp_confirm_template text not null default 'Fala {nome}, confirmado nosso treino hoje às {hora}?',
  whatsapp_reengage_template text not null default 'Fala {nome}, tudo certo? Vi que faz uns dias sem treino por aqui, bora retomar?',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_trainer_profiles_updated_at on public.trainer_profiles;
create trigger trg_trainer_profiles_updated_at
  before update on public.trainer_profiles
  for each row
  execute function public.set_trainer_profiles_updated_at();

alter table public.trainer_profiles enable row level security;

drop policy if exists "Treinador visualiza apenas o proprio perfil" on public.trainer_profiles;
create policy "Treinador visualiza apenas o proprio perfil"
  on public.trainer_profiles
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Treinador insere apenas o proprio perfil" on public.trainer_profiles;
create policy "Treinador insere apenas o proprio perfil"
  on public.trainer_profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Treinador atualiza apenas o proprio perfil" on public.trainer_profiles;
create policy "Treinador atualiza apenas o proprio perfil"
  on public.trainer_profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
