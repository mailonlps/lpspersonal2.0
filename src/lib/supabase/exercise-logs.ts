import {
  buildExerciseLogNaturalKey,
  enqueueOfflineExerciseLogMutation,
  findOfflineExerciseLogByNaturalKey,
  flushOfflineQueueToSupabase,
  getOfflineExerciseLogs,
  lpsOfflineDb,
  type OfflineExerciseLogRecord,
} from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import {
  getActiveSupabaseSessionUserId,
  getCachedTrainerUserId,
} from "@/lib/supabase/offline-auth";
import type { ExerciseLogRecord } from "@/types/lps";

export const EXERCISE_LOGS_UPDATED_EVENT = "lps:exercise-logs-updated";

const EXERCISE_LOG_SELECT =
  "id, trainer_id, athlete_id, workout_id, exercise_id, exercise_name, load_kg, sets, reps, volume_kg, performed_date, notes, created_at, updated_at";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REMOTE_FETCH_COOLDOWN_MS = 10000;
const inFlightLogsByAthlete = new Map<string, Promise<ExerciseLogRecord[]>>();
const lastFetchTimestampByAthlete = new Map<string, number>();
const inMemoryLogsByAthlete = new Map<string, ExerciseLogRecord[]>();

export interface ExerciseLogUpsertInput {
  editingLogId?: string;
  athlete_id: string;
  workout_id?: string | null;
  exercise_id?: string | null;
  exercise_name: string;
  load_kg: number;
  sets: number;
  reps: string;
  performed_date?: string;
  notes?: string | null;
  forceQueueOnly?: boolean;
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseRepsToNumber(reps: string | number): number {
  if (typeof reps === "number") {
    return Number.isFinite(reps) && reps > 0 ? reps : 1;
  }

  const trimmed = String(reps ?? "").trim();
  if (!trimmed) return 1;

  // Séries isométricas ou intervaladas por tempo (ex: "45s") contam como 1 execução unitária na tonelagem
  if (/^\d+(?:[.,]\d+)?\s*s(?:eg)?$/i.test(trimmed)) {
    return 1;
  }

  // Faixa de repetições (ex: "8-10", "10 - 12", "8 a 10", "8/10") -> média da faixa
  const rangeMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*(?:[-–—/]|a)\s*(\d+(?:[.,]\d+)?)/i
  );
  if (rangeMatch) {
    const min = Number(rangeMatch[1].replace(",", "."));
    const max = Number(rangeMatch[2].replace(",", "."));
    if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max > 0) {
      return Number(((min + max) / 2).toFixed(2));
    }
  }

  const firstNumberMatch = trimmed.match(/(\d+(?:[.,]\d+)?)/);
  if (firstNumberMatch) {
    const parsed = Number(firstNumberMatch[1].replace(",", "."));
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 1;
}

export function calculateVolumeKg(
  sets: number,
  reps: string | number,
  loadKg: number
): number {
  const safeSets = Math.max(1, Math.round(Number(sets) || 1));
  const safeLoad = Math.max(0, Number(loadKg) || 0);
  const effectiveReps = parseRepsToNumber(reps);
  return Number((safeSets * effectiveReps * safeLoad).toFixed(2));
}

