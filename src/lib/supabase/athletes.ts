import {
  cacheAthletesLocally,
  deleteOfflineAthlete,
  enqueueOfflineAthleteMutation,
  flushOfflineQueueToSupabase,
  getOfflineAthleteById,
  getOfflineAthletes,
  putOfflineAthlete,
  lpsOfflineDb,
} from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import {
  getActiveSupabaseSessionUserId,
  getCachedTrainerUserId,
} from "@/lib/supabase/offline-auth";
import type { AthleteRecord, AthleteStatus } from "@/types/lps";

export const ATHLETES_UPDATED_EVENT = "lps:athletes-updated";
export const ATHLETE_SELECTED_EVENT = "lps:athlete-selected";
export const LAST_SELECTED_ATHLETE_STORAGE_KEY = "lps_last_athlete";
export const INACTIVE_RETENTION_DAYS = 160;

const LOCAL_ATHLETES_KEY = "lps_fallback_athletes";
const LOCAL_CRM_EXTRAS_KEY = "lps_athlete_crm_extras";

// Colunas de CRM na tabela public.athletes do Supabase (multi-tenant com trainer_id)
const ATHLETE_FULL_SELECT =
  "id, trainer_id, name, email, status, telefone, objetivo, tags, observacoes_medicas, inativado_em, created_at";
const ATHLETE_CORE_SELECT = "id, trainer_id, name, email, status, created_at";

interface LocalCrmExtras {
  telefone?: string | null;
  objetivo?: string | null;
  tags?: string[];
  observacoes_medicas?: string | null;
  inativado_em?: string | null;
}

export interface AthleteMutationInput {
  name: string;
  email: string;
  telefone?: string | null;
  objetivo?: string | null;
  tags?: string[];
  observacoes_medicas?: string | null;
}

export interface AthleteUpdatePatch {
  name?: string;
  email?: string;
  status?: AthleteStatus;
  telefone?: string | null;
  objetivo?: string | null;
  tags?: string[];
  observacoes_medicas?: string | null;
  inativado_em?: string | null;
}

/**
 * Remove espaços, parênteses, traços e quaisquer caracteres não numéricos do telefone.
 */
export function cleanPhoneNumber(phone?: string | null): string {
  if (!phone) return "";
  return phone.replace(/[\s()\-+.]/g, "").replace(/\D/g, "");
}

/**
 * Gera link limpo do WhatsApp (wa.me/numero) sem mensagem automática.
 */
