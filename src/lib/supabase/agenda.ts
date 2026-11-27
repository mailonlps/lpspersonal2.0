import {
  enqueueOfflineAppointmentMutation,
  enqueueOfflineCheckinMutation,
  flushOfflineQueueToSupabase,
  getOfflineAppointments,
  getOfflineExerciseLogs,
  getOfflineTrainingCheckins,
  lpsOfflineDb,
  type OfflineAppointmentRecord,
  type OfflineExerciseLogRecord,
  type OfflineTrainingCheckinRecord,
} from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import { getLocalIsoDate } from "@/lib/supabase/exercise-logs";
import {
  getActiveSupabaseSessionUserId,
  getCachedTrainerUserId,
} from "@/lib/supabase/offline-auth";
import type {
  AppointmentModality,
  AppointmentRecord,
  AppointmentStatus,
  CheckinSessionType,
  ExerciseLogRecord,
  TrainingCheckinRecord,
} from "@/types/lps";

export const AGENDA_UPDATED_EVENT = "lps:agenda-updated";

const APPOINTMENT_SELECT =
  "id, trainer_id, athlete_id, title, is_block, appointment_date, start_time, end_time, modality, status, recurrence_group_id, recurrence_days, notes, created_at, updated_at";

const CHECKIN_SELECT =
  "id, trainer_id, athlete_id, appointment_id, workout_id, checkin_date, session_type, photo_url, notes, created_at, updated_at";

const REMOTE_COOLDOWN_MS = 10000;

let inFlightAppointmentsPromise: Promise<AppointmentRecord[]> | null = null;
let lastAppointmentsFetchTs = 0;
let inMemoryAppointmentsCache: AppointmentRecord[] | null = null;

let inFlightCheckinsPromise: Promise<TrainingCheckinRecord[]> | null = null;
let lastCheckinsFetchTs = 0;
let inMemoryCheckinsCache: TrainingCheckinRecord[] | null = null;

let inFlightGlobalLogsPromise: Promise<ExerciseLogRecord[]> | null = null;
let lastGlobalLogsFetchTs = 0;

export interface CreateAppointmentInput {
  is_block: boolean;
  athlete_id?: string | null;
  title?: string | null;
  appointment_date: string;
  start_time: string;
  end_time: string;
  modality?: AppointmentModality;
  notes?: string | null;
  use_recurrence?: boolean;
  recurrence_days?: number[];
}

export interface UpdateAppointmentPatch {
  athlete_id?: string | null;
  title?: string | null;
  is_block?: boolean;
  appointment_date?: string;
  start_time?: string;
  end_time?: string;
  modality?: AppointmentModality;
  status?: AppointmentStatus;
  notes?: string | null;
}

export interface UpsertCheckinInput {
  editingCheckinId?: string;
  athlete_id: string;
  appointment_id?: string | null;
  workout_id?: string | null;
  checkin_date: string;
  session_type: CheckinSessionType;
  photo_url?: string | null;
  notes?: string | null;
}

export function notifyAgendaUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AGENDA_UPDATED_EVENT));
}

export function buildWhatsAppMessageUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  const normalized =
    digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function getFirstName(fullName?: string | null): string {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) return "Atleta";
  return trimmed.split(/\s+/)[0] || trimmed;
}

export function parseIsoToLocalDate(isoDate: string): Date {
  const clean = (isoDate || getLocalIsoDate()).slice(0, 10);
  const [y, m, d] = clean.split("-").map((part) => Number(part));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const dt = parseIsoToLocalDate(isoDate);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalIsoDate(dt);
}

export function diffDaysBetweenIsoDates(
  olderIso: string,
  newerIso: string
): number {
  const d1 = parseIsoToLocalDate(olderIso);
  const d2 = parseIsoToLocalDate(newerIso);
  d1.setHours(0, 0, 0, 0);
  d2.setHours(0, 0, 0, 0);
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((d2.getTime() - d1.getTime()) / msPerDay);
}

/**
 * Retorna as 7 datas (Seg -> Dom) da semana correspondente a referenceIsoDate.
 */
