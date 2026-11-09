import Dexie, { type EntityTable } from "dexie";
import { createClient } from "@/lib/supabase/client";
import type {
  AthleteRecord,
  ExercisePrescription,
  WorkoutRecord,
} from "@/types/lps";

export interface OfflineAthleteRecord extends AthleteRecord {
  updatedAt: number;
}

export interface OfflineWorkoutRecord extends WorkoutRecord {
  updatedAt: number;
}

export interface OfflineExerciseRecord extends ExercisePrescription {
  workoutId: string;
  athleteId: string;
  dirty: boolean;
  updatedAt: number;
}

export interface OfflineSyncMutation {
  id: string;
  workoutId: string;
  athleteId: string;
  exerciseId: string;
  mutationType: "toggle_complete" | "adjust_load" | "update_exercise";
  exerciseSnapshot: ExercisePrescription;
  workoutSnapshot: WorkoutRecord;
  createdAt: number;
}

export interface OfflineKeyValue {
  key: string;
  value: string;
}

export interface OfflineMediaCacheRecord {
  exerciseId: string;
  remoteUrl: string;
  blobDataUrl: string;
  mimeType: string;
  updatedAt: number;
}

export interface FlushQueueResult {
  flushedCount: number;
  remainingCount: number;
  error: string | null;
}

class LpsPersonalOfflineDatabase extends Dexie {
  athletes!: EntityTable<OfflineAthleteRecord, "id">;
  workouts!: EntityTable<OfflineWorkoutRecord, "id">;
  exercises!: EntityTable<OfflineExerciseRecord, "id">;
  syncQueue!: EntityTable<OfflineSyncMutation, "id">;
  meta!: EntityTable<OfflineKeyValue, "key">;
  mediaCache!: EntityTable<OfflineMediaCacheRecord, "exerciseId">;

  constructor() {
    super("LpsPersonalOfflineDB_v2");
    this.version(1).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      syncQueue: "id, workoutId, athleteId, exerciseId, createdAt",
      meta: "key",
    });
    this.version(2).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      syncQueue: "id, workoutId, athleteId, exerciseId, createdAt",
      meta: "key",
      mediaCache: "exerciseId, updatedAt",
    });
  }
}

export const lpsOfflineDb = new LpsPersonalOfflineDatabase();

let activeSyncPromise: Promise<FlushQueueResult> | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