export function formatIsoDatePtBr(isoDate: string): string {
  const clean = (isoDate ?? "").slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortIsoDatePtBr(isoDate: string): string {
  const clean = (isoDate ?? "").slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function notifyExerciseLogsUpdated(athleteId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(EXERCISE_LOGS_UPDATED_EVENT, {
      detail: { athleteId },
    })
  );
}

export function deduplicateAndSortExerciseLogs(
  logs: ExerciseLogRecord[]
): ExerciseLogRecord[] {
  const byNaturalKey = new Map<string, ExerciseLogRecord>();

  for (const item of logs) {
    if (!item || !item.athlete_id || !item.exercise_name || !item.performed_date) {
      continue;
    }
    const cleanRecord: ExerciseLogRecord = {
      ...item,
      exercise_name: item.exercise_name.trim(),
      performed_date: item.performed_date.slice(0, 10),
    };
    const key = buildExerciseLogNaturalKey(
      cleanRecord.athlete_id,
      cleanRecord.exercise_name,
      cleanRecord.performed_date
    );

    const existing = byNaturalKey.get(key);
    if (!existing) {
      byNaturalKey.set(key, cleanRecord);
    } else {
      const existingTime = new Date(existing.updated_at || 0).getTime();
      const candidateTime = new Date(cleanRecord.updated_at || 0).getTime();
      if (candidateTime >= existingTime) {
        byNaturalKey.set(key, cleanRecord);
      }
    }
  }

  return Array.from(byNaturalKey.values()).sort((a, b) => {
    const dateCmp = b.performed_date.localeCompare(a.performed_date);
    if (dateCmp !== 0) return dateCmp;
    const updatedCmp = (b.updated_at || "").localeCompare(a.updated_at || "");
    if (updatedCmp !== 0) return updatedCmp;
    return a.exercise_name.localeCompare(b.exercise_name, "pt-BR", {
      sensitivity: "base",
    });
  });
}

export function areExerciseLogListsEqual(
  listA: ExerciseLogRecord[],
  listB: ExerciseLogRecord[]
): boolean {
  if (listA === listB) return true;
  if (!listA || !listB) return false;
  if (listA.length !== listB.length) return false;

  for (let i = 0; i < listA.length; i += 1) {
    const a = listA[i];
    const b = listB[i];
    if (
      a.id !== b.id ||
      a.athlete_id !== b.athlete_id ||
      a.exercise_name !== b.exercise_name ||
      a.load_kg !== b.load_kg ||
      a.sets !== b.sets ||
      a.reps !== b.reps ||
      a.volume_kg !== b.volume_kg ||
      a.performed_date !== b.performed_date ||
      (a.notes ?? null) !== (b.notes ?? null)
    ) {
      return false;
    }
  }

  return true;
}

function mapRowToExerciseLogRecord(
  row: Record<string, unknown>
): ExerciseLogRecord {
  const loadKg = Number(row.load_kg ?? 0);
  const sets = Math.max(1, Math.round(Number(row.sets ?? 1)));
  const reps = String(row.reps ?? "8-10");
  const rawVolume = Number(row.volume_kg);
  const volumeKg =
    Number.isFinite(rawVolume) && rawVolume >= 0
      ? rawVolume
      : calculateVolumeKg(sets, reps, loadKg);

  const nowIso = new Date().toISOString();

  return {
    id: String(row.id),
    trainer_id: row.trainer_id ? String(row.trainer_id) : undefined,
    athlete_id: String(row.athlete_id),
    workout_id: row.workout_id ? String(row.workout_id) : null,
    exercise_id: row.exercise_id ? String(row.exercise_id) : null,
    exercise_name: String(row.exercise_name ?? "Exercício").trim(),
    load_kg: loadKg,
    sets,
    reps,
    volume_kg: volumeKg,
    performed_date: String(row.performed_date ?? getLocalIsoDate()).slice(0, 10),
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at ?? nowIso),
    updated_at: String(row.updated_at ?? nowIso),
  };
}

/**
 * Pull Offline-First reconciliado para public.exercise_logs:
 * - Possui trava de concorrência (in-flight lock) e cooldown por atleta (zero loops infinitos).
 * - Preserva mutações locais pendentes na syncQueue (Last-Write-Wins).
 * - Remove do Dexie registos excluídos remotamente que não tenham upsert pendente.
 * - NUNCA dispara eventos globais durante leitura GET.
 */
