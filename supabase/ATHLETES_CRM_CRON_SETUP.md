# Supabase CRM & Limpeza Automatizada (pg_cron — 160 Dias)

Este guia contém o script SQL necessário para habilitar os campos de CRM na tabela `public.athletes` e configurar a rotina automatizada de exclusão definitiva via `pg_cron` para alunos com `status = 'inativo'` e `inativado_em` superior a 160 dias.

## 1. Pré-requisito no Painel do Supabase
No painel do Supabase, acesse **Database > Extensions** e certifique-se de que a extensão `pg_cron` está habilitada (ou execute o bloco completo abaixo no **SQL Editor**).

## 2. Script SQL Completo

```sql
-- 1. Expansão das colunas CRM na tabela public.athletes
alter table public.athletes
  add column if not exists telefone text,
  add column if not exists objetivo text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists observacoes_medicas text,
  add column if not exists inativado_em timestamptz;

-- Índice parcial para acelerar a varredura de alunos inativos
create index if not exists idx_athletes_inativado_em
  on public.athletes (inativado_em)
  where status = 'inativo' and inativado_em is not null;

-- 2. Habilitar extensão pg_cron
create extension if not exists pg_cron with schema extensions;

-- 3. Função de exclusão definitiva para inativos há mais de 160 dias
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

-- 4. Agendamento diário às 03:00 UTC (idempotente)
select cron.unschedule('lps-purge-inactive-athletes-160d')
where exists (
  select 1 from cron.job where jobname = 'lps-purge-inactive-athletes-160d'
);

select cron.schedule(
  'lps-purge-inactive-athletes-160d',
  '0 3 * * *',
  $$ select public.purge_expired_inactive_athletes(); $$
);
```

## 3. Verificação da Rotina Agendada

Para confirmar que o job está ativo e consultar o histórico de execuções:

```sql
select jobid, jobname, schedule, command, active
from cron.job
where jobname = 'lps-purge-inactive-athletes-160d';

select *
from cron.job_run_details
order by start_time desc
limit 10;
```