async function withSyncTimeout<T>(
  promise: PromiseLike<T>,
  timeoutMs = 12000,
  operationLabel = "Operação Supabase"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `Timeout (${timeoutMs / 1000}s) excedido durante: ${operationLabel}`
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([Promise.resolve(promise), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isSchemaOrMissingColumnError(
  err: { code?: string; message?: string; details?: string } | null
): boolean {
  if (!err) return false;
  const code = (err.code ?? "").toUpperCase();
  const msg = `${err.message ?? ""} ${err.details ?? ""}`.toLowerCase();

  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("could not find the") ||
    msg.includes("schema cache") ||
    msg.includes("does not exist") ||
    msg.includes("relation")
  );
}

export async function setLastSelectedAthleteOffline(
  athleteId: string
): Promise<void> {
  if (!isBrowser() || !athleteId) return;
  try {
    await lpsOfflineDb.meta.put({
      key: "selectedAthleteId",
      value: athleteId,
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Falha ao guardar selectedAthleteId localmente:",
      err
    );
  }
}

export async function getLastSelectedAthleteOffline(): Promise<string | null> {
  if (!isBrowser()) return null;
  try {
    const entry = await lpsOfflineDb.meta.get("selectedAthleteId");
    return entry?.value ?? null;
  } catch (err) {
    console.error("[LPS Dexie] Falha ao ler selectedAthleteId:", err);
    return null;
  }
}

export async function cacheExerciseMediaBlobLocally(params: {
  exerciseId: string;
  remoteUrl: string;
  blobDataUrl: string;
  mimeType: string;
}): Promise<void> {
  if (!isBrowser() || !params.exerciseId || !params.blobDataUrl) return;
  try {
    const now = Date.now();
    await lpsOfflineDb.mediaCache.put({
      exerciseId: params.exerciseId,
      remoteUrl: params.remoteUrl,
      blobDataUrl: params.blobDataUrl,
      mimeType: params.mimeType,
      updatedAt: now,
    });

    await lpsOfflineDb.exercises.update(params.exerciseId, {
      imageUrl: params.remoteUrl,
      updatedAt: now,
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Falha ao guardar Blob de mídia em cache local:",
      err
    );
  }
}

export async function getCachedExerciseMediaOffline(
  exerciseId: string
): Promise<string | null> {
  if (!isBrowser() || !exerciseId) return null;
  try {
    const entry = await lpsOfflineDb.mediaCache.get(exerciseId);
    return entry?.blobDataUrl ?? null;
  } catch (err) {
    console.error("[LPS Dexie] Falha ao ler mídia offline do cache:", err);
    return null;
  }
}

export async function cacheAthletesLocally(
  athletes: AthleteRecord[]
): Promise<void> {
  if (!isBrowser() || athletes.length === 0) return;
  try {
    const now = Date.now();
    const records: OfflineAthleteRecord[] = athletes.map((item) => ({
      ...item,
      updatedAt: now,
    }));
    await lpsOfflineDb.athletes.bulkPut(records);
  } catch (err) {
    console.error("[LPS Dexie] Falha ao guardar atletas em cache local:", err);
  }
}

export async function cacheWorkoutLocally(
  workout: WorkoutRecord,
  exercises: ExercisePrescription[]
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const now = Date.now();
    await lpsOfflineDb.workouts.put({
      ...workout,
      updatedAt: now,
    });

    // Preserve any unsynced (dirty) local exercise state when caching remote exercises
    const existingLocal = await lpsOfflineDb.exercises
      .where("workoutId")
      .equals(workout.id)
      .toArray();

    const dirtyMap = new Map<string, OfflineExerciseRecord>();
    for (const localEx of existingLocal) {
      if (localEx.dirty) {
        dirtyMap.set(localEx.id, localEx);
      }
    }

    const incomingIds = new Set(exercises.map((e) => e.id));
    const staleIds = existingLocal
      .filter((e) => !incomingIds.has(e.id) && !e.dirty)
      .map((e) => e.id);

    if (staleIds.length > 0) {
      await lpsOfflineDb.exercises.bulkDelete(staleIds);
    }

    const mergedRecords: OfflineExerciseRecord[] = exercises.map((ex, idx) => {
      const dirtyLocal = dirtyMap.get(ex.id);
      if (dirtyLocal) {
        return {
          ...dirtyLocal,
          order: typeof ex.order === "number" ? ex.order : idx,
          supersetId: ex.supersetId ?? dirtyLocal.supersetId ?? null,
          videoId: ex.videoId ?? dirtyLocal.videoId ?? null,
          imageUrl: ex.imageUrl ?? dirtyLocal.imageUrl ?? null,
        };
      }
      return {
        ...ex,
        workoutId: workout.id,
        athleteId: workout.athlete_id,
        order: typeof ex.order === "number" ? ex.order : idx,
        supersetId: ex.supersetId ?? null,
        videoId: ex.videoId ?? null,
        imageUrl: ex.imageUrl ?? null,
        dirty: false,
        updatedAt: now,
      };
    });

    if (mergedRecords.length > 0) {
      await lpsOfflineDb.exercises.bulkPut(mergedRecords);
    }
  } catch (err) {
    console.error(
      "[LPS Dexie] Falha ao guardar ficha de treino em cache local:",
      err
    );
  }
}

export async function getOfflineFactoryFloorSnapshot(
  preferredAthleteId?: string
): Promise<{
  athletes: AthleteRecord[];
  selectedAthlete: AthleteRecord | null;
  workout: WorkoutRecord | null;
  exercises: ExercisePrescription[];
  pendingSyncCount: number;
}> {
  if (!isBrowser()) {
    return {
      athletes: [],
      selectedAthlete: null,
      workout: null,
      exercises: [],
      pendingSyncCount: 0,
    };
  }

  try {
    const allAthletes = await lpsOfflineDb.athletes
      .orderBy("updatedAt")
      .reverse()
      .toArray();
    const activeAthletes = allAthletes.filter((a) => a.status === "ativo");

    const savedId =
      preferredAthleteId || (await getLastSelectedAthleteOffline());

    const selectedAthlete =
      activeAthletes.find((a) => a.id === savedId) ??
      activeAthletes[0] ??
      allAthletes[0] ??
      null;

    if (!selectedAthlete) {
      const pendingSyncCount = await lpsOfflineDb.syncQueue.count();
      return {
        athletes: allAthletes,
        selectedAthlete: null,
        workout: null,
        exercises: [],
        pendingSyncCount,
      };
    }

    const athleteWorkouts = await lpsOfflineDb.workouts
      .where("athlete_id")
      .equals(selectedAthlete.id)
      .toArray();

    const workout =
      athleteWorkouts.sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;

    let exercises: ExercisePrescription[] = [];
    if (workout) {
      const rawExercises = await lpsOfflineDb.exercises
        .where("workoutId")
        .equals(workout.id)
        .toArray();

      exercises = rawExercises
        .sort((a, b) => a.order - b.order)
        .map((item) => ({
          id: item.id,
          workoutId: item.workoutId,
          athleteId: item.athleteId,
          order: item.order,
          name: item.name,
          muscleGroup: item.muscleGroup,
          sets: item.sets,
          reps: item.reps,
          loadKg: item.loadKg,
          restSeconds: item.restSeconds,
          cadence: item.cadence,
          rpeTarget: item.rpeTarget,
          completedInGym: item.completedInGym,
          supersetId: item.supersetId ?? null,
          videoId: item.videoId ?? null,
          imageUrl: item.imageUrl ?? null,
        }));
    }

    const pendingSyncCount = await lpsOfflineDb.syncQueue.count();

    return {
      athletes: allAthletes,
      selectedAthlete,
      workout,
      exercises,
      pendingSyncCount,
    };
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao ler snapshot offline do Chão de Fábrica:",
      err
    );
    return {
      athletes: [],
      selectedAthlete: null,
      workout: null,
      exercises: [],
      pendingSyncCount: 0,
    };
  }
}

export async function saveExerciseExecutionOfflineFirst(params: {
  workout: WorkoutRecord;
  updatedExercise: ExercisePrescription;
  mutationType: "toggle_complete" | "adjust_load" | "update_exercise";
  forceQueueOnly?: boolean;
}): Promise<{
  syncedImmediately: boolean;
  pendingSyncCount: number;
  error: string | null;
}> {
  const {
    workout,
    updatedExercise,
    mutationType,
    forceQueueOnly = false,
  } = params;

  if (!isBrowser()) {
    return { syncedImmediately: false, pendingSyncCount: 0, error: null };
  }

  try {
    const now = Date.now();

    // 1. Always write immediately to local Dexie.js IndexedDB (Offline-First)
    await lpsOfflineDb.exercises.put({
      ...updatedExercise,
      workoutId: workout.id,
      athleteId: workout.athlete_id,
      dirty: true,
      updatedAt: now,
    });

    // Upsert mutation in syncQueue for this exerciseId so rapid taps coalesce cleanly
    const queueId = `sync-${workout.id}-${updatedExercise.id}`;
    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      workoutId: workout.id,
      athleteId: workout.athlete_id,
      exerciseId: updatedExercise.id,
      mutationType,
      exerciseSnapshot: updatedExercise,
      workoutSnapshot: workout,
      createdAt: now,
    });

    const isCurrentlyOnline =
      typeof navigator !== "undefined" ? navigator.onLine : true;

    if (!isCurrentlyOnline || forceQueueOnly) {
      const pendingSyncCount = await lpsOfflineDb.syncQueue.count();
      return {
        syncedImmediately: false,
        pendingSyncCount,
        error: null,
      };
    }

    // 2. If online, trigger async flush to Supabase
    const flushResult = await flushOfflineQueueToSupabase();
    return {
      syncedImmediately:
        flushResult.flushedCount > 0 &&
        flushResult.remainingCount === 0 &&
        !flushResult.error,
      pendingSyncCount: flushResult.remainingCount,
      error: flushResult.error,
    };
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao gravar mutação local antes de sincronizar:",
      err
    );
    const pendingSyncCount = await lpsOfflineDb.syncQueue.count();
    return {
      syncedImmediately: false,
      pendingSyncCount,
      error:
        err instanceof Error
          ? err.message
          : "Falha ao registar série no armazenamento local.",
    };
  }
}

