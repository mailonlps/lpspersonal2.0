import { cacheWorkoutLocally } from "@/lib/dexie";
import { buildOfflineBiomechanicsSvgDataUrl } from "@/lib/media-catalog";
import { createClient } from "@/lib/supabase/client";
import type { ExercisePrescription, WorkoutRecord } from "@/types/lps";

export interface BaseExerciseTemplate {
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string;
  loadKg: number;
  restSeconds: number;
  cadence: string;
  rpeTarget: number;
  videoId?: string | null;
  imageUrl?: string | null;
}

export const BASE_EXERCISE_TEMPLATES: BaseExerciseTemplate[] = [
  {
    name: "Agachamento Livre Barra Olímpica",
    muscleGroup: "Quadríceps / Glúteo",
    sets: 4,
    reps: "6-8",
    loadKg: 80,
    restSeconds: 120,
    cadence: "30X1",
    rpeTarget: 8.5,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Agachamento Livre Barra Olímpica",
      "Quadríceps / Glúteo",
      "30X1"
    ),
  },
  {
    name: "Levantamento Terra Romeno (RDL)",
    muscleGroup: "Isquiotibiais / Posterior",
    sets: 4,
    reps: "8-10",
    loadKg: 70,
    restSeconds: 120,
    cadence: "3110",
    rpeTarget: 8.0,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Levantamento Terra Romeno (RDL)",
      "Isquiotibiais / Posterior",
      "3110"
    ),
  },
  {
    name: "Supino Inclinado com Halteres",
    muscleGroup: "Peitoral Superior",
    sets: 4,
    reps: "8-10",
    loadKg: 30,
    restSeconds: 90,
    cadence: "2010",
    rpeTarget: 8.5,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Supino Inclinado com Halteres",
      "Peitoral Superior",
      "2010"
    ),
  },
  {
    name: "Remada Curvada Pronada",
    muscleGroup: "Dorsais / Espessura",
    sets: 4,
    reps: "8-12",
    loadKg: 60,
    restSeconds: 90,
    cadence: "2110",
    rpeTarget: 8.0,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Remada Curvada Pronada",
      "Dorsais / Espessura",
      "2110"
    ),
  },
  {
    name: "Elevação Pélvica Barra (Hip Thrust)",
    muscleGroup: "Glúteo Máximo",
    sets: 4,
    reps: "10-12",
    loadKg: 90,
    restSeconds: 90,
    cadence: "2210",
    rpeTarget: 9.0,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Elevação Pélvica Barra (Hip Thrust)",
      "Glúteo Máximo",
      "2210"
    ),
  },
  {
    name: "Desenvolvimento Militar Halteres",
    muscleGroup: "Deltoides",
    sets: 3,
    reps: "8-10",
    loadKg: 22,
    restSeconds: 75,
    cadence: "2010",
    rpeTarget: 8.5,
    videoId: null,
    imageUrl: buildOfflineBiomechanicsSvgDataUrl(
      "Desenvolvimento Militar Halteres",
      "Deltoides",
      "2010"
    ),
  },
];

interface StoredWorkoutMeta {
  workout: WorkoutRecord;
  exercises: ExercisePrescription[];
}

type WorkoutsMetadataMap = Record<string, StoredWorkoutMeta>;

function isMissingTableOrColumnError(
  error: { code?: string; message?: string; details?: string } | null
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("could not find the") ||
    msg.includes("schema cache") ||
    msg.includes("relation") ||
    msg.includes("does not exist")
  );
}

function mapExerciseRow(
  row: Record<string, unknown>,
  index: number
): ExercisePrescription {
  const rawSuperset = row.superset_id ?? row.supersetId;
  const rawVideoId = row.video_id ?? row.videoId;
  const rawImageUrl = row.image_url ?? row.imageUrl;

  return {
    id: String(row.id ?? `ex-${index + 1}`),
    workoutId: row.workout_id ? String(row.workout_id) : undefined,
    athleteId: row.athlete_id ? String(row.athlete_id) : undefined,
    order: Number(row.order_index ?? row.order ?? index),
    name: String(row.name ?? "Exercício Base"),
    muscleGroup: String(row.muscle_group ?? "Cadeia Principal"),
    sets: Number(row.sets ?? 4),
    reps: String(row.reps ?? "8-10"),
    loadKg: Number(row.load_kg ?? row.load ?? 40),
    restSeconds: Number(row.rest_seconds ?? 90),
    cadence: String(row.cadence ?? "3010"),
    rpeTarget: Number(row.rpe_target ?? 8),
    completedInGym: Boolean(row.completed_in_gym ?? row.completed ?? false),
    supersetId:
      typeof rawSuperset === "string" && rawSuperset.trim().length > 0
        ? rawSuperset.trim()
        : null,
    videoId:
      typeof rawVideoId === "string" && rawVideoId.trim().length > 0
        ? rawVideoId.trim()
        : null,
    imageUrl:
      typeof rawImageUrl === "string" && rawImageUrl.trim().length > 0
        ? rawImageUrl.trim()
        : null,
  };
}