export function getWeekDatesMondayToSunday(referenceIsoDate: string): string[] {
  const ref = parseIsoToLocalDate(referenceIsoDate);
  const jsDay = ref.getDay(); // 0 = Dom, 1 = Seg ... 6 = Sab
  const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const mondayIso = addDaysToIsoDate(referenceIsoDate, offsetToMonday);
  return Array.from({ length: 7 }, (_, idx) =>
    addDaysToIsoDate(mondayIso, idx)
  );
}

/**
 * Gera todas as datas das próximas 4 semanas (28 dias a partir de startDateIso)
 * que coincidam com os dias da semana selecionados (0=Dom .. 6=Sáb).
 */
export function generateRecurrenceDates4Weeks(
  startDateIso: string,
  recurrenceDays: number[]
): string[] {
  const validDays = Array.from(
    new Set(recurrenceDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  );
  if (validDays.length === 0) {
    return [startDateIso.slice(0, 10)];
  }

  const daySet = new Set(validDays);
  const generated: string[] = [];

  for (let offset = 0; offset < 28; offset += 1) {
    const candidateIso = addDaysToIsoDate(startDateIso, offset);
    const candidateWeekday = parseIsoToLocalDate(candidateIso).getDay();
    if (daySet.has(candidateWeekday)) {
      generated.push(candidateIso);
    }
  }

  return generated.length > 0 ? generated : [startDateIso.slice(0, 10)];
}

export function deduplicateAndSortAppointments(
  list: AppointmentRecord[]
): AppointmentRecord[] {
  const map = new Map<string, AppointmentRecord>();
  for (const item of list) {
    if (!item || !item.id) continue;
    map.set(item.id, {
      ...item,
      appointment_date: item.appointment_date.slice(0, 10),
    });
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = a.appointment_date.localeCompare(b.appointment_date);
    if (dateCmp !== 0) return dateCmp;
    const timeCmp = a.start_time.localeCompare(b.start_time);
    if (timeCmp !== 0) return timeCmp;
    return a.id.localeCompare(b.id);
  });
}

export function deduplicateAndSortCheckins(
  list: TrainingCheckinRecord[]
): TrainingCheckinRecord[] {
  const map = new Map<string, TrainingCheckinRecord>();
  for (const item of list) {
    if (!item || !item.id) continue;
    map.set(item.id, {
      ...item,
      checkin_date: item.checkin_date.slice(0, 10),
    });
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = b.checkin_date.localeCompare(a.checkin_date);
    if (dateCmp !== 0) return dateCmp;
    return (b.updated_at || "").localeCompare(a.updated_at || "");
  });
}

function mapRowToAppointment(row: Record<string, unknown>): AppointmentRecord {
  const nowIso = new Date().toISOString();
  const rawStatus = String(row.status ?? "scheduled");
  const status: AppointmentStatus =
    rawStatus === "completed" ||
    rawStatus === "missed" ||
    rawStatus === "rescheduled"
      ? rawStatus
      : "scheduled";

  const rawDays = row.recurrence_days;
  const recurrenceDays = Array.isArray(rawDays)
    ? rawDays.map((d) => Number(d)).filter((n) => Number.isInteger(n))
    : null;

  return {
    id: String(row.id),
    trainer_id: row.trainer_id ? String(row.trainer_id) : undefined,
    athlete_id: row.athlete_id ? String(row.athlete_id) : null,
    title: row.title ? String(row.title) : null,
    is_block: Boolean(row.is_block),
    appointment_date: String(row.appointment_date ?? getLocalIsoDate()).slice(
      0,
      10
    ),
    start_time: String(row.start_time ?? "08:00").slice(0, 5),
    end_time: String(row.end_time ?? "09:00").slice(0, 5),
    modality: row.modality === "online" ? "online" : "presencial",
    status,
    recurrence_group_id: row.recurrence_group_id
      ? String(row.recurrence_group_id)
      : null,
    recurrence_days: recurrenceDays,
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at ?? nowIso),
    updated_at: String(row.updated_at ?? nowIso),
  };
}

