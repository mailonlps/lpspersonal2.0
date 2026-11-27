import {
  cacheWorkoutLocally,
  enqueueOfflineWorkoutPrescriptionMutation,
  flushOfflineQueueToSupabase,
  getOfflineFactoryFloorSnapshot,
  lpsOfflineDb,
} from "@/lib/dexie";
import { buildOfflineBiomechanicsSvgDataUrl } from "@/lib/media-catalog";
import { createClient } from "@/lib/supabase/client";
import {
  getActiveSupabaseSessionUserId,
  getCachedTrainerUserId,
} from "@/lib/supabase/offline-auth";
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
  const rawBlockType = row.block_type ?? row.blockType;
  const rawWorkTime = row.work_time ?? row.workTime;
  const rawRestTime = row.rest_time ?? row.restTime;
  const rawCycleRestTime = row.cycle_rest_time ?? row.cycleRestTime;
  const rawRounds = row.rounds;

  const isInterval =
    rawBlockType === "interval" ||
    (typeof rawSuperset === "string" && rawSuperset.startsWith("interval-"));

  return {
    id: String(row.id ?? `ex-${index + 1}`),
    workoutId: row.workout_id ? String(row.workout_id) : undefined,
    athleteId: row.athlete_id ? String(row.athlete_id) : undefined,
    order: Number(row.order_index ?? row.order ?? index),
    name: String(row.name ?? "Exercício Base"),
    muscleGroup: String(
      row.muscle_group ?? row.muscleGroup ?? "Cadeia Principal"
    ),
    sets: Number(row.sets ?? 4),
    reps: String(row.reps ?? "8-10"),
    loadKg: Number(row.load_kg ?? row.loadKg ?? row.load ?? 40),
    restSeconds: Number(row.rest_seconds ?? row.restSeconds ?? 90),
    cadence: String(row.cadence ?? "3010"),
    rpeTarget: Number(row.rpe_target ?? row.rpeTarget ?? 8),
    completedInGym: Boolean(
      row.completed_in_gym ?? row.completedInGym ?? row.completed ?? false
    ),
    supersetId:
      typeof rawSuperset === "string" && rawSuperset.trim().length > 0
        ? rawSuperset.trim()
        : null,
    blockType: isInterval ? "interval" : "strength",
    workTime:
      rawWorkTime !== undefined && rawWorkTime !== null
        ? Number(rawWorkTime)
        : isInterval
          ? 45
          : undefined,
    restTime:
      rawRestTime !== undefined && rawRestTime !== null
        ? Number(rawRestTime)
        : isInterval
          ? 10
          : undefined,
    cycleRestTime:
      rawCycleRestTime !== undefined && rawCycleRestTime !== null
        ? Number(rawCycleRestTime)
        : isInterval
          ? 30
          : undefined,
    rounds:
      rawRounds !== undefined && rawRounds !== null
        ? Number(rawRounds)
        : isInterval
          ? 3
          : undefined,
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
  if (!athleteId) {
    return { workout: null, exercises: [], totalWorkoutsCount: 0 };
  }

  const trainerId = getCachedTrainerUserId();
  const metaMap: WorkoutsMetadataMap = readLocalFallbackWorkouts();

  // 1. Leitura local imediata (Dexie IndexedDB + localStorage) — zero dependência de rede
  const localSnap = await getOfflineFactoryFloorSnapshot(athleteId);
  const localStored = metaMap[athleteId];
  const localWorkout: WorkoutRecord | null =
    localSnap.workout ?? localStored?.workout ?? null;
  const localExercises: ExercisePrescription[] =
    localSnap.exercises.length > 0
      ? localSnap.exercises
      : [...(localStored?.exercises ?? [])].sort((a, b) => a.order - b.order);

  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;
  const supabase = createClient();

  if (!isOnline || !supabase) {
    if (localWorkout) {
      return {
        workout: localWorkout,
        exercises: localExercises,
        totalWorkoutsCount: Math.max(1, Object.keys(metaMap).length),
      };
    }

    const offlineNewWorkout: WorkoutRecord = {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `wrk-${Date.now()}`,
      athlete_id: athleteId,
      trainer_id: trainerId,
      title: "Microciclo A • Hipertrofia & Força",
      status: "ativo",
      created_at: new Date().toISOString(),
    };

    await syncMetadataBundle(athleteId, {
      workout: offlineNewWorkout,
      exercises: [],
    });

    return {
      workout: offlineNewWorkout,
      exercises: [],
      totalWorkoutsCount: Object.keys(metaMap).length + 1,
    };
  }

  // Se houver prescrição offline pendente na syncQueue para este aluno, preserva o estado local (Last-Write-Wins)
  const pendingWorkoutMutation = await lpsOfflineDb.syncQueue
    .get(`sync-workout-${athleteId}`)
    .catch(() => undefined);

  if (pendingWorkoutMutation && localWorkout) {
    void flushOfflineQueueToSupabase().catch(() => {});
    return {
      workout: localWorkout,
      exercises: localExercises,
      totalWorkoutsCount: Math.max(1, Object.keys(metaMap).length),
    };
  }

  try {
    // 2. Consulta remota em public.workouts somente com sessão autenticada válida (RLS estrito)
    const authUserId = await getActiveSupabaseSessionUserId(supabase);
    if (!authUserId) {
      if (localWorkout) {
        return {
          workout: localWorkout,
          exercises: localExercises,
          totalWorkoutsCount: Math.max(1, Object.keys(metaMap).length),
        };
      }
    } else {
      const { data: workoutRows, error: workoutErr } = await supabase
        .from("workouts")
        .select("*")
        .eq("athlete_id", athleteId)
        .eq("trainer_id", authUserId)
        .order("created_at", { ascending: false })
        .limit(1);

      if (!workoutErr && workoutRows && workoutRows.length > 0) {
        const first = workoutRows[0] as Record<string, unknown>;
        const activeWorkout: WorkoutRecord = {
          id: String(first.id),
          athlete_id: String(first.athlete_id ?? athleteId),
          trainer_id: String(first.trainer_id ?? authUserId ?? trainerId),
          title: String(
            first.name ?? first.title ?? "Microciclo A • Hipertrofia & Força"
          ),
          status: first.status === "arquivado" ? "arquivado" : "ativo",
          created_at: String(first.created_at ?? new Date().toISOString()),
        };

        const rawContent = first.content as
          | { exercises?: unknown[]; workoutTitle?: string }
          | null
          | undefined;

        let mappedExercises: ExercisePrescription[] = [];

        if (rawContent && Array.isArray(rawContent.exercises)) {
          mappedExercises = rawContent.exercises
            .map((row, idx) =>
              mapExerciseRow(row as Record<string, unknown>, idx)
            )
            .sort((a, b) => a.order - b.order);
        } else if (localExercises.length > 0) {
          mappedExercises = localExercises;
        }

        await syncMetadataBundle(athleteId, {
          workout: activeWorkout,
          exercises: mappedExercises,
        });

        return {
          workout: activeWorkout,
          exercises: mappedExercises,
          totalWorkoutsCount: Math.max(1, Object.keys(metaMap).length),
        };
      }
    }
  } catch (err) {
    console.warn("[LPS Workouts] Falha no pull remoto, usando cache local:", err);
  }

  if (localWorkout) {
    return {
      workout: localWorkout,
      exercises: localExercises,
      totalWorkoutsCount: Math.max(1, Object.keys(metaMap).length),
    };
  }

  const newFallbackWorkout: WorkoutRecord = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `wrk-${Date.now()}`,
    athlete_id: athleteId,
    trainer_id: trainerId,
    title: "Microciclo A • Hipertrofia & Força",
    status: "ativo",
    created_at: new Date().toISOString(),
  };

  await syncMetadataBundle(athleteId, {
    workout: newFallbackWorkout,
    exercises: [],
  });

  return {
    workout: newFallbackWorkout,
    exercises: [],
    totalWorkoutsCount: Object.keys(metaMap).length + 1,
  };
}

