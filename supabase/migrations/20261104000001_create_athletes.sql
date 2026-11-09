-- ============================================================================
-- LPS PERSONAL • FASE 3: GESTÃO DE ALUNOS (TABELA ATHLETES + RLS)
-- ============================================================================

create table if not exists public.athletes (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  status text not null default 'ativo' check (status in ('ativo', 'inativo')),
  created_at timestamptz not null default now()
);

-- Índices para performance de filtragem por treinador e status (soft delete)
create index if not exists idx_athletes_trainer_id on public.athletes(trainer_id);
create index if not exists idx_athletes_status on public.athletes(trainer_id, status);

-- Ativar Row Level Security (RLS)
alter table public.athletes enable row level security;

-- Política SELECT: O treinador apenas vê os seus próprios atletas
drop policy if exists "Treinadores podem visualizar apenas os próprios atletas" on public.athletes;
create policy "Treinadores podem visualizar apenas os próprios atletas"
  on public.athletes
  for select
  to authenticated
  using (auth.uid() = trainer_id);

-- Política INSERT: O treinador apenas pode inserir atletas vinculados ao seu próprio auth.uid()
drop policy if exists "Treinadores podem cadastrar atletas na própria conta" on public.athletes;
create policy "Treinadores podem cadastrar atletas na própria conta"
  on public.athletes
  for insert
  to authenticated
  with check (auth.uid() = trainer_id);

-- Política UPDATE: O treinador apenas pode editar/inativar os seus próprios atletas
drop policy if exists "Treinadores podem atualizar apenas os próprios atletas" on public.athletes;
create policy "Treinadores podem atualizar apenas os próprios atletas"
  on public.athletes
  for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id);

-- Política DELETE: O treinador apenas pode remover os seus próprios atletas
drop policy if exists "Treinadores podem remover apenas os próprios atletas" on public.athletes;
create policy "Treinadores podem remover apenas os próprios atletas"
  on public.athletes
  for delete
  to authenticated
  using (auth.uid() = trainer_id);