function mapRowToCheckin(row: Record<string, unknown>): TrainingCheckinRecord {
  const nowIso = new Date().toISOString();
  return {
    id: String(row.id),
    trainer_id: row.trainer_id ? String(row.trainer_id) : undefined,
    athlete_id: String(row.athlete_id),
    appointment_id: row.appointment_id ? String(row.appointment_id) : null,
    workout_id: row.workout_id ? String(row.workout_id) : null,
    checkin_date: String(row.checkin_date ?? getLocalIsoDate()).slice(0, 10),
    session_type: row.session_type === "solo" ? "solo" : "with_trainer",
    photo_url: row.photo_url ? String(row.photo_url) : null,
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at ?? nowIso),
    updated_at: String(row.updated_at ?? nowIso),
  };
}

/**
 * Pull reconciliado de public.appointments (trava de concorrência + cooldown 10s + expurgo de exclusões remotas).
 */
export async function fetchAppointmentsFromSupabase(options?: {
  forceRefresh?: boolean;
}): Promise<AppointmentRecord[]> {
  if (inFlightAppointmentsPromise) {
    return inFlightAppointmentsPromise;
  }

  const now = Date.now();
  if (
    !options?.forceRefresh &&
    inMemoryAppointmentsCache &&
    now - lastAppointmentsFetchTs < REMOTE_COOLDOWN_MS
  ) {
    return inMemoryAppointmentsCache;
  }

  inFlightAppointmentsPromise = (async () => {
    try {
      const localList = deduplicateAndSortAppointments(
        await getOfflineAppointments()
      );

      const supabase = createClient();
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : Boolean(supabase);

      if (!supabase || !isOnline) {
        inMemoryAppointmentsCache = localList;
        return localList;
      }

      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (!authUserId) {
        inMemoryAppointmentsCache = localList;
        return localList;
      }

      const { data: rows, error } = await supabase
        .from("appointments")
        .select(APPOINTMENT_SELECT)
        .order("appointment_date", { ascending: true })
        .order("start_time", { ascending: true });

      if (error) {
        console.error(
          "[LPS Agenda] Erro no GET /rest/v1/appointments:",
          {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          }
        );
        inMemoryAppointmentsCache = localList;
        return localList;
      }

      const rawRows = Array.isArray(rows)
        ? (rows as Record<string, unknown>[])
        : [];
      const remoteMap = new Map<string, AppointmentRecord>();
      for (const r of rawRows) {
        const mapped = mapRowToAppointment(r);
        remoteMap.set(mapped.id, mapped);
      }

      const pendingItems = await lpsOfflineDb.syncQueue
        .toArray()
        .catch(() => []);
      const pendingUpserts = new Map<string, AppointmentRecord>();
      const pendingDeletes = new Set<string>();

      for (const item of pendingItems) {
        if (!item.mutationType.startsWith("appointment_")) continue;
        const id = item.appointmentId || item.appointmentSnapshot?.id;
        if (!id) continue;
        if (item.mutationType === "appointment_upsert" && item.appointmentSnapshot) {
          pendingUpserts.set(id, item.appointmentSnapshot);
        } else if (item.mutationType === "appointment_delete") {
          pendingDeletes.add(id);
        }
      }

      const storedLocal = await lpsOfflineDb.appointments
        .toArray()
        .catch(() => []);
      const idsToPurge = storedLocal
        .filter((s) => !remoteMap.has(s.id) && !pendingUpserts.has(s.id))
        .map((s) => s.id);

      if (idsToPurge.length > 0) {
        await lpsOfflineDb.appointments.bulkDelete(idsToPurge).catch((err) => {
          console.error("[LPS Agenda] Erro ao reconciliar exclusões:", err);
        });
      }

      const combined: AppointmentRecord[] = [];

      Array.from(remoteMap.entries()).forEach(([id, remoteRec]) => {
        if (pendingDeletes.has(id)) return;
        const pendingLocal = pendingUpserts.get(id);
        combined.push(pendingLocal ?? remoteRec);
      });

      Array.from(pendingUpserts.entries()).forEach(([id, pendingRec]) => {
        if (!remoteMap.has(id)) {
          combined.push(pendingRec);
        }
      });

      const reconciled = deduplicateAndSortAppointments(combined);

      if (reconciled.length > 0) {
        const ts = Date.now();
        const toPut: OfflineAppointmentRecord[] = reconciled.map((r) => ({
          ...r,
          updatedAt: ts,
        }));
        await lpsOfflineDb.appointments.bulkPut(toPut).catch((err) => {
          console.error("[LPS Agenda] Erro ao atualizar cache Dexie:", err);
        });
      }

      lastAppointmentsFetchTs = Date.now();
      inMemoryAppointmentsCache = reconciled;
      return reconciled;
    } catch (err) {
      console.error("[LPS Agenda] Exceção ao sincronizar agendamentos:", err);
      const fallback = deduplicateAndSortAppointments(
        await getOfflineAppointments()
      );
      inMemoryAppointmentsCache = fallback;
      return fallback;
    } finally {
      inFlightAppointmentsPromise = null;
    }
  })();

  return inFlightAppointmentsPromise;
}

