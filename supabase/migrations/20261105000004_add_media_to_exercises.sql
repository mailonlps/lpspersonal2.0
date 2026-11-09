-- ============================================================================
-- LPS PERSONAL • FASE 5.2: MÍDIA DE EXECUÇÃO (YOUTUBE + IMAGEM OFFLINE-FIRST)
-- Adiciona as colunas opcionais `video_id` e `image_url` na tabela `public.exercises`
-- ============================================================================

alter table public.exercises
  add column if not exists video_id text default null,
  add column if not exists image_url text default null;

create index if not exists idx_exercises_video_id
  on public.exercises(video_id)
  where video_id is not null;

comment on column public.exercises.video_id is
  'ID do vídeo do YouTube (ex: sw_c1A-JQ94) selecionado via YouTube Data API v3 para demonstração técnica.';

comment on column public.exercises.image_url is
  'URL ou Data URI de imagem estática para execução Offline-First (Dexie.js) em ginásios sem rede.';