const LOCAL_WORKOUTS_KEY = "lps_fallback_workouts";

function readLocalFallbackWorkouts(): WorkoutsMetadataMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_WORKOUTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as WorkoutsMetadataMap)
      : {};
  } catch {
    return {};
  }
}

function writeLocalFallbackWorkouts(map: WorkoutsMetadataMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_WORKOUTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota warnings (Dexie.js holds full offline data)
  }
}

async function syncMetadataBundle(
  athleteId: string,
  bundle: StoredWorkoutMeta
): Promise<void> {
  await cacheWorkoutLocally(bundle.workout, bundle.exercises);

  try {
    const currentMap = readLocalFallbackWorkouts();
    // Strip large inline data URIs from localStorage mirror (Dexie.js holds the full Blobs)
    const compactExercises = bundle.exercises.map((ex) => ({
      ...ex,
      imageUrl:
        ex.imageUrl && ex.imageUrl.length > 512 ? null : ex.imageUrl ?? null,
    }));
    currentMap[athleteId] = {
      workout: bundle.workout,
      exercises: compactExercises,
    };
    writeLocalFallbackWorkouts(currentMap);
  } catch (err) {
    console.error("[LPS Workouts] Exceção em syncMetadataBundle:", err);
  }
}

export async function fetchOrCreateAthleteWorkout(athleteId: string): Promise<{
  workout: WorkoutRecord | null;
  exercises: ExercisePrescription[];
  totalWorkoutsCount: number;
}> {
  const supabase = createClient();
  if (!supabase || !athleteId) {
    return { workout: null, exercises: [], totalWorkoutsCount: 0 };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { workout: null, exercises: [], totalWorkoutsCount: 0 };
  }

  const metaMap: WorkoutsMetadataMap = readLocalFallbackWorkouts();

  // 1. Try querying public.workouts in PostgreSQL
  const { data: workoutRows, error: workoutErr } = await supabase
    .from("workouts")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (!workoutErr) {
    let activeWorkout: WorkoutRecord | null = null;

    if (workoutRows && workoutRows.length > 0) {
      const first = workoutRows[0];
      activeWorkout = {
        id: String(first.id),
        athlete_id: String(first.athlete_id),
        trainer_id: String(first.trainer_id ?? user.id),
        title: String(
          first.title ?? first.name ?? "Microciclo A • Hipertrofia & Força"
        ),
        status: first.status === "arquivado" ? "arquivado" : "ativo",
        created_at: String(first.created_at ?? new Date().toISOString()),
      };
    } else {
      const { data: createdWorkout, error: createErr } = await supabase
        .from("workouts")
        .insert({
          athlete_id: athleteId,
          trainer_id: user.id,
          title: "Microciclo A • Hipertrofia & Força",
          status: "ativo",
        })
        .select("*")
        .single();

      if (!createErr && createdWorkout) {
        activeWorkout = {
          id: String(createdWorkout.id),
          athlete_id: String(createdWorkout.athlete_id),
          trainer_id: String(createdWorkout.trainer_id ?? user.id),
          title: String(
            createdWorkout.title ?? "Microciclo A • Hipertrofia & Força"
          ),
          status: "ativo",
          created_at: String(
            createdWorkout.created_at ?? new Date().toISOString()
          ),
        };
      }
    }

    if (activeWorkout) {
      const { data: exerciseRows, error: exErr } = await supabase
        .from("exercises")
        .select("*")
        .eq("workout_id", activeWorkout.id);

      const metaExercisesMap = new Map<string, ExercisePrescription>();
      for (const metaEx of metaMap[athleteId]?.exercises ?? []) {
        metaExercisesMap.set(metaEx.id, metaEx);
      }

      let mappedExercises: ExercisePrescription[] = [];

      if (!exErr && Array.isArray(exerciseRows) && exerciseRows.length > 0) {
        mappedExercises = exerciseRows
          .map((row, idx) => {
            const mapped = mapExerciseRow(row as Record<string, unknown>, idx);
            const metaFallback = metaExercisesMap.get(mapped.id);
            return {
              ...mapped,
              supersetId: mapped.supersetId ?? metaFallback?.supersetId ?? null,
              videoId: mapped.videoId ?? metaFallback?.videoId ?? null,
              imageUrl: mapped.imageUrl ?? metaFallback?.imageUrl ?? null,
            };
          })
          .sort((a, b) => a.order - b.order);
      } else if (metaMap[athleteId]?.exercises?.length) {
        mappedExercises = [...metaMap[athleteId].exercises].sort(
          (a, b) => a.order - b.order
        );
      }

      const { count } = await supabase
        .from("workouts")
        .select("*", { count: "exact", head: true });

      await cacheWorkoutLocally(activeWorkout, mappedExercises);

      return {
        workout: activeWorkout,
        exercises: mappedExercises,
        totalWorkoutsCount: count ?? 1,
      };
    }
  }

  // 2. Fallback to user_metadata.lps_workouts if SQL migration hasn't been executed yet
  if (metaMap[athleteId]) {
    const stored = metaMap[athleteId];
    const sorted = [...(stored.exercises ?? [])].sort(
      (a, b) => a.order - b.order
    );
    await cacheWorkoutLocally(stored.workout, sorted);
    return {
      workout: stored.workout,
      exercises: sorted,
      totalWorkoutsCount: Object.keys(metaMap).length,
    };
  }

  const newFallbackWorkout: WorkoutRecord = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `wrk-${Date.now()}`,
    athlete_id: athleteId,
    trainer_id: user.id,
    title: "Microciclo A • Hipertrofia & Força",
    status: "ativo",
    created_at: new Date().toISOString(),
  };

  const initialBundle: StoredWorkoutMeta = {
    workout: newFallbackWorkout,
    exercises: [],
  };

  await syncMetadataBundle(athleteId, initialBundle);

  return {
    workout: newFallbackWorkout,
    exercises: [],
    totalWorkoutsCount: Object.keys(metaMap).length + 1,
  };
}