export function buildCleanWhatsAppUrl(phone?: string | null): string | null {
  const digits = cleanPhoneNumber(phone);
  if (digits.length < 8) return null;
  const normalized =
    digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${normalized}`;
}

/**
 * Calcula dinamicamente os dias restantes para exclusão definitiva:
 * 160 - (Data Atual - Data de Arquivamento).
 * Se os dias restantes chegarem a 0 ou menos, exibe "Pronto para exclusão".
 */
export function calculateInactiveDaysRemaining(
  inativadoEm?: string | null,
  retentionDays: number = INACTIVE_RETENTION_DAYS
): number {
  if (!inativadoEm) return retentionDays;
  const archivedTime = new Date(inativadoEm).getTime();
  if (Number.isNaN(archivedTime)) return retentionDays;

  const msPerDay = 1000 * 60 * 60 * 24;
  const elapsedDays = Math.floor((Date.now() - archivedTime) / msPerDay);
  return retentionDays - elapsedDays;
}

/**
 * Retorna o texto formatado da contagem regressiva para alunos inativos.
 * Se os dias restantes chegarem a 0 ou menos, retorna "Pronto para exclusão".
 */
export function formatInactiveCountdown(
  inativadoEm?: string | null,
  retentionDays: number = INACTIVE_RETENTION_DAYS
): string {
  const remaining = calculateInactiveDaysRemaining(inativadoEm, retentionDays);
  if (remaining <= 0) {
    return "Pronto para exclusão";
  }
  if (remaining === 1) {
    return "Exclusão em 1 dia";
  }
  return `Exclusão em ${remaining} dias`;
}

/**
 * Mantido para retrocompatibilidade com componentes existentes.
 */
export function calculateDaysUntilPermanentDeletion(
  inativadoEm?: string | null,
  retentionDays: number = INACTIVE_RETENTION_DAYS
): number {
  return calculateInactiveDaysRemaining(inativadoEm, retentionDays);
}

export function formatDatePtBr(isoDate?: string | null): string {
  if (!isoDate) return "--/--/----";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return "--/--/----";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(parsed);
}

export function readSavedSelectedAthleteId(): string {
  if (typeof window === "undefined") return "";
  try {
    return (
      window.localStorage.getItem(LAST_SELECTED_ATHLETE_STORAGE_KEY) ?? ""
    ).trim();
  } catch {
    return "";
  }
}

export function saveSelectedAthleteId(athleteId: string): void {
  if (typeof window === "undefined") return;
  const trimmed = athleteId.trim();
  if (!trimmed) return;
  try {
    window.localStorage.setItem(LAST_SELECTED_ATHLETE_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage write restrictions
  }
}

export function resolvePreferredAthleteId(
  athletes: AthleteRecord[],
  fallbackId?: string
): string {
  const activeList = athletes.filter((item) => item.status === "ativo");
  const savedId = readSavedSelectedAthleteId();

  if (savedId) {
    if (activeList.length === 0 || activeList.some((a) => a.id === savedId)) {
      return savedId;
    }
  }

  if (fallbackId && activeList.some((a) => a.id === fallbackId)) {
    return fallbackId;
  }

  return activeList[0]?.id ?? "";
}

export function notifyAthletesUpdated(activeCount?: number) {
  if (typeof window === "undefined") return;
  const count = typeof activeCount === "number" ? activeCount : 0;
  window.dispatchEvent(
    new CustomEvent<{ count: number }>(ATHLETES_UPDATED_EVENT, {
      detail: { count },
    })
  );
}

export function notifyAthleteSelected(
  athleteId: string,
  athlete?: AthleteRecord
) {
  if (typeof window === "undefined") return;
  saveSelectedAthleteId(athleteId);
  window.dispatchEvent(
    new CustomEvent<{ athleteId: string; athlete?: AthleteRecord }>(
      ATHLETE_SELECTED_EVENT,
      {
        detail: { athleteId, athlete },
      }
    )
  );
}

export function readLocalFallbackAthletes(): AthleteRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ATHLETES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AthleteRecord[]) : [];
  } catch {
    return [];
  }
}

export function readCachedAthletesSync(): AthleteRecord[] {
  return readLocalFallbackAthletes();
}

function writeLocalFallbackAthletes(athletes: AthleteRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_ATHLETES_KEY, JSON.stringify(athletes));
  } catch {
    // Ignore storage quota warnings
  }
}

function readLocalCrmExtrasMap(): Record<string, LocalCrmExtras> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_CRM_EXTRAS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, LocalCrmExtras>)
      : {};
  } catch {
    return {};
  }
}

function upsertLocalCrmExtras(athleteId: string, extras: LocalCrmExtras): void {
  if (typeof window === "undefined") return;
  try {
    const map = readLocalCrmExtrasMap();
    map[athleteId] = {
      ...(map[athleteId] ?? {}),
      ...extras,
    };
    window.localStorage.setItem(LOCAL_CRM_EXTRAS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota warnings
  }
}

function removeLocalCrmExtras(athleteId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readLocalCrmExtrasMap();
    if (athleteId in map) {
      delete map[athleteId];
      window.localStorage.setItem(LOCAL_CRM_EXTRAS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }
}

function normalizeTags(rawTags: unknown): string[] {
  if (Array.isArray(rawTags)) {
    return rawTags
      .map((item) => String(item ?? "").trim())
      .filter((item) => item.length > 0);
  }
  if (typeof rawTags === "string" && rawTags.trim().length > 0) {
    const trimmed = rawTags.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((item) => String(item ?? "").trim())
            .filter((item) => item.length > 0);
        }
      } catch {
        // fallback below
      }
    }
    const unwrapped =
      trimmed.startsWith("{") && trimmed.endsWith("}")
        ? trimmed.slice(1, -1)
        : trimmed;
    return unwrapped
      .split(",")
      .map((item) => item.trim().replace(/^"|"$/g, ""))
      .filter((item) => item.length > 0);
  }
  return [];
}

function isMissingColumnOrSchemaError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("column") ||
    msg.includes("schema cache")
  );
}

function isMissingTableError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table") ||
    msg.includes("relation") ||
    msg.includes("does not exist")
  );
}

function mapRowToAthleteRecord(
  row: Record<string, unknown>,
  extrasMap: Record<string, LocalCrmExtras>
): AthleteRecord {
  const id = String(row.id);
  const localExtras = extrasMap[id];
  const hasRemoteTelefone = "telefone" in row;
  const hasRemoteObjetivo = "objetivo" in row;
  const hasRemoteTags = "tags" in row;
  const hasRemoteObs = "observacoes_medicas" in row;
  const hasRemoteInativado = "inativado_em" in row;

  const status: AthleteStatus =
    row.status === "inativo" ? "inativo" : "ativo";

  const telefone = hasRemoteTelefone
    ? (row.telefone ? String(row.telefone) : null)
    : (localExtras?.telefone ?? null);

  const objetivo = hasRemoteObjetivo
    ? (row.objetivo ? String(row.objetivo) : null)
    : (localExtras?.objetivo ?? null);

  const tags = hasRemoteTags
    ? normalizeTags(row.tags)
    : normalizeTags(localExtras?.tags);

  const observacoes_medicas = hasRemoteObs
    ? (row.observacoes_medicas ? String(row.observacoes_medicas) : null)
    : (localExtras?.observacoes_medicas ?? null);

  const inativado_em = hasRemoteInativado
    ? (row.inativado_em ? String(row.inativado_em) : null)
    : (localExtras?.inativado_em ?? null);

  // Reconcilia o cache de extras local com os dados vindos do Supabase
  if (
    hasRemoteTelefone ||
    hasRemoteObjetivo ||
    hasRemoteTags ||
    hasRemoteObs ||
    hasRemoteInativado
  ) {
    upsertLocalCrmExtras(id, {
      telefone,
      objetivo,
      tags,
      observacoes_medicas,
      inativado_em,
    });
  }

  return {
    id,
    trainer_id: String(row.trainer_id ?? ""),
    name: String(row.name ?? "Atleta LPS"),
    email: String(row.email ?? ""),
    status,
    created_at: String(row.created_at ?? new Date().toISOString()),
    telefone,
    objetivo,
    tags,
    observacoes_medicas,
    inativado_em,
  };
}

/**
 * Deduplica estritamente por id utilizando um Map e aplica ordenação determinística:
 * 1. created_at decrescente (mais recentes primeiro)
 * 2. Desempate por name (alfabético pt-BR)
 * 3. Desempate final por id
 */
export function deduplicateAndSortAthletes(
  athletes: AthleteRecord[]
): AthleteRecord[] {
  const map = new Map<string, AthleteRecord>();
  for (const a of athletes) {
    if (!a || !a.id) continue;
    const existing = map.get(a.id);
    if (!existing) {
      map.set(a.id, a);
    } else {
      map.set(a.id, {
        ...existing,
        ...a,
        telefone: a.telefone ?? existing.telefone ?? null,
        objetivo: a.objetivo ?? existing.objetivo ?? null,
        tags:
          a.tags && a.tags.length > 0
            ? a.tags
            : (existing.tags ?? []),
        observacoes_medicas:
          a.observacoes_medicas ?? existing.observacoes_medicas ?? null,
        inativado_em: a.inativado_em ?? existing.inativado_em ?? null,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const timeA = new Date(a.created_at || 0).getTime();
    const timeB = new Date(b.created_at || 0).getTime();
    if (timeB !== timeA) return timeB - timeA;
    const nameComp = (a.name || "").localeCompare(b.name || "", "pt-BR", {
      sensitivity: "base",
    });
    if (nameComp !== 0) return nameComp;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Compara duas listas de atletas para evitar re-renderizações e loops infinitos no React.
 */
export function areAthleteListsEqual(
  listA: AthleteRecord[],
  listB: AthleteRecord[]
): boolean {
  if (listA === listB) return true;
  if (!listA || !listB) return false;
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    const a = listA[i];
    const b = listB[i];
    if (
      a.id !== b.id ||
      a.status !== b.status ||
      a.name !== b.name ||
      a.email !== b.email ||
      a.telefone !== b.telefone ||
      a.objetivo !== b.objetivo ||
      a.inativado_em !== b.inativado_em ||
      a.observacoes_medicas !== b.observacoes_medicas ||
      (a.tags?.join(",") ?? "") !== (b.tags?.join(",") ?? "")
    ) {
      return false;
    }
  }
  return true;
}

let inFlightAthletesPromise: Promise<AthleteRecord[]> | null = null;
let lastFetchTimestamp = 0;
const REMOTE_FETCH_COOLDOWN_MS = 10000;
let inMemoryAthletesCache: AthleteRecord[] | null = null;

/**
 * Busca TODOS os alunos (ativos e inativos/arquivados) com estratégia Offline-First:
 * 1. Trava de concorrência (in-flight lock) e cooldown de 10s para eliminar API flood / loop.
 * 2. Query limpa única nas colunas reais da tabela public.athletes (sem erros 400).
 * 3. Deduplicação estrita por ID e ordenação determinística.
 * 4. NUNCA dispara eventos globais que forcem re-fetch.
 */
export async function fetchAllAthletesFromSupabase(options?: {
  forceRefresh?: boolean;
}): Promise<AthleteRecord[]> {
  const force = Boolean(options?.forceRefresh);
  const now = Date.now();

  if (inFlightAthletesPromise) {
    return inFlightAthletesPromise;
  }

  if (!force && inMemoryAthletesCache && now - lastFetchTimestamp < REMOTE_FETCH_COOLDOWN_MS) {
    return inMemoryAthletesCache;
  }

  inFlightAthletesPromise = (async () => {
    try {
      const supabase = createClient();
      const extrasMap = readLocalCrmExtrasMap();

      // 1. Carrega imediatamente do Dexie ou fallback local
      const cachedFromDexie = await getOfflineAthletes("all").catch(() => []);
      const cachedFromLocal = deduplicateAndSortAthletes(
        cachedFromDexie.length > 0 ? cachedFromDexie : readLocalFallbackAthletes()
      );

      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : Boolean(supabase);

      if (!supabase || !isOnline) {
        inMemoryAthletesCache = cachedFromLocal;
        return cachedFromLocal;
      }

      // Garante sessão autenticada válida antes de consultar sob RLS estrito (evita 401/403 e purga indevida)
      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (!authUserId) {
        inMemoryAthletesCache = cachedFromLocal;
        return cachedFromLocal;
      }

      // 2. Query com as colunas completas de CRM da tabela public.athletes
      let rows: unknown[] | null = null;
      let queryError: { code?: string; message: string } | null = null;

      const fullRes = await supabase
        .from("athletes")
        .select(ATHLETE_FULL_SELECT)
        .order("created_at", { ascending: false });

      if (fullRes.error) {
        if (isMissingColumnOrSchemaError(fullRes.error)) {
          console.warn(
            "[LPS Athletes] Colunas extras de CRM não detectadas em public.athletes. Executando fallback para colunas básicas:",
            fullRes.error.message
          );
          const coreRes = await supabase
            .from("athletes")
            .select(ATHLETE_CORE_SELECT)
            .order("created_at", { ascending: false });

          if (coreRes.error) {
            queryError = coreRes.error;
          } else {
            rows = coreRes.data;
          }
        } else {
          queryError = fullRes.error;
        }
      } else {
        rows = fullRes.data;
      }

      if (queryError || !rows) {
        console.warn("[LPS Athletes] Erro no GET /rest/v1/athletes:", queryError?.message);
        inMemoryAthletesCache = cachedFromLocal;
        return cachedFromLocal;
      }

      const rawList = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
      const remoteIds = new Set(rawList.map((r) => String(r.id)));

      // Reconciliação Offline-First: mutações locais na syncQueue têm precedência (Last-Write-Wins)
      const pendingItems = await lpsOfflineDb.syncQueue
        .toArray()
        .catch(() => []);
      const pendingCreates = new Set<string>();
      const pendingDeletes = new Set<string>();
      const pendingUpdates = new Map<string, string>();

      for (const p of pendingItems) {
        if (!p.mutationType.startsWith("athlete_") || !p.athleteId) continue;
        if (p.mutationType === "athlete_create") {
          pendingCreates.add(p.athleteId);
        } else if (p.mutationType === "athlete_delete") {
          pendingDeletes.add(p.athleteId);
        } else {
          pendingUpdates.set(p.athleteId, p.mutationType);
        }
      }

      // Reconciliação de Exclusões no Pull:
      // Remove do IndexedDB local qualquer atleta que não exista mais no servidor e não tenha athlete_create pendente
      const localOfflineAthletes = await lpsOfflineDb.athletes
        .toArray()
        .catch(() => []);

      const idsToDeleteLocally: string[] = [];
      for (const localAthlete of localOfflineAthletes) {
        if (!remoteIds.has(localAthlete.id) && !pendingCreates.has(localAthlete.id)) {
          idsToDeleteLocally.push(localAthlete.id);
        }
      }

      if (idsToDeleteLocally.length > 0) {
        await lpsOfflineDb.athletes.bulkDelete(idsToDeleteLocally).catch(() => {});
        for (const id of idsToDeleteLocally) {
          removeLocalCrmExtras(id);
        }
      }

      const localMap = new Map(cachedFromLocal.map((a) => [a.id, a]));
      const rawReconciled: AthleteRecord[] = [];

      for (const row of rawList) {
        const id = String(row.id);

        if (pendingDeletes.has(id)) {
          continue;
        }

        if (pendingUpdates.has(id) && localMap.has(id)) {
          rawReconciled.push(localMap.get(id)!);
          localMap.delete(id);
          continue;
        }

        const mapped = mapRowToAthleteRecord(row, extrasMap);
        rawReconciled.push(mapped);
        localMap.delete(id);
      }

      // Adiciona atletas criados offline que ainda não chegaram à nuvem
      for (const localAthlete of localOfflineAthletes) {
        if (
          pendingCreates.has(localAthlete.id) &&
          !rawReconciled.some((a) => a.id === localAthlete.id)
        ) {
          rawReconciled.push(localAthlete);
        }
      }

      const reconciled = deduplicateAndSortAthletes(rawReconciled);

      // Atualiza o cache local (IndexedDB e localStorage)
      writeLocalFallbackAthletes(reconciled);
      await cacheAthletesLocally(reconciled);

      lastFetchTimestamp = Date.now();
      inMemoryAthletesCache = reconciled;
      return reconciled;
    } catch (err) {
      console.error("[LPS Athletes] Exceção ao buscar atletas:", err);
      const fallback = deduplicateAndSortAthletes(readLocalFallbackAthletes());
      inMemoryAthletesCache = fallback;
      return fallback;
    } finally {
      inFlightAthletesPromise = null;
    }
  })();

  return inFlightAthletesPromise;
}

/**
 * Busca apenas os atletas ATIVOS com trava de concorrência e deduplicação.
 */
export async function fetchAthletesFromSupabase(options?: {
  forceRefresh?: boolean;
}): Promise<AthleteRecord[]> {
  const allAthletes = await fetchAllAthletesFromSupabase(options);
  return allAthletes.filter((a) => a.status === "ativo");
}

export async function createAthleteInSupabase(
  input: AthleteMutationInput
): Promise<{ data: AthleteRecord | null; error: string | null }> {
  try {
    const trainerId = getCachedTrainerUserId();

    const trimmedName = input.name.trim();
    const trimmedEmail = input.email.trim().toLowerCase();
    const trimmedPhone = input.telefone?.trim() || null;
    const trimmedGoal = input.objetivo?.trim() || null;
    const cleanTags = normalizeTags(input.tags);
    const trimmedMedical = input.observacoes_medicas?.trim() || null;

    const generatedId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `ath-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const newRecord: AthleteRecord = {
      id: generatedId,
      trainer_id: trainerId,
      name: trimmedName,
      email: trimmedEmail,
      status: "ativo",
      created_at: new Date().toISOString(),
      telefone: trimmedPhone,
      objetivo: trimmedGoal,
      tags: cleanTags,
      observacoes_medicas: trimmedMedical,
      inativado_em: null,
    };

    // 1. Gravação otimista local imediata (IndexedDB + localStorage)
    upsertLocalCrmExtras(newRecord.id, {
      telefone: trimmedPhone,
      objetivo: trimmedGoal,
      tags: cleanTags,
      observacoes_medicas: trimmedMedical,
      inativado_em: null,
    });

    const existingLocal = readLocalFallbackAthletes();
    const updatedLocal = deduplicateAndSortAthletes([
      newRecord,
      ...existingLocal.filter((a) => a.id !== newRecord.id),
    ]);
    writeLocalFallbackAthletes(updatedLocal);
    inMemoryAthletesCache = updatedLocal;

    await putOfflineAthlete(newRecord);
    await enqueueOfflineAthleteMutation({
      athlete: newRecord,
      mutationType: "athlete_create",
    });

    const activeCount = updatedLocal.filter((a) => a.status === "ativo").length;
    notifyAthletesUpdated(activeCount);

    // 2. Se online (navigator.onLine === true), dispara flushOfflineQueueToSupabase imediatamente
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Push Error] Falha imediata ao sincronizar criação de atleta no Supabase:",
          err
        );
      });
    }

    return { data: newRecord, error: null };
  } catch (err) {
    console.error("[LPS Athletes] Exceção ao registar atleta offline-first:", err);
    return {
      data: null,
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao registar atleta.",
    };
  }
}