/**
 * Pull reconciliado de public.training_checkins.
 */
export async function fetchTrainingCheckinsFromSupabase(options?: {
  forceRefresh?: boolean;
}): Promise<TrainingCheckinRecord[]> {
  if (inFlightCheckinsPromise) {
    return inFlightCheckinsPromise;
  }

  const now = Date.now();
  if (
    !options?.forceRefresh &&
    inMemoryCheckinsCache &&
    now - lastCheckinsFetchTs < REMOTE_COOLDOWN_MS
  ) {
    return inMemoryCheckinsCache;
  }

  inFlightCheckinsPromise = (async () => {
    try {
      const localList = deduplicateAndSortCheckins(
        await getOfflineTrainingCheckins()
      );

      const supabase = createClient();
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : Boolean(supabase);

      if (!supabase || !isOnline) {
        inMemoryCheckinsCache = localList;
        return localList;
      }

      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (!authUserId) {
        inMemoryCheckinsCache = localList;
        return localList;
      }

      const { data: rows, error } = await supabase
        .from("training_checkins")
        .select(CHECKIN_SELECT)
        .order("checkin_date", { ascending: false })
        .order("updated_at", { ascending: false });

      if (error) {
        console.error(
          "[LPS Agenda] Erro no GET /rest/v1/training_checkins:",
          {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          }
        );
        inMemoryCheckinsCache = localList;
        return localList;
      }

      const rawRows = Array.isArray(rows)
        ? (rows as Record<string, unknown>[])
        : [];
      const remoteMap = new Map<string, TrainingCheckinRecord>();
      for (const r of rawRows) {
        const mapped = mapRowToCheckin(r);
        remoteMap.set(mapped.id, mapped);
      }

      const pendingItems = await lpsOfflineDb.syncQueue
        .toArray()
        .catch(() => []);
      const pendingUpserts = new Map<string, TrainingCheckinRecord>();
      const pendingDeletes = new Set<string>();

      for (const item of pendingItems) {
        if (!item.mutationType.startsWith("checkin_")) continue;
        const id = item.checkinId || item.checkinSnapshot?.id;
        if (!id) continue;
        if (item.mutationType === "checkin_upsert" && item.checkinSnapshot) {
          pendingUpserts.set(id, item.checkinSnapshot);
        } else if (item.mutationType === "checkin_delete") {
          pendingDeletes.add(id);
        }
      }

      const storedLocal = await lpsOfflineDb.trainingCheckins
        .toArray()
        .catch(() => []);
      const idsToPurge = storedLocal
        .filter((s) => !remoteMap.has(s.id) && !pendingUpserts.has(s.id))
        .map((s) => s.id);

      if (idsToPurge.length > 0) {
        await lpsOfflineDb.trainingCheckins
          .bulkDelete(idsToPurge)
          .catch((err) => {
            console.error(
              "[LPS Agenda] Erro ao reconciliar exclusões de check-ins:",
              err
            );
          });
      }

      const combined: TrainingCheckinRecord[] = [];

      Array.from(remoteMap.entries()).forEach(([id, remoteRec]) => {
        if (pendingDeletes.has(id)) return;
        const pendingLocal = pendingUpserts.get(id);
        combined.push(pendingLocal ?? remoteRec);
      });

      Array.from(pendingUpserts.entries()).forEach(([id, pendingRec]) => {
        if (!remoteMap.has(id)) {
          combined.push(pendingRec);
        }
      });

      const reconciled = deduplicateAndSortCheckins(combined);

      if (reconciled.length > 0) {
        const ts = Date.now();
        const toPut: OfflineTrainingCheckinRecord[] = reconciled.map((r) => ({
          ...r,
          updatedAt: ts,
        }));
        await lpsOfflineDb.trainingCheckins.bulkPut(toPut).catch((err) => {
          console.error(
            "[LPS Agenda] Erro ao atualizar check-ins no Dexie:",
            err
          );
        });
      }

      lastCheckinsFetchTs = Date.now();
      inMemoryCheckinsCache = reconciled;
      return reconciled;
    } catch (err) {
      console.error("[LPS Agenda] Exceção ao sincronizar check-ins:", err);
      const fallback = deduplicateAndSortCheckins(
        await getOfflineTrainingCheckins()
      );
      inMemoryCheckinsCache = fallback;
      return fallback;
    } finally {
      inFlightCheckinsPromise = null;
    }
  })();

  return inFlightCheckinsPromise;
}

