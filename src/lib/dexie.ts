import Dexie, { type EntityTable } from "dexie";
import { createClient } from "@/lib/supabase/client";
import type {
  AppointmentRecord,
  AthleteRecord,
  ExerciseLogRecord,
  ExercisePrescription,
  TrainerProfileRecord,
  TrainingCheckinRecord,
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

export interface OfflineExerciseLogRecord extends ExerciseLogRecord {
  updatedAt: number;
}

export interface OfflineAppointmentRecord extends AppointmentRecord {
  updatedAt: number;
}

export interface OfflineTrainingCheckinRecord extends TrainingCheckinRecord {
  updatedAt: number;
}

export interface OfflineTrainerProfileRecord extends TrainerProfileRecord {
  updatedAt: number;
}

export type OfflineMutationType =
  | "toggle_complete"
  | "adjust_load"
  | "update_exercise"
  | "workout_upsert"
  | "athlete_create"
  | "athlete_update"
  | "athlete_archive"
  | "athlete_restore"
  | "athlete_delete"
  | "exercise_log_upsert"
  | "exercise_log_delete"
  | "appointment_upsert"
  | "appointment_delete"
  | "checkin_upsert"
  | "checkin_delete"
  | "profile_upsert";

export interface WorkoutPrescriptionSyncPayload {
  workoutId?: string;
  selectedAthleteId: string;
  name: string;
  createNewCopy?: boolean;
  content: {
    workoutTitle: string;
    athleteId: string;
    athleteName: string;
    blocks: unknown[];
    exercises: ExercisePrescription[];
    updatedAt: string;
  };
}

export interface OfflineSyncMutation {
  id: string;
  workoutId?: string;
  athleteId?: string;
  exerciseId?: string;
  exerciseLogId?: string;
  appointmentId?: string;
  checkinId?: string;
  profileId?: string;
  mutationType: OfflineMutationType;
  exerciseSnapshot?: ExercisePrescription;
  workoutSnapshot?: WorkoutRecord;
  workoutPrescriptionPayload?: WorkoutPrescriptionSyncPayload;
  athleteSnapshot?: AthleteRecord;
  exerciseLogSnapshot?: ExerciseLogRecord;
  appointmentSnapshot?: AppointmentRecord;
  checkinSnapshot?: TrainingCheckinRecord;
  profileSnapshot?: TrainerProfileRecord;
  lastError?: string | null;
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
  exerciseLogs!: EntityTable<OfflineExerciseLogRecord, "id">;
  appointments!: EntityTable<OfflineAppointmentRecord, "id">;
  trainingCheckins!: EntityTable<OfflineTrainingCheckinRecord, "id">;
  trainerProfiles!: EntityTable<OfflineTrainerProfileRecord, "user_id">;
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
    this.version(3).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      syncQueue: "id, athleteId, workoutId, exerciseId, createdAt",
      meta: "key",
      mediaCache: "exerciseId, updatedAt",
    });
    this.version(4).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      exerciseLogs:
        "id, athlete_id, [athlete_id+exercise_name+performed_date], exercise_name, performed_date, updatedAt",
      syncQueue:
        "id, athleteId, workoutId, exerciseId, exerciseLogId, createdAt",
      meta: "key",
      mediaCache: "exerciseId, updatedAt",
    });
    this.version(5).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      exerciseLogs:
        "id, athlete_id, [athlete_id+exercise_name+performed_date], exercise_name, performed_date, updatedAt",
      appointments:
        "id, athlete_id, appointment_date, status, recurrence_group_id, updatedAt",
      trainingCheckins:
        "id, athlete_id, appointment_id, checkin_date, [athlete_id+checkin_date], updatedAt",
      syncQueue:
        "id, athleteId, workoutId, exerciseId, exerciseLogId, appointmentId, checkinId, createdAt",
      meta: "key",
      mediaCache: "exerciseId, updatedAt",
    });
    this.version(6).stores({
      athletes: "id, trainer_id, status, updatedAt",
      workouts: "id, athlete_id, trainer_id, status, updatedAt",
      exercises: "id, workoutId, athleteId, order, dirty, updatedAt",
      exerciseLogs:
        "id, athlete_id, [athlete_id+exercise_name+performed_date], exercise_name, performed_date, updatedAt",
      appointments:
        "id, athlete_id, appointment_date, status, recurrence_group_id, updatedAt",
      trainingCheckins:
        "id, athlete_id, appointment_id, checkin_date, [athlete_id+checkin_date], updatedAt",
      trainerProfiles: "user_id, updatedAt",
      syncQueue:
        "id, athleteId, workoutId, exerciseId, exerciseLogId, appointmentId, checkinId, profileId, createdAt",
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

function isMissingTableError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const code = (err.code ?? "").toUpperCase();
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table") ||
    msg.includes("relation") ||
    msg.includes("does not exist")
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
  if (!isBrowser()) return;
  try {
    const now = Date.now();
    // Protege contra sobrescrever mutações otimistas locais pendentes de sincronização
    const pendingItems = await lpsOfflineDb.syncQueue.toArray().catch(() => []);
    const pendingCreates = new Set(
      pendingItems
        .filter((i) => i.mutationType === "athlete_create" && i.athleteId)
        .map((i) => i.athleteId as string)
    );
    const pendingAthleteIds = new Set(
      pendingItems
        .filter((i) => i.mutationType.startsWith("athlete_") && i.athleteId)
        .map((i) => i.athleteId as string)
    );

    const validIds = new Set(athletes.map((a) => a.id));
    const currentStored = await lpsOfflineDb.athletes.toArray().catch(() => []);

    // Reconciliação: remove do IndexedDB qualquer atleta que não exista mais no servidor e não tenha criação pendente
    const idsToDelete = currentStored
      .filter((stored) => !validIds.has(stored.id) && !pendingCreates.has(stored.id))
      .map((stored) => stored.id);

    if (idsToDelete.length > 0) {
      await lpsOfflineDb.athletes.bulkDelete(idsToDelete);
    }

    const recordsToPut: OfflineAthleteRecord[] = [];
    for (const item of athletes) {
      if (pendingAthleteIds.has(item.id)) {
        // Preserva o registo otimista não confirmado na nuvem
        continue;
      }
      recordsToPut.push({
        ...item,
        updatedAt: now,
      });
    }

    if (recordsToPut.length > 0) {
      await lpsOfflineDb.athletes.bulkPut(recordsToPut);
    }
  } catch (err) {
    console.error("[LPS Dexie] Falha ao guardar atletas em cache local:", err);
  }
}

export async function getOfflineAthletes(
  statusFilter?: "ativo" | "inativo" | "all"
): Promise<AthleteRecord[]> {
  if (!isBrowser()) return [];
  try {
    const list = await lpsOfflineDb.athletes
      .orderBy("updatedAt")
      .reverse()
      .toArray();

    if (statusFilter === "ativo") {
      return list.filter((a) => a.status === "ativo");
    }
    if (statusFilter === "inativo") {
      return list.filter((a) => a.status === "inativo");
    }
    return list;
  } catch (err) {
    console.error("[LPS Dexie] Erro ao ler atletas do IndexedDB:", err);
    return [];
  }
}

export async function getOfflineAthleteById(
  athleteId: string
): Promise<AthleteRecord | null> {
  if (!isBrowser() || !athleteId) return null;
  try {
    const record = await lpsOfflineDb.athletes.get(athleteId);
    return record ?? null;
  } catch (err) {
    console.error("[LPS Dexie] Erro ao buscar atleta no IndexedDB:", err);
    return null;
  }
}

export async function putOfflineAthlete(
  athlete: AthleteRecord
): Promise<void> {
  if (!isBrowser()) return;
  try {
    await lpsOfflineDb.athletes.put({
      ...athlete,
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao guardar atleta no Dexie:", err);
  }
}

export async function deleteOfflineAthlete(
  athleteId: string
): Promise<void> {
  if (!isBrowser() || !athleteId) return;
  try {
    await lpsOfflineDb.athletes.delete(athleteId);
  } catch (err) {
    console.error("[LPS Dexie] Erro ao remover atleta do Dexie:", err);
  }
}

export async function enqueueOfflineAthleteMutation(params: {
  athlete: AthleteRecord;
  mutationType:
    | "athlete_create"
    | "athlete_update"
    | "athlete_archive"
    | "athlete_restore"
    | "athlete_delete";
}): Promise<void> {
  if (!isBrowser()) return;
  const { athlete, mutationType } = params;
  const now = Date.now();

  try {
    if (mutationType === "athlete_delete") {
      await lpsOfflineDb.athletes.delete(athlete.id);
    } else {
      await lpsOfflineDb.athletes.put({
        ...athlete,
        updatedAt: now,
      });
    }

    const queueId = `sync-athlete-${athlete.id}`;
    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      athleteId: athlete.id,
      mutationType,
      athleteSnapshot: athlete,
      createdAt: now,
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao enfileirar mutação de atleta:", err);
  }
}

export function buildExerciseLogNaturalKey(
  athleteId: string,
  exerciseName: string,
  performedDate: string
): string {
  return `${athleteId.trim()}::${exerciseName.trim()}::${performedDate.trim()}`;
}

export async function getOfflineExerciseLogs(
  athleteId?: string
): Promise<ExerciseLogRecord[]> {
  if (!isBrowser()) return [];
  try {
    const records = athleteId
      ? await lpsOfflineDb.exerciseLogs
          .where("athlete_id")
          .equals(athleteId)
          .toArray()
      : await lpsOfflineDb.exerciseLogs.toArray();

    return records.sort((a, b) => {
      const dateCmp = b.performed_date.localeCompare(a.performed_date);
      if (dateCmp !== 0) return dateCmp;
      const updatedCmp = (b.updated_at || "").localeCompare(a.updated_at || "");
      if (updatedCmp !== 0) return updatedCmp;
      return a.exercise_name.localeCompare(b.exercise_name, "pt-BR");
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao ler exerciseLogs do IndexedDB:", err);
    return [];
  }
}

export async function findOfflineExerciseLogByNaturalKey(params: {
  athleteId: string;
  exerciseName: string;
  performedDate: string;
}): Promise<ExerciseLogRecord | null> {
  if (!isBrowser()) return null;
  try {
    const cleanName = params.exerciseName.trim();
    const cleanDate = params.performedDate.trim();
    const match = await lpsOfflineDb.exerciseLogs
      .where("[athlete_id+exercise_name+performed_date]")
      .equals([params.athleteId, cleanName, cleanDate])
      .first();
    return match ?? null;
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao buscar exerciseLog por chave natural:",
      err
    );
    return null;
  }
}

export async function enqueueOfflineExerciseLogMutation(params: {
  log: ExerciseLogRecord;
  mutationType: "exercise_log_upsert" | "exercise_log_delete";
}): Promise<void> {
  if (!isBrowser()) return;
  const { log, mutationType } = params;
  const now = Date.now();
  const cleanName = log.exercise_name.trim();
  const normalizedLog: ExerciseLogRecord = {
    ...log,
    exercise_name: cleanName,
  };

  try {
    if (mutationType === "exercise_log_delete") {
      await lpsOfflineDb.exerciseLogs.delete(normalizedLog.id);
      // Também remove eventual duplicata local pela chave natural
      const existingByNatural = await findOfflineExerciseLogByNaturalKey({
        athleteId: normalizedLog.athlete_id,
        exerciseName: cleanName,
        performedDate: normalizedLog.performed_date,
      });
      if (existingByNatural) {
        await lpsOfflineDb.exerciseLogs.delete(existingByNatural.id);
      }
    } else {
      await lpsOfflineDb.exerciseLogs.put({
        ...normalizedLog,
        updatedAt: now,
      });
    }

    const naturalKey = buildExerciseLogNaturalKey(
      normalizedLog.athlete_id,
      cleanName,
      normalizedLog.performed_date
    );
    const queueId = `sync-exlog-${naturalKey}`;

    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      athleteId: normalizedLog.athlete_id,
      workoutId: normalizedLog.workout_id ?? undefined,
      exerciseId: normalizedLog.exercise_id ?? undefined,
      exerciseLogId: normalizedLog.id,
      mutationType,
      exerciseLogSnapshot: normalizedLog,
      createdAt: now,
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao enfileirar mutação de histórico de carga:",
      err
    );
  }
}

export async function enqueueOfflineWorkoutPrescriptionMutation(params: {
  workout: WorkoutRecord;
  payload: WorkoutPrescriptionSyncPayload;
}): Promise<void> {
  if (!isBrowser()) return;
  const { workout, payload } = params;
  const now = Date.now();
  const targetAthleteId = payload.selectedAthleteId || workout.athlete_id;

  try {
    await cacheWorkoutLocally(workout, payload.content.exercises);

    try {
      const rawLocal = window.localStorage.getItem("lps_fallback_workouts");
      const currentMap = rawLocal
        ? (JSON.parse(rawLocal) as Record<
            string,
            { workout: WorkoutRecord; exercises: ExercisePrescription[] }
          >)
        : {};
      currentMap[targetAthleteId] = {
        workout,
        exercises: payload.content.exercises.map((ex) => ({
          ...ex,
          imageUrl:
            ex.imageUrl && ex.imageUrl.length > 512 ? null : (ex.imageUrl ?? null),
        })),
      };
      window.localStorage.setItem(
        "lps_fallback_workouts",
        JSON.stringify(currentMap)
      );
    } catch {
      // Ignore localStorage quota warnings
    }

    const queueId = payload.createNewCopy
      ? `sync-workout-copy-${targetAthleteId}-${now}`
      : `sync-workout-${targetAthleteId}`;

    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      athleteId: targetAthleteId,
      workoutId: workout.id,
      mutationType: "workout_upsert",
      workoutSnapshot: workout,
      workoutPrescriptionPayload: payload,
      createdAt: now,
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao enfileirar prescrição de treino offline:",
      err
    );
  }
}

export async function getOfflineAppointments(): Promise<AppointmentRecord[]> {
  if (!isBrowser()) return [];
  try {
    const list = await lpsOfflineDb.appointments.toArray();
    return list.sort((a, b) => {
      const dateCmp = a.appointment_date.localeCompare(b.appointment_date);
      if (dateCmp !== 0) return dateCmp;
      return a.start_time.localeCompare(b.start_time);
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao ler appointments do IndexedDB:", err);
    return [];
  }
}

export async function enqueueOfflineAppointmentMutation(params: {
  appointment: AppointmentRecord;
  mutationType: "appointment_upsert" | "appointment_delete";
  orderOffsetMs?: number;
}): Promise<void> {
  if (!isBrowser()) return;
  const { appointment, mutationType, orderOffsetMs = 0 } = params;
  const now = Date.now() + orderOffsetMs;

  try {
    if (mutationType === "appointment_delete") {
      await lpsOfflineDb.appointments.delete(appointment.id);
    } else {
      await lpsOfflineDb.appointments.put({
        ...appointment,
        updatedAt: now,
      });
    }

    const queueId = `sync-appointment-${appointment.id}`;
    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      athleteId: appointment.athlete_id ?? undefined,
      appointmentId: appointment.id,
      mutationType,
      appointmentSnapshot: appointment,
      createdAt: now,
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao enfileirar agendamento offline:", err);
  }
}

export async function getOfflineTrainingCheckins(
  athleteId?: string
): Promise<TrainingCheckinRecord[]> {
  if (!isBrowser()) return [];
  try {
    const list = athleteId
      ? await lpsOfflineDb.trainingCheckins
          .where("athlete_id")
          .equals(athleteId)
          .toArray()
      : await lpsOfflineDb.trainingCheckins.toArray();

    return list.sort((a, b) => {
      const dateCmp = b.checkin_date.localeCompare(a.checkin_date);
      if (dateCmp !== 0) return dateCmp;
      return (b.updated_at || "").localeCompare(a.updated_at || "");
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao ler trainingCheckins do IndexedDB:",
      err
    );
    return [];
  }
}

export async function enqueueOfflineCheckinMutation(params: {
  checkin: TrainingCheckinRecord;
  mutationType: "checkin_upsert" | "checkin_delete";
  orderOffsetMs?: number;
}): Promise<void> {
  if (!isBrowser()) return;
  const { checkin, mutationType, orderOffsetMs = 0 } = params;
  const now = Date.now() + orderOffsetMs;

  try {
    if (mutationType === "checkin_delete") {
      await lpsOfflineDb.trainingCheckins.delete(checkin.id);
    } else {
      await lpsOfflineDb.trainingCheckins.put({
        ...checkin,
        updatedAt: now,
      });
    }

    const queueId = `sync-checkin-${checkin.id}`;
    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      athleteId: checkin.athlete_id,
      appointmentId: checkin.appointment_id ?? undefined,
      checkinId: checkin.id,
      mutationType,
      checkinSnapshot: checkin,
      createdAt: now,
    });
  } catch (err) {
    console.error("[LPS Dexie] Erro ao enfileirar check-in offline:", err);
  }
}

export async function getPendingOfflineMutationsCount(): Promise<number> {
  if (!isBrowser()) return 0;
  try {
    return await lpsOfflineDb.syncQueue.count();
  } catch {
    return 0;
  }
}

export async function getOfflineTrainerProfile(
  userId?: string
): Promise<TrainerProfileRecord | null> {
  if (!isBrowser()) return null;
  try {
    if (userId) {
      const exact = await lpsOfflineDb.trainerProfiles.get(userId);
      if (exact) return exact;
    }
    const all = await lpsOfflineDb.trainerProfiles
      .orderBy("updatedAt")
      .reverse()
      .toArray();
    return all[0] ?? null;
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao ler trainerProfiles do IndexedDB:",
      err
    );
    return null;
  }
}

export async function saveOfflineTrainerProfileSnapshot(
  profile: TrainerProfileRecord
): Promise<void> {
  if (!isBrowser() || !profile.user_id) return;
  try {
    await lpsOfflineDb.trainerProfiles.put({
      ...profile,
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao guardar snapshot de trainerProfiles:",
      err
    );
  }
}

export async function enqueueOfflineProfileMutation(
  profile: TrainerProfileRecord
): Promise<void> {
  if (!isBrowser() || !profile.user_id) return;
  const now = Date.now();
  try {
    await lpsOfflineDb.trainerProfiles.put({
      ...profile,
      updatedAt: now,
    });

    const queueId = `sync-profile-${profile.user_id}`;
    await lpsOfflineDb.syncQueue.put({
      id: queueId,
      profileId: profile.user_id,
      mutationType: "profile_upsert",
      profileSnapshot: profile,
      lastError: null,
      createdAt: now,
    });
  } catch (err) {
    console.error(
      "[LPS Dexie] Erro ao enfileirar mutação de perfil do treinador:",
      err
    );
  }
}

export async function recordLastSyncTimestamp(iso?: string): Promise<void> {
  if (!isBrowser()) return;
  const value = iso || new Date().toISOString();
  try {
    await lpsOfflineDb.meta.put({
      key: "lastSyncAtIso",
      value,
    });
  } catch {
    // Ignore meta storage write errors
  }
}

export async function getOfflineSyncDiagnostics(): Promise<{
  pendingCount: number;
  errorCount: number;
  lastErrorMessage: string | null;
  lastSyncAtIso: string | null;
  mediaCacheCount: number;
}> {
  if (!isBrowser()) {
    return {
      pendingCount: 0,
      errorCount: 0,
      lastErrorMessage: null,
      lastSyncAtIso: null,
      mediaCacheCount: 0,
    };
  }

  try {
    const [queueItems, lastSyncEntry, mediaCacheCount] = await Promise.all([
      lpsOfflineDb.syncQueue.toArray(),
      lpsOfflineDb.meta.get("lastSyncAtIso"),
      lpsOfflineDb.mediaCache.count(),
    ]);

    const erroredItems = queueItems.filter(
      (item) => typeof item.lastError === "string" && item.lastError.length > 0
    );

    return {
      pendingCount: queueItems.length,
      errorCount: erroredItems.length,
      lastErrorMessage:
        erroredItems.length > 0
          ? (erroredItems[erroredItems.length - 1].lastError ?? null)
          : null,
      lastSyncAtIso: lastSyncEntry?.value ?? null,
      mediaCacheCount,
    };
  } catch {
    return {
      pendingCount: 0,
      errorCount: 0,
      lastErrorMessage: null,
      lastSyncAtIso: null,
      mediaCacheCount: 0,
    };
  }
}

export async function exportLocalBackupData(): Promise<Record<string, unknown>> {
  if (!isBrowser()) {
    return { exportedAt: new Date().toISOString(), version: 6 };
  }

  const [
    profiles,
    athletes,
    workouts,
    exercises,
    exerciseLogs,
    appointments,
    trainingCheckins,
  ] = await Promise.all([
    lpsOfflineDb.trainerProfiles.toArray(),
    lpsOfflineDb.athletes.toArray(),
    lpsOfflineDb.workouts.toArray(),
    lpsOfflineDb.exercises.toArray(),
    lpsOfflineDb.exerciseLogs.toArray(),
    lpsOfflineDb.appointments.toArray(),
    lpsOfflineDb.trainingCheckins.toArray(),
  ]);

  return {
    app: "LPS Personal",
    schemaVersion: 6,
    exportedAt: new Date().toISOString(),
    data: {
      trainerProfiles: profiles,
      athletes,
      workouts,
      exercises,
      exerciseLogs,
      appointments,
      trainingCheckins,
    },
  };
}

export async function clearMediaCacheOnly(): Promise<number> {
  if (!isBrowser()) return 0;
  const count = await lpsOfflineDb.mediaCache.count();
  await lpsOfflineDb.mediaCache.clear();
  return count;
}

export async function clearAllLocalDataOnSignOut(): Promise<void> {
  if (!isBrowser()) return;
  await Promise.allSettled([
    lpsOfflineDb.athletes.clear(),
    lpsOfflineDb.workouts.clear(),
    lpsOfflineDb.exercises.clear(),
    lpsOfflineDb.exerciseLogs.clear(),
    lpsOfflineDb.appointments.clear(),
    lpsOfflineDb.trainingCheckins.clear(),
    lpsOfflineDb.trainerProfiles.clear(),
    lpsOfflineDb.syncQueue.clear(),
    lpsOfflineDb.meta.clear(),
    lpsOfflineDb.mediaCache.clear(),
  ]);

  try {
    window.localStorage.removeItem("lps_fallback_workouts");
    window.localStorage.removeItem("lps_athletes_cache_v2");
    window.localStorage.removeItem("lps_last_athlete");
    window.localStorage.removeItem("lps_operational_defaults_v1");
  } catch {
    // Ignore localStorage cleanup restrictions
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

async function flushSingleAthleteMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation,
  authUserId: string
): Promise<void> {
  if (!supabase) return;
  const athleteId = item.athleteId || item.athleteSnapshot?.id;
  if (!athleteId) return;

  if (item.mutationType === "athlete_delete") {
    const { error } = await withSyncTimeout(
      supabase
        .from("athletes")
        .delete()
        .eq("id", athleteId)
        .eq("trainer_id", authUserId),
      10000,
      `DELETE public.athletes (${athleteId})`
    );
    if (error && !isMissingTableError(error)) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no DELETE public.athletes (${athleteId}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
    return;
  }

  const athlete = item.athleteSnapshot;
  if (!athlete) return;

  // Sincroniza campos completos do CRM na tabela public.athletes com trainer_id explícito (RLS estrito)
  if (item.mutationType === "athlete_create") {
    const fullPayload: Record<string, unknown> = {
      id: athlete.id,
      trainer_id: authUserId,
      name: athlete.name,
      email: athlete.email,
      status: athlete.status,
      telefone: athlete.telefone ?? null,
      objetivo: athlete.objetivo ?? null,
      tags: Array.isArray(athlete.tags) ? athlete.tags : [],
      observacoes_medicas: athlete.observacoes_medicas ?? null,
      inativado_em: athlete.inativado_em ?? null,
    };

    const { error } = await withSyncTimeout(
      supabase.from("athletes").upsert(fullPayload, { onConflict: "id" }),
      10000,
      `UPSERT public.athletes (${athlete.name})`
    );

    if (error) {
      if (isSchemaOrMissingColumnError(error)) {
        console.warn(
          `[LPS Sync Push Warning] Colunas extras de CRM não detectadas em public.athletes para "${athlete.name}". Executando fallback para colunas básicas:`,
          error.message
        );
        const corePayload = {
          id: athlete.id,
          trainer_id: authUserId,
          name: athlete.name,
          email: athlete.email,
          status: athlete.status,
        };
        const { error: fallbackErr } = await withSyncTimeout(
          supabase.from("athletes").upsert(corePayload, { onConflict: "id" }),
          10000,
          `UPSERT (fallback) public.athletes (${athlete.name})`
        );
        if (fallbackErr && !isMissingTableError(fallbackErr)) {
          console.error(
            `[LPS Sync Push Error] Falha completa no UPSERT (fallback) public.athletes:`,
            fallbackErr
          );
          throw fallbackErr;
        }
        return;
      }

      if (!isMissingTableError(error)) {
        console.error(
          `[LPS Sync Push Error] Falha completa do Supabase no UPSERT public.athletes (${athlete.name} / ${athlete.id}):`,
          {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          }
        );
        throw error;
      }
    }
    return;
  }

  if (
    item.mutationType === "athlete_update" ||
    item.mutationType === "athlete_archive" ||
    item.mutationType === "athlete_restore"
  ) {
    const fullPayload: Record<string, unknown> = {
      trainer_id: authUserId,
      name: athlete.name,
      email: athlete.email,
      status: athlete.status,
      telefone: athlete.telefone ?? null,
      objetivo: athlete.objetivo ?? null,
      tags: Array.isArray(athlete.tags) ? athlete.tags : [],
      observacoes_medicas: athlete.observacoes_medicas ?? null,
      inativado_em: athlete.inativado_em ?? null,
    };

    const { error } = await withSyncTimeout(
      supabase
        .from("athletes")
        .update(fullPayload)
        .eq("id", athlete.id)
        .eq("trainer_id", authUserId),
      10000,
      `UPDATE public.athletes (${athlete.name})`
    );

    if (error) {
      if (isSchemaOrMissingColumnError(error)) {
        console.warn(
          `[LPS Sync Push Warning] Colunas extras de CRM não detectadas em public.athletes para "${athlete.name}". Executando fallback para colunas básicas:`,
          error.message
        );
        const corePayload = {
          trainer_id: authUserId,
          name: athlete.name,
          email: athlete.email,
          status: athlete.status,
        };
        const { error: fallbackErr } = await withSyncTimeout(
          supabase
            .from("athletes")
            .update(corePayload)
            .eq("id", athlete.id)
            .eq("trainer_id", authUserId),
          10000,
          `UPDATE (fallback) public.athletes (${athlete.name})`
        );
        if (fallbackErr && !isMissingTableError(fallbackErr)) {
          console.error(
            `[LPS Sync Push Error] Falha completa no UPDATE (fallback) public.athletes:`,
            fallbackErr
          );
          throw fallbackErr;
        }
        return;
      }

      if (!isMissingTableError(error)) {
        console.error(
          `[LPS Sync Push Error] Falha completa do Supabase no UPDATE public.athletes (${athlete.name} / ${athlete.id}):`,
          {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          }
        );
        throw error;
      }
    }
    return;
  }
}

const SYNC_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function flushSingleExerciseLogMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation,
  authUserId: string
): Promise<void> {
  if (!supabase) return;
  const snap = item.exerciseLogSnapshot;
  const logId = item.exerciseLogId || snap?.id;
  if (!logId && !snap) return;

  if (item.mutationType === "exercise_log_delete") {
    const deleteQuery = snap
      ? supabase
          .from("exercise_logs")
          .delete()
          .eq("trainer_id", authUserId)
          .eq("athlete_id", snap.athlete_id)
          .eq("exercise_name", snap.exercise_name.trim())
          .eq("performed_date", snap.performed_date)
      : supabase
          .from("exercise_logs")
          .delete()
          .eq("trainer_id", authUserId)
          .eq("id", logId as string);

    const { error } = await withSyncTimeout(
      deleteQuery,
      10000,
      `DELETE public.exercise_logs (${snap?.exercise_name ?? logId})`
    );

    if (error) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no DELETE public.exercise_logs (${snap?.exercise_name ?? logId}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
    return;
  }

  if (item.mutationType === "exercise_log_upsert") {
    if (!snap) return;

    if (!SYNC_UUID_REGEX.test(snap.athlete_id)) {
      const invalidUuidErr = new Error(
        `athlete_id "${snap.athlete_id}" não é um UUID válido para public.exercise_logs.`
      );
      console.error("[LPS Sync Push Error]", invalidUuidErr);
      throw invalidUuidErr;
    }

    const safeWorkoutId =
      snap.workout_id && SYNC_UUID_REGEX.test(snap.workout_id)
        ? snap.workout_id
        : null;

    const payload: Record<string, unknown> = {
      trainer_id: authUserId,
      athlete_id: snap.athlete_id,
      workout_id: safeWorkoutId,
      exercise_id: snap.exercise_id ?? null,
      exercise_name: snap.exercise_name.trim(),
      load_kg: Number(snap.load_kg) || 0,
      sets: Math.max(1, Math.round(Number(snap.sets) || 1)),
      reps: String(snap.reps || "8-10"),
      volume_kg: Number(snap.volume_kg) || 0,
      performed_date: snap.performed_date,
      notes: snap.notes ?? null,
      updated_at: snap.updated_at || new Date().toISOString(),
    };

    const { data: upsertedRow, error } = await withSyncTimeout(
      supabase
        .from("exercise_logs")
        .upsert(payload, {
          onConflict: "athlete_id,exercise_name,performed_date",
        })
        .select(
          "id, trainer_id, athlete_id, workout_id, exercise_id, exercise_name, load_kg, sets, reps, volume_kg, performed_date, notes, created_at, updated_at"
        )
        .single(),
      10000,
      `UPSERT public.exercise_logs (${snap.exercise_name} • ${snap.performed_date})`
    );

    if (error) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no UPSERT public.exercise_logs (${snap.exercise_name} • ${snap.performed_date}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }

    if (upsertedRow) {
      const serverRow = upsertedRow as Record<string, unknown>;
      const serverId = String(serverRow.id);
      if (serverId !== snap.id) {
        await lpsOfflineDb.exerciseLogs.delete(snap.id);
      }
      await lpsOfflineDb.exerciseLogs.put({
        id: serverId,
        trainer_id: String(serverRow.trainer_id ?? authUserId),
        athlete_id: String(serverRow.athlete_id),
        workout_id: serverRow.workout_id ? String(serverRow.workout_id) : null,
        exercise_id: serverRow.exercise_id ? String(serverRow.exercise_id) : null,
        exercise_name: String(serverRow.exercise_name ?? snap.exercise_name),
        load_kg: Number(serverRow.load_kg ?? snap.load_kg),
        sets: Number(serverRow.sets ?? snap.sets),
        reps: String(serverRow.reps ?? snap.reps),
        volume_kg: Number(serverRow.volume_kg ?? snap.volume_kg),
        performed_date: String(
          serverRow.performed_date ?? snap.performed_date
        ).slice(0, 10),
        notes: serverRow.notes ? String(serverRow.notes) : null,
        created_at: String(serverRow.created_at ?? snap.created_at),
        updated_at: String(serverRow.updated_at ?? snap.updated_at),
        updatedAt: Date.now(),
      });
    }
  }
}

async function flushSingleWorkoutPrescriptionMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation,
  authUserId: string
): Promise<void> {
  if (!supabase) return;
  const payload = item.workoutPrescriptionPayload;
  if (!payload || !payload.selectedAthleteId) return;

  const targetAthleteId = payload.selectedAthleteId.trim();
  if (!SYNC_UUID_REGEX.test(targetAthleteId)) {
    const err = new Error(
      `selectedAthleteId "${targetAthleteId}" não é um UUID válido para public.workouts.`
    );
    console.error("[LPS Sync Push Error]", err);
    throw err;
  }

  const workoutName =
    (payload.name || payload.content.workoutTitle || "").trim() ||
    "Microciclo A • Hipertrofia & Força";

  const { data: existingRows, error: lookupError } = await withSyncTimeout(
    supabase
      .from("workouts")
      .select("id")
      .eq("athlete_id", targetAthleteId)
      .eq("trainer_id", authUserId)
      .order("created_at", { ascending: false })
      .limit(1),
    8000,
    `SELECT public.workouts (${targetAthleteId})`
  );

  if (lookupError) {
    console.error(
      "[LPS Sync Push Error] Falha ao consultar public.workouts:",
      lookupError
    );
    throw lookupError;
  }

  const existingId =
    !payload.createNewCopy && existingRows?.[0]?.id
      ? String(existingRows[0].id)
      : payload.workoutId && SYNC_UUID_REGEX.test(payload.workoutId)
        ? payload.workoutId
        : undefined;

  if (!payload.createNewCopy && existingId && existingRows && existingRows.length > 0) {
    const { error: updateErr } = await withSyncTimeout(
      supabase
        .from("workouts")
        .update({
          trainer_id: authUserId,
          athlete_id: targetAthleteId,
          name: workoutName,
          content: payload.content,
        })
        .eq("id", existingId)
        .eq("trainer_id", authUserId),
      10000,
      `UPDATE public.workouts (${workoutName})`
    );

    if (updateErr) {
      console.error(
        "[LPS Sync Push Error] Falha no UPDATE de public.workouts:",
        updateErr
      );
      throw updateErr;
    }
    return;
  }

  const insertBody: Record<string, unknown> = {
    trainer_id: authUserId,
    athlete_id: targetAthleteId,
    name: workoutName,
    content: payload.content,
  };
  if (existingId && !payload.createNewCopy) {
    insertBody.id = existingId;
  }

  const { error: upsertErr } = await withSyncTimeout(
    supabase.from("workouts").upsert(insertBody, { onConflict: "id" }),
    10000,
    `UPSERT public.workouts (${workoutName})`
  );

  if (upsertErr) {
    console.error(
      "[LPS Sync Push Error] Falha no UPSERT de public.workouts:",
      upsertErr
    );
    throw upsertErr;
  }
}

function base64DataUrlToBlob(dataUrl: string): {
  blob: Blob;
  mimeType: string;
  ext: string;
} | null {
  try {
    const [header, base64Data] = dataUrl.split(",");
    if (!header || !base64Data || !header.includes(";base64")) return null;
    const mimeMatch = header.match(/data:([^;,]+)/);
    const mimeType = mimeMatch?.[1] || "image/jpeg";
    const binary = atob(base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const ext = mimeType.includes("png")
      ? "png"
      : mimeType.includes("webp")
        ? "webp"
        : "jpg";
    return {
      blob: new Blob([bytes], { type: mimeType }),
      mimeType,
      ext,
    };
  } catch {
    return null;
  }
}

async function flushSingleAppointmentMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation,
  authUserId: string
): Promise<void> {
  if (!supabase) return;
  const snap = item.appointmentSnapshot;
  const appointmentId = item.appointmentId || snap?.id;
  if (!appointmentId) return;

  if (item.mutationType === "appointment_delete") {
    const { error } = await withSyncTimeout(
      supabase
        .from("appointments")
        .delete()
        .eq("id", appointmentId)
        .eq("trainer_id", authUserId),
      10000,
      `DELETE public.appointments (${appointmentId})`
    );
    if (error) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no DELETE public.appointments (${appointmentId}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
    return;
  }

  if (item.mutationType === "appointment_upsert") {
    if (!snap) return;

    const safeAthleteId =
      !snap.is_block && snap.athlete_id && SYNC_UUID_REGEX.test(snap.athlete_id)
        ? snap.athlete_id
        : null;

    if (!snap.is_block && !safeAthleteId) {
      const err = new Error(
        `athlete_id "${snap.athlete_id ?? ""}" inválido para agendamento em public.appointments.`
      );
      console.error("[LPS Sync Push Error]", err);
      throw err;
    }

    const safeRecurrenceGroupId =
      snap.recurrence_group_id && SYNC_UUID_REGEX.test(snap.recurrence_group_id)
        ? snap.recurrence_group_id
        : null;

    const payload: Record<string, unknown> = {
      id: snap.id,
      trainer_id: authUserId,
      athlete_id: safeAthleteId,
      title: snap.title ?? null,
      is_block: Boolean(snap.is_block),
      appointment_date: snap.appointment_date.slice(0, 10),
      start_time: snap.start_time,
      end_time: snap.end_time,
      modality: snap.modality === "online" ? "online" : "presencial",
      status: snap.status || "scheduled",
      recurrence_group_id: safeRecurrenceGroupId,
      recurrence_days: Array.isArray(snap.recurrence_days)
        ? snap.recurrence_days
        : null,
      notes: snap.notes ?? null,
      updated_at: snap.updated_at || new Date().toISOString(),
    };

    const { error } = await withSyncTimeout(
      supabase.from("appointments").upsert(payload, { onConflict: "id" }),
      10000,
      `UPSERT public.appointments (${snap.appointment_date} ${snap.start_time})`
    );

    if (error) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no UPSERT public.appointments (${snap.id}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
  }
}

async function flushSingleCheckinMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation,
  authUserId: string
): Promise<void> {
  if (!supabase) return;
  const snap = item.checkinSnapshot;
  const checkinId = item.checkinId || snap?.id;
  if (!checkinId) return;

  if (item.mutationType === "checkin_delete") {
    const { error } = await withSyncTimeout(
      supabase
        .from("training_checkins")
        .delete()
        .eq("id", checkinId)
        .eq("trainer_id", authUserId),
      10000,
      `DELETE public.training_checkins (${checkinId})`
    );
    if (error) {
      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no DELETE public.training_checkins (${checkinId}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
    return;
  }

  if (item.mutationType === "checkin_upsert") {
    if (!snap) return;

    if (!SYNC_UUID_REGEX.test(snap.athlete_id)) {
      const err = new Error(
        `athlete_id "${snap.athlete_id}" não é um UUID válido para public.training_checkins.`
      );
      console.error("[LPS Sync Push Error]", err);
      throw err;
    }

    let resolvedPhotoUrl = snap.photo_url ?? null;

    // Se a foto foi registada offline como Data URI, envia agora para checkins/ no Supabase Storage
    if (resolvedPhotoUrl && resolvedPhotoUrl.startsWith("data:image/")) {
      const converted = base64DataUrlToBlob(resolvedPhotoUrl);
      if (converted) {
        const storagePath = `checkins/${authUserId}/${snap.id}/photo-${Date.now()}.${converted.ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("exercise-media")
          .upload(storagePath, converted.blob, {
            upsert: true,
            contentType: converted.mimeType,
            cacheControl: "31536000",
          });

        if (!uploadErr) {
          const { data: pubData } = supabase.storage
            .from("exercise-media")
            .getPublicUrl(storagePath);
          if (pubData?.publicUrl) {
            resolvedPhotoUrl = pubData.publicUrl;
            await lpsOfflineDb.mediaCache
              .put({
                exerciseId: `checkin-${snap.id}`,
                remoteUrl: resolvedPhotoUrl,
                blobDataUrl: snap.photo_url as string,
                mimeType: converted.mimeType,
                updatedAt: Date.now(),
              })
              .catch(() => {});
            await lpsOfflineDb.trainingCheckins
              .update(snap.id, { photo_url: resolvedPhotoUrl })
              .catch(() => {});
          }
        }
      }
    }

    const safeAppointmentId =
      snap.appointment_id && SYNC_UUID_REGEX.test(snap.appointment_id)
        ? snap.appointment_id
        : null;
    const safeWorkoutId =
      snap.workout_id && SYNC_UUID_REGEX.test(snap.workout_id)
        ? snap.workout_id
        : null;

    const payload: Record<string, unknown> = {
      id: snap.id,
      trainer_id: authUserId,
      athlete_id: snap.athlete_id,
      appointment_id: safeAppointmentId,
      workout_id: safeWorkoutId,
      checkin_date: snap.checkin_date.slice(0, 10),
      session_type: snap.session_type === "solo" ? "solo" : "with_trainer",
      photo_url: resolvedPhotoUrl,
      notes: snap.notes ?? null,
      updated_at: snap.updated_at || new Date().toISOString(),
    };

    const { error } = await withSyncTimeout(
      supabase.from("training_checkins").upsert(payload, { onConflict: "id" }),
      10000,
      `UPSERT public.training_checkins (${snap.checkin_date})`
    );

    if (error) {
      // Se o appointment_id referenciado foi excluído remotamente (violação FK 23503), regrava sem appointment_id (set null)
      if (error.code === "23503" && safeAppointmentId) {
        const retryPayload = { ...payload, appointment_id: null };
        const { error: retryErr } = await withSyncTimeout(
          supabase
            .from("training_checkins")
            .upsert(retryPayload, { onConflict: "id" }),
          10000,
          `UPSERT (sem appointment_id) public.training_checkins`
        );
        if (!retryErr) {
          return;
        }
        console.error(
          "[LPS Sync Push Error] Falha no retry de public.training_checkins:",
          retryErr
        );
        throw retryErr;
      }

      console.error(
        `[LPS Sync Push Error] Falha completa do Supabase no UPSERT public.training_checkins (${snap.id}):`,
        {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        }
      );
      throw error;
    }
  }
}

async function flushSingleProfileMutation(
  supabase: ReturnType<typeof createClient>,
  item: OfflineSyncMutation
): Promise<void> {
  if (!supabase) return;
  const snap = item.profileSnapshot;
  if (!snap) return;

  const sessionRes = await withSyncTimeout(
    supabase.auth.getSession(),
    4000,
    "Validar auth.uid() para trainer_profiles"
  ).catch(() => null);

  const authUserId = sessionRes?.data?.session?.user?.id ?? null;
  const effectiveUserId = authUserId
    ? authUserId
    : SYNC_UUID_REGEX.test(snap.user_id)
      ? snap.user_id
      : "";

  if (!effectiveUserId || !SYNC_UUID_REGEX.test(effectiveUserId)) {
    throw new Error(
      "Sessão autenticada necessária para sincronizar trainer_profiles com RLS estrito."
    );
  }

  let resolvedAvatarUrl = snap.avatar_url ?? null;

  // Se o avatar foi guardado offline como Data URI, envia agora para avatars/ no Supabase Storage
  if (resolvedAvatarUrl && resolvedAvatarUrl.startsWith("data:image/")) {
    const converted = base64DataUrlToBlob(resolvedAvatarUrl);
    if (converted) {
      const storagePath = `avatars/${effectiveUserId}/avatar-${Date.now()}.${converted.ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("exercise-media")
        .upload(storagePath, converted.blob, {
          upsert: true,
          contentType: converted.mimeType,
          cacheControl: "31536000",
        });

      if (!uploadErr) {
        const { data: pubData } = supabase.storage
          .from("exercise-media")
          .getPublicUrl(storagePath);
        if (pubData?.publicUrl) {
          resolvedAvatarUrl = pubData.publicUrl;
          await lpsOfflineDb.mediaCache
            .put({
              exerciseId: `avatar-${effectiveUserId}`,
              remoteUrl: resolvedAvatarUrl,
              blobDataUrl: snap.avatar_url as string,
              mimeType: converted.mimeType,
              updatedAt: Date.now(),
            })
            .catch(() => {});
        }
      }
    }
  }

  const nowIso = snap.updated_at || new Date().toISOString();
  const payload: Record<string, unknown> = {
    user_id: effectiveUserId,
    full_name: snap.full_name ?? null,
    brand_name: snap.brand_name || "LPS Personal",
    avatar_url: resolvedAvatarUrl,
    cref: snap.cref ?? null,
    bio: snap.bio ?? null,
    whatsapp: snap.whatsapp ?? null,
    instagram: snap.instagram ?? null,
    default_rest_seconds: Number(snap.default_rest_seconds) || 60,
    load_step_kg: Number(snap.load_step_kg) || 2.0,
    default_session_minutes: Number(snap.default_session_minutes) || 60,
    default_hourly_rate:
      snap.default_hourly_rate !== null &&
      snap.default_hourly_rate !== undefined &&
      Number.isFinite(Number(snap.default_hourly_rate))
        ? Number(snap.default_hourly_rate)
        : null,
    inactive_alert_days: Number(snap.inactive_alert_days) || 5,
    whatsapp_confirm_template:
      snap.whatsapp_confirm_template ||
      "Fala {nome}, confirmado nosso treino hoje às {hora}?",
    whatsapp_reengage_template:
      snap.whatsapp_reengage_template ||
      "Fala {nome}, tudo certo? Vi que faz uns dias sem treino por aqui, bora retomar?",
    updated_at: nowIso,
  };

  const { error } = await withSyncTimeout(
    supabase
      .from("trainer_profiles")
      .upsert(payload, { onConflict: "user_id" }),
    10000,
    `UPSERT public.trainer_profiles (${effectiveUserId})`
  );

  if (error) {
    console.error(
      `[LPS Sync Push Error] Falha do Supabase no UPSERT public.trainer_profiles (${effectiveUserId}):`,
      {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      }
    );
    throw error;
  }

  // Reconcilia chave local caso o perfil tenha sido editado inicialmente como offline-trainer
  if (snap.user_id !== effectiveUserId) {
    await lpsOfflineDb.trainerProfiles.delete(snap.user_id).catch(() => {});
  }
  await lpsOfflineDb.trainerProfiles
    .put({
      ...snap,
      user_id: effectiveUserId,
      avatar_url: resolvedAvatarUrl,
      updated_at: nowIso,
      updatedAt: Date.now(),
    })
    .catch(() => {});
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

    // Validação obrigatória de sessão autenticada antes de enviar qualquer mutação (evita loop 401/403 sob RLS estrito)
    const sessionRes = await withSyncTimeout(
      supabase.auth.getSession(),
      3000,
      "Leitura rápida de sessão Supabase"
    ).catch(() => null);

    const authUserId = sessionRes?.data?.session?.user?.id ?? null;
    if (!authUserId || !SYNC_UUID_REGEX.test(authUserId)) {
      return {
        flushedCount: 0,
        remainingCount: initialCount,
        error: null,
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
        if (item.mutationType.startsWith("athlete_")) {
          await flushSingleAthleteMutation(supabase, item, authUserId);
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        if (item.mutationType.startsWith("exercise_log_")) {
          await flushSingleExerciseLogMutation(supabase, item, authUserId);
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        if (item.mutationType === "workout_upsert") {
          await flushSingleWorkoutPrescriptionMutation(
            supabase,
            item,
            authUserId
          );
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        if (item.mutationType.startsWith("appointment_")) {
          await flushSingleAppointmentMutation(supabase, item, authUserId);
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        if (item.mutationType.startsWith("checkin_")) {
          await flushSingleCheckinMutation(supabase, item, authUserId);
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        if (item.mutationType === "profile_upsert") {
          await flushSingleProfileMutation(supabase, item);
          await lpsOfflineDb.syncQueue.delete(item.id);
          flushedCount += 1;
          continue;
        }

        const ex = item.exerciseSnapshot;
        if (!ex) {
          await lpsOfflineDb.syncQueue.delete(item.id);
          continue;
        }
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
            .eq("id", ex.id)
            .eq("trainer_id", authUserId),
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

        const athleteId = item.athleteId || item.workoutSnapshot?.athlete_id;
        if (!athleteId) {
          if (savedInPostgresTable || requiresFallbackConfirmation) {
            confirmedItems.push(item);
          }
          continue;
        }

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
            item.workoutSnapshot ?? {
              id: item.workoutId ?? "wk-fallback",
              athlete_id: athleteId,
              trainer_id: "",
              title: "Ficha de Treino",
              status: "ativo",
              created_at: new Date().toISOString(),
            },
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
          `[LPS Sync Error] Falha completa ao sincronizar item ${item.id} (${item.mutationType}) com o Supabase. Item mantido na fila offline:`,
          itemErr
        );
        const resolvedErr =
          itemErr instanceof Error
            ? itemErr.message
            : typeof itemErr === "object" &&
                itemErr !== null &&
                "message" in itemErr &&
                typeof (itemErr as { message?: unknown }).message === "string"
              ? String((itemErr as { message: string }).message)
              : "Erro inesperado ao comunicar com o Supabase.";
        lastErrorMessage = resolvedErr;
        await lpsOfflineDb.syncQueue
          .update(item.id, { lastError: resolvedErr })
          .catch(() => {});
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
        if (confirmed.exerciseId) {
          await lpsOfflineDb.exercises.update(confirmed.exerciseId, {
            dirty: false,
            updatedAt: Date.now(),
          });
        }
        await lpsOfflineDb.syncQueue.delete(confirmed.id);
        flushedCount += 1;
      }
    }

    const remainingCount = await lpsOfflineDb.syncQueue.count();
    if (flushedCount > 0 || remainingCount === 0) {
      await recordLastSyncTimestamp();
    }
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