export async function updateAthleteInSupabase(
  athleteId: string,
  patch: AthleteUpdatePatch
): Promise<{ data: AthleteRecord | null; error: string | null }> {
  try {
    const existingList = readLocalFallbackAthletes();
    let currentAthlete =
      existingList.find((item) => item.id === athleteId) ??
      (await getOfflineAthleteById(athleteId));

    if (!currentAthlete) {
      currentAthlete = {
        id: athleteId,
        trainer_id: getCachedTrainerUserId(),
        name: patch.name?.trim() ?? "Atleta",
        email: patch.email?.trim().toLowerCase() ?? "",
        status: patch.status ?? "ativo",
        created_at: new Date().toISOString(),
        telefone: patch.telefone?.trim() || null,
        objetivo: patch.objetivo?.trim() || null,
        tags: normalizeTags(patch.tags),
        observacoes_medicas: patch.observacoes_medicas?.trim() || null,
        inativado_em: patch.inativado_em ?? null,
      };
    }

    const cleanTags =
      patch.tags !== undefined
        ? normalizeTags(patch.tags)
        : currentAthlete.tags;

    const updatedRecord: AthleteRecord = {
      ...currentAthlete,
      trainer_id: currentAthlete.trainer_id || getCachedTrainerUserId(),
      name:
        patch.name !== undefined ? patch.name.trim() : currentAthlete.name,
      email:
        patch.email !== undefined
          ? patch.email.trim().toLowerCase()
          : currentAthlete.email,
      status: patch.status !== undefined ? patch.status : currentAthlete.status,
      telefone:
        patch.telefone !== undefined
          ? patch.telefone?.trim() || null
          : currentAthlete.telefone,
      objetivo:
        patch.objetivo !== undefined
          ? patch.objetivo?.trim() || null
          : currentAthlete.objetivo,
      tags: cleanTags,
      observacoes_medicas:
        patch.observacoes_medicas !== undefined
          ? patch.observacoes_medicas?.trim() || null
          : currentAthlete.observacoes_medicas,
      inativado_em:
        patch.inativado_em !== undefined
          ? patch.inativado_em
          : currentAthlete.inativado_em,
    };

    // 1. Atualização otimista imediata
    upsertLocalCrmExtras(athleteId, {
      telefone: updatedRecord.telefone,
      objetivo: updatedRecord.objetivo,
      tags: updatedRecord.tags,
      observacoes_medicas: updatedRecord.observacoes_medicas,
      inativado_em: updatedRecord.inativado_em,
    });

    const nextLocalList = deduplicateAndSortAthletes(
      existingList.some((item) => item.id === athleteId)
        ? existingList.map((item) => (item.id === athleteId ? updatedRecord : item))
        : [updatedRecord, ...existingList]
    );
    writeLocalFallbackAthletes(nextLocalList);
    inMemoryAthletesCache = nextLocalList;

    await putOfflineAthlete(updatedRecord);

    const mutationType =
      patch.status === "inativo"
        ? "athlete_archive"
        : patch.status === "ativo" && patch.inativado_em === null
        ? "athlete_restore"
        : "athlete_update";

    await enqueueOfflineAthleteMutation({
      athlete: updatedRecord,
      mutationType,
    });

    const activeCount = nextLocalList.filter((a) => a.status === "ativo").length;
    notifyAthletesUpdated(activeCount);

    // 2. Se online (navigator.onLine === true), dispara flushOfflineQueueToSupabase imediatamente
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Push Error] Falha imediata ao sincronizar atualização de atleta no Supabase:",
          err
        );
      });
    }

    return { data: updatedRecord, error: null };
  } catch (err) {
    console.error("[LPS Athletes] Exceção ao atualizar atleta offline-first:", err);
    return {
      data: null,
      error:
        err instanceof Error ? err.message : "Erro inesperado ao atualizar.",
    };
  }
}