/**
 * Sincroniza uma visão consolidada de public.exercise_logs para o Radar de Alunos "Sumidos"
 * e para o resumo de cargas por data na aba Frequência.
 */
export async function fetchGlobalExerciseLogsForAgenda(options?: {
  forceRefresh?: boolean;
}): Promise<ExerciseLogRecord[]> {
  if (inFlightGlobalLogsPromise) {
    return inFlightGlobalLogsPromise;
  }

  const now = Date.now();
  if (!options?.forceRefresh && now - lastGlobalLogsFetchTs < REMOTE_COOLDOWN_MS) {
    return getOfflineExerciseLogs();
  }

  inFlightGlobalLogsPromise = (async () => {
    try {
      const localLogs = await getOfflineExerciseLogs();
      const supabase = createClient();
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : Boolean(supabase);

      if (!supabase || !isOnline) {
        return localLogs;
      }

      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (!authUserId) {
        return localLogs;
      }

      const { data: rows, error } = await supabase
        .from("exercise_logs")
        .select(
          "id, trainer_id, athlete_id, workout_id, exercise_id, exercise_name, load_kg, sets, reps, volume_kg, performed_date, notes, created_at, updated_at"
        )
        .order("performed_date", { ascending: false })
        .limit(500);

      if (error) {
        console.error(
          "[LPS Agenda] Erro ao sincronizar exercise_logs para frequência:",
          error
        );
        return localLogs;
      }

      const rawRows = Array.isArray(rows)
        ? (rows as Record<string, unknown>[])
        : [];

      const pendingQueue = await lpsOfflineDb.syncQueue
        .toArray()
        .catch(() => []);
      const pendingKeys = new Set<string>();
      for (const item of pendingQueue) {
        if (item.mutationType.startsWith("exercise_log_") && item.exerciseLogSnapshot) {
          const s = item.exerciseLogSnapshot;
          pendingKeys.add(`${s.athlete_id}::${s.exercise_name.trim()}::${s.performed_date}`);
        }
      }

      const toPut: OfflineExerciseLogRecord[] = [];
      const ts = Date.now();
      for (const r of rawRows) {
        const athleteId = String(r.athlete_id ?? "");
        const exName = String(r.exercise_name ?? "").trim();
        const perfDate = String(r.performed_date ?? "").slice(0, 10);
        if (!athleteId || !exName || !perfDate) continue;
        if (pendingKeys.has(`${athleteId}::${exName}::${perfDate}`)) continue;

        toPut.push({
          id: String(r.id),
          athlete_id: athleteId,
          workout_id: r.workout_id ? String(r.workout_id) : null,
          exercise_id: r.exercise_id ? String(r.exercise_id) : null,
          exercise_name: exName,
          load_kg: Number(r.load_kg ?? 0),
          sets: Math.max(1, Math.round(Number(r.sets ?? 1))),
          reps: String(r.reps ?? "8-10"),
          volume_kg: Number(r.volume_kg ?? 0),
          performed_date: perfDate,
          notes: r.notes ? String(r.notes) : null,
          created_at: String(r.created_at ?? new Date().toISOString()),
          updated_at: String(r.updated_at ?? new Date().toISOString()),
          updatedAt: ts,
        });
      }

      if (toPut.length > 0) {
        await lpsOfflineDb.exerciseLogs.bulkPut(toPut).catch(() => {});
      }

      lastGlobalLogsFetchTs = Date.now();
      return getOfflineExerciseLogs();
    } catch {
      return getOfflineExerciseLogs();
    } finally {
      inFlightGlobalLogsPromise = null;
    }
  })();

  return inFlightGlobalLogsPromise;
}