export async function flushOfflineQueueToSupabase(): Promise<FlushQueueResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = executeFlushOfflineQueue();
  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

async function executeFlushOfflineQueue(): Promise<FlushQueueResult> {
  if (!isBrowser()) {
    return { flushedCount: 0, remainingCount: 0, error: null };
  }

  try {
    const initialCount = await lpsOfflineDb.syncQueue.count();
    if (initialCount === 0) {
      return { flushedCount: 0, remainingCount: 0, error: null };
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        flushedCount: 0,
        remainingCount: initialCount,
        error:
          "Dispositivo sem ligação à Internet. Os itens permanecem seguros na fila local Dexie.js.",
      };
    }

    const supabase = createClient();
    if (!supabase) {
      console.error(
        "[LPS Sync Error] Cliente Supabase não inicializado (.env.local ausente)."
      );
      return {
        flushedCount: 0,
        remainingCount: initialCount,
        error: "Cliente Supabase não configurado.",
      };
    }

    const pendingItems = await lpsOfflineDb.syncQueue
      .orderBy("createdAt")
      .toArray();

    // Authenticate current session
    const authRes = await withSyncTimeout(
      supabase.auth.getUser(),
      10000,
      "Validação de sessão Supabase (auth.getUser)"
    );

    const user = authRes.data?.user;
    if (authRes.error || !user) {
      console.error(
        "[LPS Sync Error] Falha de autenticação ao tentar sincronizar fila:",
        authRes.error
      );
      return {
        flushedCount: 0,
        remainingCount: pendingItems.length,
        error:
          authRes.error?.message ??
          "Sessão expirada ou inválida. Inicie sessão novamente.",
      };
    }

    // Prepare local fallback map (never stored in auth cookies)
    let currentLocalWorkoutsMap: Record<
      string,
      { workout: WorkoutRecord; exercises: ExercisePrescription[] }
    > = {};
    try {
      const rawLocal = window.localStorage.getItem("lps_fallback_workouts");
      if (rawLocal) {
        currentLocalWorkoutsMap = JSON.parse(rawLocal) as Record<
          string,
          { workout: WorkoutRecord; exercises: ExercisePrescription[] }
        >;
      }
    } catch {
      currentLocalWorkoutsMap = {};
    }

    let flushedCount = 0;
    let lastErrorMessage: string | null = null;
    const confirmedItems: OfflineSyncMutation[] = [];

    for (const item of pendingItems) {
      try {
        const ex = item.exerciseSnapshot;
        let savedInPostgresTable = false;
        let requiresFallbackConfirmation = false;

        // Strip large data URIs from Postgres text column if not a URL
        const safeDbImageUrl =
          ex.imageUrl && ex.imageUrl.length > 2048 ? null : ex.imageUrl ?? null;

        // 1. Attempt full update on public.exercises
        const { error: fullTableErr } = await withSyncTimeout(
          supabase
            .from("exercises")
            .update({
              load_kg: Number(ex.loadKg) || 0,
              sets: Number(ex.sets) || 1,
              reps: String(ex.reps ?? "8-10"),
              rest_seconds: Number(ex.restSeconds) || 90,
              completed_in_gym: Boolean(ex.completedInGym),
              superset_id: ex.supersetId ?? null,
              video_id: ex.videoId ?? null,
              image_url: safeDbImageUrl,
            })
            .eq("id", ex.id),
          10000,
          `UPDATE public.exercises (${ex.name})`
        );

        if (!fullTableErr) {
          savedInPostgresTable = true;
        } else {
          console.error(
            `[LPS Sync Warning] Erro no UPDATE completo de public.exercises para "${ex.name}":`,
            {
              code: fullTableErr.code,
              message: fullTableErr.message,
              details: fullTableErr.details,
              hint: fullTableErr.hint,
            }
          );

          if (isSchemaOrMissingColumnError(fullTableErr)) {
            const { error: minimalErr } = await withSyncTimeout(
              supabase
                .from("exercises")
                .update({
                  sets: Number(ex.sets) || 1,
                  reps: String(ex.reps ?? "8-10"),
                })
                .eq("id", ex.id),
              8000,
              `UPDATE mínimo public.exercises (${ex.name})`
            );

            if (minimalErr && !isSchemaOrMissingColumnError(minimalErr)) {
              console.error(
                `[LPS Sync Error] Falha de RLS ou permissão em public.exercises (${ex.name}):`,
                minimalErr
              );
              lastErrorMessage = `Erro no Supabase (${minimalErr.code ?? "RLS"}): ${minimalErr.message}`;
              continue;
            }

            requiresFallbackConfirmation = true;
          } else {
            lastErrorMessage = `Falha ao gravar "${ex.name}" no Supabase (${fullTableErr.code ?? "Erro"}): ${fullTableErr.message}`;
            continue;
          }
        }

        const athleteId = item.athleteId || item.workoutSnapshot.athlete_id;
        const localSnap = await getOfflineFactoryFloorSnapshot(athleteId);
        const existingBundle = currentLocalWorkoutsMap[athleteId];

        const baseExercises =
          localSnap.exercises.length > 0
            ? localSnap.exercises
            : existingBundle?.exercises ?? [ex];

        const updatedExercisesList = baseExercises
          .some((e) => e.id === ex.id)
          ? baseExercises.map((e) => (e.id === ex.id ? ex : e))
          : [...baseExercises, ex];

        currentLocalWorkoutsMap[athleteId] = {
          workout:
            localSnap.workout ??
            existingBundle?.workout ??
            item.workoutSnapshot,
          exercises: updatedExercisesList.map((e) => ({
            ...e,
            imageUrl:
              e.imageUrl && e.imageUrl.length > 512 ? null : e.imageUrl ?? null,
          })),
        };

        if (savedInPostgresTable || requiresFallbackConfirmation) {
          confirmedItems.push(item);
        }
      } catch (itemErr) {
        console.error(
          `[LPS Sync Error] Exceção ao processar item ${item.id} da fila Dexie:`,
          itemErr
        );
        lastErrorMessage =
          itemErr instanceof Error
            ? itemErr.message
            : "Erro inesperado ao comunicar com o Supabase.";
      }
    }

    // 2. Confirm persistence and clear confirmed items from Dexie syncQueue (without bloating auth cookies!)
    if (confirmedItems.length > 0) {
      try {
        window.localStorage.setItem(
          "lps_fallback_workouts",
          JSON.stringify(currentLocalWorkoutsMap)
        );
      } catch {
        // Ignore localStorage quota warnings
      }

      for (const confirmed of confirmedItems) {
        await lpsOfflineDb.exercises.update(confirmed.exerciseId, {
          dirty: false,
          updatedAt: Date.now(),
        });
        await lpsOfflineDb.syncQueue.delete(confirmed.id);
        flushedCount += 1;
      }
    }

    const remainingCount = await lpsOfflineDb.syncQueue.count();
    return {
      flushedCount,
      remainingCount,
      error: remainingCount > 0 ? lastErrorMessage : null,
    };
  } catch (fatalErr) {
    console.error(
      "[LPS Sync Fatal Error] Falha crítica em flushOfflineQueueToSupabase:",
      fatalErr
    );
    const remainingCount = await lpsOfflineDb.syncQueue.count().catch(() => 0);
    return {
      flushedCount: 0,
      remainingCount,
      error:
        fatalErr instanceof Error
          ? fatalErr.message
          : "Erro crítico ao sincronizar a fila local com o Supabase.",
    };
  }
}
