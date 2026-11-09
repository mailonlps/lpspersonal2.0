-- ============================================================================
-- LPS PERSONAL • FASE 5: AGRUPAMENTOS BIOMECÂNICOS (BI-SETS / TRI-SETS)
-- ============================================================================

alter table public.exercises
  add column if not exists superset_id text default null;

create index if not exists idx_exercises_superset_id
  on public.exercises(workout_id, superset_id);