/**
 * Cria 1 agendamento/bloqueio ou até 4 semanas de recorrência fixa (Offline-First).
 */
export async function createAppointmentsOfflineFirst(
  input: CreateAppointmentInput
): Promise<{ data: AppointmentRecord[]; error: string | null }> {
  try {
    const isBlock = Boolean(input.is_block);
    const cleanAthleteId = isBlock ? null : (input.athlete_id ?? "").trim();

    if (!isBlock && !cleanAthleteId) {
      return {
        data: [],
        error: "Selecione um aluno para criar o agendamento.",
      };
    }

    const cleanTitle = isBlock
      ? (input.title ?? "").trim() || "Bloqueio de Horário"
      : (input.title ?? "").trim() || null;

    const startTime = (input.start_time || "08:00").slice(0, 5);
    const endTime = (input.end_time || "09:00").slice(0, 5);

    if (endTime <= startTime) {
      return {
        data: [],
        error: "O horário de término deve ser posterior ao horário de início.",
      };
    }

    const useRecurrence =
      Boolean(input.use_recurrence) &&
      Array.isArray(input.recurrence_days) &&
      input.recurrence_days.length > 0;

    const targetDates = useRecurrence
      ? generateRecurrenceDates4Weeks(
          input.appointment_date,
          input.recurrence_days ?? []
        )
      : [input.appointment_date.slice(0, 10)];

    const recurrenceGroupId = useRecurrence
      ? typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `rec-${Date.now()}`
      : null;

    const nowIso = new Date().toISOString();
    const cachedTrainerId = getCachedTrainerUserId() || undefined;
    const createdRecords: AppointmentRecord[] = [];

    for (let i = 0; i < targetDates.length; i += 1) {
      const dateStr = targetDates[i];
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `apt-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;

      const record: AppointmentRecord = {
        id,
        trainer_id: cachedTrainerId,
        athlete_id: cleanAthleteId,
        title: cleanTitle,
        is_block: isBlock,
        appointment_date: dateStr,
        start_time: startTime,
        end_time: endTime,
        modality: input.modality === "online" ? "online" : "presencial",
        status: "scheduled",
        recurrence_group_id: recurrenceGroupId,
        recurrence_days: useRecurrence ? (input.recurrence_days ?? null) : null,
        notes: input.notes?.trim() || null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      createdRecords.push(record);
      await enqueueOfflineAppointmentMutation({
        appointment: record,
        mutationType: "appointment_upsert",
        orderOffsetMs: i,
      });
    }

    inMemoryAppointmentsCache = deduplicateAndSortAppointments(
      await getOfflineAppointments()
    );
    notifyAgendaUpdated();

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Agenda] Falha imediata ao sincronizar novos agendamentos:",
          err
        );
      });
    }

    return { data: createdRecords, error: null };
  } catch (err) {
    console.error("[LPS Agenda] Exceção ao criar agendamento:", err);
    return {
      data: [],
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao salvar agendamento.",
    };
  }
}

/**
 * Atualiza status/dados de um agendamento.
 * Se status === 'completed' para um aluno, cria automaticamente (sem duplicar na data)
 * um registo em trainingCheckins com session_type: 'with_trainer'.
 */
export async function updateAppointmentOfflineFirst(
  appointmentId: string,
  patch: UpdateAppointmentPatch
): Promise<{
  data: AppointmentRecord | null;
  autoCreatedCheckin: TrainingCheckinRecord | null;
  error: string | null;
}> {
  try {
    const current = await lpsOfflineDb.appointments.get(appointmentId);
    if (!current) {
      return {
        data: null,
        autoCreatedCheckin: null,
        error: "Agendamento não encontrado no banco local.",
      };
    }

    const nextStart = (patch.start_time ?? current.start_time).slice(0, 5);
    const nextEnd = (patch.end_time ?? current.end_time).slice(0, 5);
    if (nextEnd <= nextStart) {
      return {
        data: null,
        autoCreatedCheckin: null,
        error: "O horário de término deve ser posterior ao horário de início.",
      };
    }

    const nowIso = new Date().toISOString();
    const cachedTrainerId =
      current.trainer_id || getCachedTrainerUserId() || undefined;
    const updated: AppointmentRecord = {
      ...current,
      trainer_id: cachedTrainerId,
      athlete_id:
        patch.athlete_id !== undefined ? patch.athlete_id : current.athlete_id,
      title: patch.title !== undefined ? patch.title : current.title,
      is_block:
        patch.is_block !== undefined ? patch.is_block : current.is_block,
      appointment_date: (
        patch.appointment_date ?? current.appointment_date
      ).slice(0, 10),
      start_time: nextStart,
      end_time: nextEnd,
      modality: patch.modality ?? current.modality,
      status: patch.status ?? current.status,
      notes: patch.notes !== undefined ? patch.notes : current.notes,
      updated_at: nowIso,
    };

    await enqueueOfflineAppointmentMutation({
      appointment: updated,
      mutationType: "appointment_upsert",
      orderOffsetMs: 0,
    });

    let autoCreatedCheckin: TrainingCheckinRecord | null = null;

    // Regra Automática: Concluído -> gera check-in 'with_trainer' sem duplicar na data
    if (
      updated.status === "completed" &&
      !updated.is_block &&
      updated.athlete_id
    ) {
      const existingCheckins = await getOfflineTrainingCheckins(
        updated.athlete_id
      );
      const alreadyExistsOnDate = existingCheckins.some(
        (c) =>
          c.appointment_id === updated.id ||
          (c.checkin_date === updated.appointment_date &&
            c.session_type === "with_trainer")
      );

      if (!alreadyExistsOnDate) {
        const checkinId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

        autoCreatedCheckin = {
          id: checkinId,
          trainer_id: cachedTrainerId,
          athlete_id: updated.athlete_id,
          appointment_id: updated.id,
          workout_id: null,
          checkin_date: updated.appointment_date,
          session_type: "with_trainer",
          photo_url: null,
          notes: updated.notes ?? null,
          created_at: nowIso,
          updated_at: nowIso,
        };

        await enqueueOfflineCheckinMutation({
          checkin: autoCreatedCheckin,
          mutationType: "checkin_upsert",
          orderOffsetMs: 5,
        });

        inMemoryCheckinsCache = deduplicateAndSortCheckins(
          await getOfflineTrainingCheckins()
        );
      }
    }

    inMemoryAppointmentsCache = deduplicateAndSortAppointments(
      await getOfflineAppointments()
    );
    notifyAgendaUpdated();

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Agenda] Falha imediata ao sincronizar atualização de agendamento:",
          err
        );
      });
    }

    return { data: updated, autoCreatedCheckin, error: null };
  } catch (err) {
    console.error("[LPS Agenda] Exceção ao atualizar agendamento:", err);
    return {
      data: null,
      autoCreatedCheckin: null,
      error:
        err instanceof Error
          ? err.message
          : "Erro ao atualizar agendamento.",
    };
  }
}

export async function deleteAppointmentOfflineFirst(
  appointment: AppointmentRecord,
  options?: { deleteFutureRecurrence?: boolean }
): Promise<{ error: string | null }> {
  try {
    if (options?.deleteFutureRecurrence && appointment.recurrence_group_id) {
      const allLocal = await getOfflineAppointments();
      const groupTargets = allLocal.filter(
        (item) =>
          item.recurrence_group_id === appointment.recurrence_group_id &&
          item.appointment_date >= appointment.appointment_date
      );
      for (let i = 0; i < groupTargets.length; i += 1) {
        await enqueueOfflineAppointmentMutation({
          appointment: groupTargets[i],
          mutationType: "appointment_delete",
          orderOffsetMs: i,
        });
      }
    } else {
      await enqueueOfflineAppointmentMutation({
        appointment,
        mutationType: "appointment_delete",
      });
    }

    inMemoryAppointmentsCache = deduplicateAndSortAppointments(
      await getOfflineAppointments()
    );
    notifyAgendaUpdated();

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Agenda] Falha imediata ao sincronizar exclusão de agendamento:",
          err
        );
      });
    }

    return { error: null };
  } catch (err) {
    console.error("[LPS Agenda] Erro ao excluir agendamento:", err);
    return {
      error:
        err instanceof Error ? err.message : "Erro ao excluir agendamento.",
    };
  }
}

export async function upsertTrainingCheckinOfflineFirst(
  input: UpsertCheckinInput
): Promise<{ data: TrainingCheckinRecord | null; error: string | null }> {
  try {
    const cleanAthleteId = (input.athlete_id ?? "").trim();
    if (!cleanAthleteId) {
      return { data: null, error: "Selecione um aluno válido para o check-in." };
    }

    const cleanDate = (input.checkin_date || getLocalIsoDate()).slice(0, 10);
    const nowIso = new Date().toISOString();

    let existing: TrainingCheckinRecord | undefined;
    if (input.editingCheckinId) {
      existing = await lpsOfflineDb.trainingCheckins.get(
        input.editingCheckinId
      );
    } else {
      // Evita duplicar check-in do mesmo aluno e mesmo session_type na mesma data se lançado repetidamente
      const sameDayList = await lpsOfflineDb.trainingCheckins
        .where("[athlete_id+checkin_date]")
        .equals([cleanAthleteId, cleanDate])
        .toArray();
      existing = sameDayList.find((c) => c.session_type === input.session_type);
    }

    const id =
      existing?.id ??
      input.editingCheckinId ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

    const record: TrainingCheckinRecord = {
      id,
      trainer_id: existing?.trainer_id || getCachedTrainerUserId() || undefined,
      athlete_id: cleanAthleteId,
      appointment_id:
        input.appointment_id !== undefined
          ? input.appointment_id
          : (existing?.appointment_id ?? null),
      workout_id:
        input.workout_id !== undefined
          ? input.workout_id
          : (existing?.workout_id ?? null),
      checkin_date: cleanDate,
      session_type: input.session_type === "solo" ? "solo" : "with_trainer",
      photo_url:
        input.photo_url !== undefined
          ? input.photo_url
          : (existing?.photo_url ?? null),
      notes:
        input.notes !== undefined
          ? input.notes?.trim() || null
          : (existing?.notes ?? null),
      created_at: existing?.created_at ?? nowIso,
      updated_at: nowIso,
    };

    await enqueueOfflineCheckinMutation({
      checkin: record,
      mutationType: "checkin_upsert",
    });

    inMemoryCheckinsCache = deduplicateAndSortCheckins(
      await getOfflineTrainingCheckins()
    );
    notifyAgendaUpdated();

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Agenda] Falha imediata ao sincronizar check-in:",
          err
        );
      });
    }

    return { data: record, error: null };
  } catch (err) {
    console.error("[LPS Agenda] Exceção ao salvar check-in:", err);
    return {
      data: null,
      error:
        err instanceof Error ? err.message : "Erro ao registar check-in.",
    };
  }
}

export async function deleteTrainingCheckinOfflineFirst(
  checkin: TrainingCheckinRecord
): Promise<{ error: string | null }> {
  try {
    await enqueueOfflineCheckinMutation({
      checkin,
      mutationType: "checkin_delete",
    });

    inMemoryCheckinsCache = deduplicateAndSortCheckins(
      await getOfflineTrainingCheckins()
    );
    notifyAgendaUpdated();

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Agenda] Falha imediata ao sincronizar exclusão de check-in:",
          err
        );
      });
    }

    return { error: null };
  } catch (err) {
    console.error("[LPS Agenda] Erro ao excluir check-in:", err);
    return {
      error: err instanceof Error ? err.message : "Erro ao excluir check-in.",
    };
  }
}