export async function fetchExerciseLogsFromSupabase(
  athleteId: string,
  options?: { forceRefresh?: boolean }
): Promise<ExerciseLogRecord[]> {
  const trimmedAthleteId = (athleteId ?? "").trim();
  if (!trimmedAthleteId) return [];

  const existingPromise = inFlightLogsByAthlete.get(trimmedAthleteId);
  if (existingPromise) {
    return existingPromise;
  }

  const now = Date.now();
  const lastTs = lastFetchTimestampByAthlete.get(trimmedAthleteId) ?? 0;
  const cachedInMemory = inMemoryLogsByAthlete.get(trimmedAthleteId);

  if (
    !options?.forceRefresh &&
    cachedInMemory &&
    now - lastTs < REMOTE_FETCH_COOLDOWN_MS
  ) {
    return cachedInMemory;
  }

  const fetchPromise = (async () => {
    try {
      const localLogs = deduplicateAndSortExerciseLogs(
        await getOfflineExerciseLogs(trimmedAthleteId)
      );

      const supabase = createClient();
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : Boolean(supabase);

      if (!supabase || !isOnline || !UUID_REGEX.test(trimmedAthleteId)) {
        inMemoryLogsByAthlete.set(trimmedAthleteId, localLogs);
        return localLogs;
      }

      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (!authUserId) {
        inMemoryLogsByAthlete.set(trimmedAthleteId, localLogs);
        return localLogs;
      }

      const { data: rows, error } = await supabase
        .from("exercise_logs")
        .select(EXERCISE_LOG_SELECT)
        .eq("athlete_id", trimmedAthleteId)
        .order("performed_date", { ascending: false })
        .order("updated_at", { ascending: false });

      if (error) {
        console.error(
          "[LPS Exercise Logs] Erro no GET /rest/v1/exercise_logs:",
          {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          }
        );
        inMemoryLogsByAthlete.set(trimmedAthleteId, localLogs);
        return localLogs;
      }

      const rawRows = Array.isArray(rows)
        ? (rows as Record<string, unknown>[])
        : [];

      const pendingQueue = await lpsOfflineDb.syncQueue
        .toArray()
        .catch(() => []);

      const pendingUpserts = new Map<string, ExerciseLogRecord>();
      const pendingDeletes = new Set<string>();

      for (const item of pendingQueue) {
        if (
          !item.mutationType.startsWith("exercise_log_") ||
          item.athleteId !== trimmedAthleteId ||
          !item.exerciseLogSnapshot
        ) {
          continue;
        }
        const snap = item.exerciseLogSnapshot;
        const nKey = buildExerciseLogNaturalKey(
          snap.athlete_id,
          snap.exercise_name,
          snap.performed_date
        );

        if (item.mutationType === "exercise_log_upsert") {
          pendingUpserts.set(nKey, snap);
        } else if (item.mutationType === "exercise_log_delete") {
          pendingDeletes.add(nKey);
        }
      }

      const remoteMappedByNaturalKey = new Map<string, ExerciseLogRecord>();
      for (const row of rawRows) {
        const mapped = mapRowToExerciseLogRecord(row);
        const nKey = buildExerciseLogNaturalKey(
          mapped.athlete_id,
          mapped.exercise_name,
          mapped.performed_date
        );
        remoteMappedByNaturalKey.set(nKey, mapped);
      }

      // Reconciliação de Exclusões Remotas:
      // Remove do IndexedDB qualquer log deste atleta que não exista mais no servidor e não tenha upsert pendente
      const storedLocalRecords = await lpsOfflineDb.exerciseLogs
        .where("athlete_id")
        .equals(trimmedAthleteId)
        .toArray()
        .catch(() => []);

      const idsToDeleteLocally: string[] = [];
      for (const localItem of storedLocalRecords) {
        const nKey = buildExerciseLogNaturalKey(
          localItem.athlete_id,
          localItem.exercise_name,
          localItem.performed_date
        );
        const remoteMatch = remoteMappedByNaturalKey.get(nKey);

        if (!remoteMatch && !pendingUpserts.has(nKey)) {
          idsToDeleteLocally.push(localItem.id);
        } else if (
          remoteMatch &&
          remoteMatch.id !== localItem.id &&
          !pendingUpserts.has(nKey)
        ) {
          // Substitui UUID temporário local pelo UUID canônico do Supabase
          idsToDeleteLocally.push(localItem.id);
        }
      }

      if (idsToDeleteLocally.length > 0) {
        await lpsOfflineDb.exerciseLogs
          .bulkDelete(idsToDeleteLocally)
          .catch((delErr) => {
            console.error(
              "[LPS Exercise Logs] Erro ao reconciliar exclusões locais:",
              delErr
            );
          });
      }

      const combined: ExerciseLogRecord[] = [];

      Array.from(remoteMappedByNaturalKey.entries()).forEach(
        ([nKey, remoteRecord]) => {
          if (pendingDeletes.has(nKey)) {
            return;
          }
          const pendingLocal = pendingUpserts.get(nKey);
          if (pendingLocal) {
            combined.push(pendingLocal);
            return;
          }
          combined.push(remoteRecord);
        }
      );

      Array.from(pendingUpserts.entries()).forEach(([nKey, pendingRecord]) => {
        if (!remoteMappedByNaturalKey.has(nKey)) {
          combined.push(pendingRecord);
        }
      });

      const reconciled = deduplicateAndSortExerciseLogs(combined);

      if (reconciled.length > 0) {
        const nowMs = Date.now();
        const toPut: OfflineExerciseLogRecord[] = reconciled.map((rec) => ({
          ...rec,
          updatedAt: nowMs,
        }));
        await lpsOfflineDb.exerciseLogs.bulkPut(toPut).catch((putErr) => {
          console.error(
            "[LPS Exercise Logs] Erro ao gravar cache reconciliado no Dexie:",
            putErr
          );
        });
      }

      lastFetchTimestampByAthlete.set(trimmedAthleteId, Date.now());
      inMemoryLogsByAthlete.set(trimmedAthleteId, reconciled);
      return reconciled;
    } catch (err) {
      console.error("[LPS Exercise Logs] Exceção ao sincronizar logs:", err);
      const fallback = deduplicateAndSortExerciseLogs(
        await getOfflineExerciseLogs(trimmedAthleteId)
      );
      inMemoryLogsByAthlete.set(trimmedAthleteId, fallback);
      return fallback;
    } finally {
      inFlightLogsByAthlete.delete(trimmedAthleteId);
    }
  })();

  inFlightLogsByAthlete.set(trimmedAthleteId, fetchPromise);
  return fetchPromise;
}