export async function addExerciseToSupabaseWorkout(params: {
  workout: WorkoutRecord;
  currentExercises: ExercisePrescription[];
  template: BaseExerciseTemplate;
}): Promise<{
  exercise: ExercisePrescription;
  updatedList: ExercisePrescription[];
}> {
  const { workout, currentExercises, template } = params;
  const supabase = createClient();
  const nextOrder = currentExercises.length;

  const defaultImageUrl =
    template.imageUrl ??
    buildOfflineBiomechanicsSvgDataUrl(
      template.name,
      template.muscleGroup,
      template.cadence
    );

  const optimisticExercise: ExercisePrescription = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    workoutId: workout.id,
    athleteId: workout.athlete_id,
    order: nextOrder,
    name: template.name,
    muscleGroup: template.muscleGroup,
    sets: template.sets,
    reps: template.reps,
    loadKg: template.loadKg,
    restSeconds: template.restSeconds,
    cadence: template.cadence,
    rpeTarget: template.rpeTarget,
    completedInGym: false,
    supersetId: null,
    videoId: template.videoId ?? null,
    imageUrl: defaultImageUrl,
  };

  if (!supabase) {
    const updatedList = [...currentExercises, optimisticExercise];
    return { exercise: optimisticExercise, updatedList };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data: insertedRow, error } = await supabase
      .from("exercises")
      .insert({
        workout_id: workout.id,
        athlete_id: workout.athlete_id,
        trainer_id: user.id,
        name: template.name,
        muscle_group: template.muscleGroup,
        order_index: nextOrder,
        sets: template.sets,
        reps: template.reps,
        load_kg: template.loadKg,
        rest_seconds: template.restSeconds,
        cadence: template.cadence,
        rpe_target: template.rpeTarget,
        completed_in_gym: false,
        video_id: template.videoId ?? null,
        image_url: defaultImageUrl,
      })
      .select("*")
      .single();

    if (!error && insertedRow) {
      const savedExercise = mapExerciseRow(
        insertedRow as Record<string, unknown>,
        nextOrder
      );
      const mergedSaved: ExercisePrescription = {
        ...savedExercise,
        videoId: savedExercise.videoId ?? optimisticExercise.videoId,
        imageUrl: savedExercise.imageUrl ?? optimisticExercise.imageUrl,
      };
      const updatedList = [...currentExercises, mergedSaved];
      await syncMetadataBundle(workout.athlete_id, {
        workout,
        exercises: updatedList,
      });
      return { exercise: mergedSaved, updatedList };
    }

    if (error && isMissingTableOrColumnError(error)) {
      // Retry without optional media columns if migration hasn't been executed on remote DB yet
      const { data: fallbackRow, error: fallbackErr } = await supabase
        .from("exercises")
        .insert({
          workout_id: workout.id,
          athlete_id: workout.athlete_id,
          trainer_id: user.id,
          name: template.name,
          muscle_group: template.muscleGroup,
          order_index: nextOrder,
          sets: template.sets,
          reps: template.reps,
          load_kg: template.loadKg,
          rest_seconds: template.restSeconds,
          cadence: template.cadence,
          rpe_target: template.rpeTarget,
          completed_in_gym: false,
        })
        .select("*")
        .single();

      if (!fallbackErr && fallbackRow) {
        const savedCore = mapExerciseRow(
          fallbackRow as Record<string, unknown>,
          nextOrder
        );
        const enriched: ExercisePrescription = {
          ...savedCore,
          videoId: optimisticExercise.videoId,
          imageUrl: optimisticExercise.imageUrl,
        };
        const updatedList = [...currentExercises, enriched];
        await syncMetadataBundle(workout.athlete_id, {
          workout,
          exercises: updatedList,
        });
        return { exercise: enriched, updatedList };
      }
    }
  }

  const updatedList = [...currentExercises, optimisticExercise];
  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: updatedList,
  });
  return { exercise: optimisticExercise, updatedList };
}

