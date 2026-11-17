-- ============================================================================
-- LPS PERSONAL • CRM ATLETAS & ALUNOS + LIMPEZA AUTOMATIZADA (pg_cron 160 DIAS)
-- ============================================================================

-- 1. Expansão das colunas CRM na tabela public.athletes
alter table public.athletes
  add column if not exists telefone text,
  add column if not exists objetivo text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists observacoes_medicas text,
  add column if not exists inativado_em timestamptz;

-- Índice parcial otimizado para a rotina de limpeza de alunos inativos
create index if not exists idx_athletes_inativado_em
  on public.athletes (inativado_em)
  where status = 'inativo' and inativado_em is not null;

-- 2. Habilitar a extensão pg_cron (disponível no Supabase Database Extensions)
create extension if not exists pg_cron with schema extensions;

-- 3. Função de exclusão definitiva para alunos inativos há mais de 160 dias
create or replace function public.purge_expired_inactive_athletes()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.athletes
  where status = 'inativo'
    and inativado_em is not null
    and inativado_em < (now() - interval '160 days');

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- 4. Reagendar o Cron Job diário (03:00 UTC) de forma idempotente
select cron.unschedule('lps-purge-inactive-athletes-160d')
where exists (
  select 1 from cron.job where jobname = 'lps-purge-inactive-athletes-160d'
);

select cron.schedule(
  'lps-purge-inactive-athletes-160d',
  '0 3 * * *',
  $$ select public.purge_expired_inactive_athletes(); $$
);