/**
 * Grava ou atualiza (upsert por athlete_id + exercise_name + performed_date) um registo
 * de carga no Dexie, enfileira na syncQueue e dispara Push imediato se online.
 */
export async function upsertExerciseLogOfflineFirst(
  input: ExerciseLogUpsertInput
): Promise<{
  data: ExerciseLogRecord | null;
  syncedImmediately: boolean;
  error: string | null;
}> {
  try {
    const cleanAthleteId = (input.athlete_id ?? "").trim();
    const cleanExerciseName = (input.exercise_name ?? "").trim();
    const performedDate = (input.performed_date || getLocalIsoDate()).slice(
      0,
      10
    );

    if (!cleanAthleteId) {
      return {
        data: null,
        syncedImmediately: false,
        error: "Selecione um aluno válido antes de registar a carga.",
      };
    }

    if (cleanExerciseName.length < 2) {
      return {
        data: null,
        syncedImmediately: false,
        error: "Informe o nome do exercício (mínimo 2 caracteres).",
      };
    }

    const safeLoadKg = Math.max(0, Number(input.load_kg) || 0);
    const safeSets = Math.max(1, Math.round(Number(input.sets) || 1));
    const safeReps = String(input.reps ?? "").trim() || "10";
    const volumeKg = calculateVolumeKg(safeSets, safeReps, safeLoadKg);
    const nowIso = new Date().toISOString();

    // Se for edição de um registo existente e a chave natural (exercício ou data) mudou, remove o antigo
    let previousEditingRecord: ExerciseLogRecord | null = null;
    if (input.editingLogId) {
      const existingById = await lpsOfflineDb.exerciseLogs
        .get(input.editingLogId)
        .catch(() => undefined);
      if (existingById) {
        previousEditingRecord = existingById;
        const oldNaturalKey = buildExerciseLogNaturalKey(
          existingById.athlete_id,
          existingById.exercise_name,
          existingById.performed_date
        );
        const newNaturalKey = buildExerciseLogNaturalKey(
          cleanAthleteId,
          cleanExerciseName,
          performedDate
        );
        if (oldNaturalKey !== newNaturalKey) {
          await enqueueOfflineExerciseLogMutation({
            log: existingById,
            mutationType: "exercise_log_delete",
          });
          previousEditingRecord = null;
        }
      }
    }

    const existingNatural = await findOfflineExerciseLogByNaturalKey({
      athleteId: cleanAthleteId,
      exerciseName: cleanExerciseName,
      performedDate,
    });

    const baseExisting = existingNatural ?? previousEditingRecord;

    const generatedId =
      baseExisting?.id ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `exlog-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

    const safeWorkoutId =
      input.workout_id && UUID_REGEX.test(input.workout_id)
        ? input.workout_id
        : (baseExisting?.workout_id ?? null);

    const resolvedNotes =
      input.notes !== undefined
        ? input.notes?.trim() || null
        : (baseExisting?.notes ?? null);

    const record: ExerciseLogRecord = {
      id: generatedId,
      trainer_id:
        baseExisting?.trainer_id || getCachedTrainerUserId() || undefined,
      athlete_id: cleanAthleteId,
      workout_id: safeWorkoutId,
      exercise_id: input.exercise_id ?? baseExisting?.exercise_id ?? null,
      exercise_name: cleanExerciseName,
      load_kg: safeLoadKg,
      sets: safeSets,
      reps: safeReps,
      volume_kg: volumeKg,
      performed_date: performedDate,
      notes: resolvedNotes,
      created_at: baseExisting?.created_at ?? nowIso,
      updated_at: nowIso,
    };

    await enqueueOfflineExerciseLogMutation({
      log: record,
      mutationType: "exercise_log_upsert",
    });

    const nextLocalList = deduplicateAndSortExerciseLogs(
      await getOfflineExerciseLogs(cleanAthleteId)
    );
    inMemoryLogsByAthlete.set(cleanAthleteId, nextLocalList);
    notifyExerciseLogsUpdated(cleanAthleteId);

    if (
      !input.forceQueueOnly &&
      typeof navigator !== "undefined" &&
      navigator.onLine
    ) {
      const flushRes = await flushOfflineQueueToSupabase();
      const syncedLogs = deduplicateAndSortExerciseLogs(
        await getOfflineExerciseLogs(cleanAthleteId)
      );
      inMemoryLogsByAthlete.set(cleanAthleteId, syncedLogs);
      const latestRecord =
        syncedLogs.find(
          (item) =>
            item.athlete_id === cleanAthleteId &&
            item.exercise_name === cleanExerciseName &&
            item.performed_date === performedDate
        ) ?? record;

      return {
        data: latestRecord,
        syncedImmediately: !flushRes.error && flushRes.remainingCount === 0,
        error: null,
      };
    }

    return {
      data: record,
      syncedImmediately: false,
      error: null,
    };
  } catch (err) {
    console.error("[LPS Exercise Logs] Exceção ao salvar carga:", err);
    return {
      data: null,
      syncedImmediately: false,
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao registar carga.",
    };
  }
}

export async function deleteExerciseLogOfflineFirst(
  log: ExerciseLogRecord
): Promise<{ error: string | null }> {
  try {
    await enqueueOfflineExerciseLogMutation({
      log,
      mutationType: "exercise_log_delete",
    });

    const nextLocalList = deduplicateAndSortExerciseLogs(
      await getOfflineExerciseLogs(log.athlete_id)
    );
    inMemoryLogsByAthlete.set(log.athlete_id, nextLocalList);
    notifyExerciseLogsUpdated(log.athlete_id);

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Exercise Logs] Falha imediata ao sincronizar exclusão no Supabase:",
          err
        );
      });
    }

    return { error: null };
  } catch (err) {
    console.error("[LPS Exercise Logs] Erro ao excluir registo de carga:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao excluir registo de carga.",
    };
  }
}