export async function archiveAthleteInSupabase(
  athleteId: string
): Promise<{ data: AthleteRecord | null; error: string | null }> {
  return updateAthleteInSupabase(athleteId, {
    status: "inativo",
    inativado_em: new Date().toISOString(),
  });
}

export async function restoreAthleteInSupabase(
  athleteId: string
): Promise<{ data: AthleteRecord | null; error: string | null }> {
  return updateAthleteInSupabase(athleteId, {
    status: "ativo",
    inativado_em: null,
  });
}

export async function deleteAthletePermanentlyFromSupabase(
  athleteId: string
): Promise<{ error: string | null }> {
  try {
    removeLocalCrmExtras(athleteId);

    const existingLocal = readLocalFallbackAthletes();
    const filtered = deduplicateAndSortAthletes(
      existingLocal.filter((item) => item.id !== athleteId)
    );
    writeLocalFallbackAthletes(filtered);
    inMemoryAthletesCache = filtered;

    await deleteOfflineAthlete(athleteId);
    await enqueueOfflineAthleteMutation({
      athlete: {
        id: athleteId,
        name: "",
        email: "",
        status: "inativo",
        created_at: "",
        trainer_id: getCachedTrainerUserId(),
      },
      mutationType: "athlete_delete",
    });

    const activeCount = filtered.filter((a) => a.status === "ativo").length;
    notifyAthletesUpdated(activeCount);

    // Se online (navigator.onLine === true), dispara flushOfflineQueueToSupabase imediatamente
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushOfflineQueueToSupabase().catch((err) => {
        console.error(
          "[LPS Push Error] Falha imediata ao sincronizar exclusão definitiva de atleta no Supabase:",
          err
        );
      });
    }

    return { error: null };
  } catch (err) {
    console.error("[LPS Athletes] Erro na exclusão definitiva offline-first:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao excluir o aluno.",
    };
  }
}

export async function updateAthleteStatusInSupabase(
  athleteId: string,
  nextStatus: AthleteStatus
): Promise<{ error: string | null }> {
  const res =
    nextStatus === "inativo"
      ? await archiveAthleteInSupabase(athleteId)
      : await restoreAthleteInSupabase(athleteId);
  return { error: res.error };
}