export async function persistExercisesOrderInSupabase(params: {
  workout: WorkoutRecord;
  orderedExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, orderedExercises } = params;
  const supabase = createClient();

  const normalized = orderedExercises.map((item, idx) => ({
    ...item,
    order: idx,
  }));

  if (!supabase) return;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return;

  await Promise.all(
    normalized.map((exercise, index) =>
      supabase
        .from("exercises")
        .update({
          order_index: index,
          superset_id: exercise.supersetId ?? null,
        })
        .eq("id", exercise.id)
    )
  );

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: normalized,
  });
}

export async function updateExerciseVariablesInSupabase(params: {
  workout: WorkoutRecord;
  exercise: ExercisePrescription;
  allExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, exercise, allExercises } = params;
  const supabase = createClient();
  if (!supabase) return;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { error } = await supabase
    .from("exercises")
    .update({
      name: exercise.name,
      muscle_group: exercise.muscleGroup,
      sets: exercise.sets,
      reps: exercise.reps,
      load_kg: exercise.loadKg,
      rest_seconds: exercise.restSeconds,
      cadence: exercise.cadence,
      rpe_target: exercise.rpeTarget,
      completed_in_gym: Boolean(exercise.completedInGym),
      superset_id: exercise.supersetId ?? null,
      video_id: exercise.videoId ?? null,
      image_url: exercise.imageUrl ?? null,
    })
    .eq("id", exercise.id);

  if (error && isMissingTableOrColumnError(error)) {
    // Fallback to updating core columns if video_id/image_url migration is pending
    await supabase
      .from("exercises")
      .update({
        name: exercise.name,
        muscle_group: exercise.muscleGroup,
        sets: exercise.sets,
        reps: exercise.reps,
        load_kg: exercise.loadKg,
        rest_seconds: exercise.restSeconds,
        cadence: exercise.cadence,
        rpe_target: exercise.rpeTarget,
        completed_in_gym: Boolean(exercise.completedInGym),
      })
      .eq("id", exercise.id);
  } else if (error) {
    console.error(
      "[LPS Workouts] Erro ao atualizar variáveis em public.exercises:",
      error
    );
  }

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: allExercises,
  });
}

export async function removeExerciseFromSupabaseWorkout(params: {
  workout: WorkoutRecord;
  exerciseId: string;
  remainingExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, exerciseId, remainingExercises } = params;
  const supabase = createClient();
  if (!supabase) return;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("exercises").delete().eq("id", exerciseId);

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: remainingExercises,
  });
}
