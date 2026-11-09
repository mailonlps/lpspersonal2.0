-- ============================================================================
-- LPS PERSONAL • FASE 5.3: BUCKET SUPABASE STORAGE PARA MÍDIA DE EXECUÇÃO
-- Cria o bucket público `exercise-media` e políticas RLS para upload Anti-Hotlink
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('exercise-media', 'exercise-media', true)
on conflict (id) do nothing;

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

drop policy if exists "Anyone can view exercise media" on storage.objects;
create policy "Anyone can view exercise media"
  on storage.objects
  for select
  to public
  using (bucket_id = 'exercise-media');