async function queueWorkoutSyncInBackground(
  workout: WorkoutRecord,
  exercises: ExercisePrescription[]
): Promise<void> {
  await enqueueOfflineWorkoutPrescriptionMutation({
    workout,
    payload: {
      workoutId: workout.id,
      selectedAthleteId: workout.athlete_id,
      name: workout.title || "Microciclo A • Hipertrofia & Força",
      content: {
        workoutTitle: workout.title || "Microciclo A • Hipertrofia & Força",
        athleteId: workout.athlete_id,
        athleteName: "",
        blocks: [],
        exercises,
        updatedAt: new Date().toISOString(),
      },
    },
  });

  if (typeof navigator !== "undefined" && navigator.onLine) {
    void flushOfflineQueueToSupabase().catch((err) => {
      console.error("[LPS Workouts] Erro no push em background:", err);
    });
  }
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

  const updatedList = [...currentExercises, optimisticExercise];
  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: updatedList,
  });

  void queueWorkoutSyncInBackground(workout, updatedList);
  return { exercise: optimisticExercise, updatedList };
}

export async function persistExercisesOrderInSupabase(params: {
  workout: WorkoutRecord;
  orderedExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, orderedExercises } = params;

  const normalized = orderedExercises.map((item, idx) => ({
    ...item,
    order: idx,
  }));

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: normalized,
  });

  void queueWorkoutSyncInBackground(workout, normalized);
}

export async function updateExerciseVariablesInSupabase(params: {
  workout: WorkoutRecord;
  exercise: ExercisePrescription;
  allExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, allExercises } = params;

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: allExercises,
  });

  void queueWorkoutSyncInBackground(workout, allExercises);
}

export async function removeExerciseFromSupabaseWorkout(params: {
  workout: WorkoutRecord;
  exerciseId: string;
  remainingExercises: ExercisePrescription[];
}): Promise<void> {
  const { workout, remainingExercises } = params;

  await syncMetadataBundle(workout.athlete_id, {
    workout,
    exercises: remainingExercises,
  });

  void queueWorkoutSyncInBackground(workout, remainingExercises);
}
