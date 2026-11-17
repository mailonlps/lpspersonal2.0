import { cacheAthletesLocally } from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import type { AthleteRecord, AthleteStatus } from "@/types/lps";

export const ATHLETES_UPDATED_EVENT = "lps:athletes-updated";
export const ATHLETE_SELECTED_EVENT = "lps:athlete-selected";
export const LAST_SELECTED_ATHLETE_STORAGE_KEY = "lps_last_athlete";
export const INACTIVE_RETENTION_DAYS = 160;

const LOCAL_ATHLETES_KEY = "lps_fallback_athletes";
const LOCAL_CRM_EXTRAS_KEY = "lps_athlete_crm_extras";

const FULL_ATHLETE_SELECT =
  "id, trainer_id, name, email, status, telefone, objetivo, tags, observacoes_medicas, inativado_em, created_at";
const CORE_ATHLETE_SELECT = "id, name, email, status, created_at";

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
 * Calcula quantos dias faltam para a exclusão definitiva automática (política de 160 dias).
 */
export function calculateDaysUntilPermanentDeletion(
  inativadoEm?: string | null,
  retentionDays: number = INACTIVE_RETENTION_DAYS
): number {
  if (!inativadoEm) return retentionDays;
  const archivedTime = new Date(inativadoEm).getTime();
  if (Number.isNaN(archivedTime)) return retentionDays;

  const msPerDay = 1000 * 60 * 60 * 24;
  const elapsedDays = Math.floor((Date.now() - archivedTime) / msPerDay);
  return Math.max(0, retentionDays - Math.max(0, elapsedDays));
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

export function notifyAthletesUpdated(activeCount: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ count: number }>(ATHLETES_UPDATED_EVENT, {
      detail: { count: activeCount },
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

function readLocalFallbackAthletes(): AthleteRecord[] {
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

  return {
    id,
    trainer_id: String(row.trainer_id ?? ""),
    name: String(row.name ?? "Atleta LPS"),
    email: String(row.email ?? ""),
    status,
    created_at: String(row.created_at ?? new Date().toISOString()),
    telefone: hasRemoteTelefone
      ? row.telefone
        ? String(row.telefone)
        : null
      : (localExtras?.telefone ?? null),
    objetivo: hasRemoteObjetivo
      ? row.objetivo
        ? String(row.objetivo)
        : null
      : (localExtras?.objetivo ?? null),
    tags: hasRemoteTags
      ? normalizeTags(row.tags)
      : normalizeTags(localExtras?.tags),
    observacoes_medicas: hasRemoteObs
      ? row.observacoes_medicas
        ? String(row.observacoes_medicas)
        : null
      : (localExtras?.observacoes_medicas ?? null),
    inativado_em: hasRemoteInativado
      ? row.inativado_em
        ? String(row.inativado_em)
        : null
      : (localExtras?.inativado_em ?? null),
  };
}

/**
 * Busca TODOS os alunos (ativos e inativos/arquivados) no Supabase para o módulo CRM.
 */
export async function fetchAllAthletesFromSupabase(): Promise<AthleteRecord[]> {
  const supabase = createClient();
  const extrasMap = readLocalCrmExtrasMap();

  if (!supabase) {
    return readLocalFallbackAthletes();
  }

  try {
    const { data: rows, error } = await supabase
      .from("athletes")
      .select(FULL_ATHLETE_SELECT)
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(rows)) {
      const mapped = rows.map((row) =>
        mapRowToAthleteRecord(row as Record<string, unknown>, extrasMap)
      );
      writeLocalFallbackAthletes(mapped);
      void cacheAthletesLocally(mapped);
      return mapped;
    }

    if (isMissingColumnOrSchemaError(error)) {
      const { data: coreRows, error: coreError } = await supabase
        .from("athletes")
        .select(CORE_ATHLETE_SELECT)
        .order("created_at", { ascending: false });

      if (!coreError && Array.isArray(coreRows)) {
        const mapped = coreRows.map((row) =>
          mapRowToAthleteRecord(row as Record<string, unknown>, extrasMap)
        );
        writeLocalFallbackAthletes(mapped);
        void cacheAthletesLocally(mapped);
        return mapped;
      }
    }
  } catch (err) {
    console.error("[LPS Athletes] Erro ao buscar todos os atletas:", err);
  }

  const localFallback = readLocalFallbackAthletes();
  if (localFallback.length > 0) {
    void cacheAthletesLocally(localFallback);
  }
  return localFallback;
}

/**
 * Busca apenas os atletas ATIVOS (utilizado na Sala de Comando e no Flyout Menu).
 */
export async function fetchAthletesFromSupabase(): Promise<AthleteRecord[]> {
  const supabase = createClient();
  const extrasMap = readLocalCrmExtrasMap();

  if (!supabase) {
    return readLocalFallbackAthletes().filter((a) => a.status === "ativo");
  }

  try {
    const { data: rows, error } = await supabase
      .from("athletes")
      .select(FULL_ATHLETE_SELECT)
      .eq("status", "ativo")
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(rows)) {
      const mapped = rows.map((row) =>
        mapRowToAthleteRecord(row as Record<string, unknown>, extrasMap)
      );
      void cacheAthletesLocally(mapped);
      return mapped;
    }

    if (isMissingColumnOrSchemaError(error)) {
      const { data: coreRows, error: coreError } = await supabase
        .from("athletes")
        .select(CORE_ATHLETE_SELECT)
        .eq("status", "ativo")
        .order("created_at", { ascending: false });

      if (!coreError && Array.isArray(coreRows)) {
        const mapped = coreRows.map((row) =>
          mapRowToAthleteRecord(row as Record<string, unknown>, extrasMap)
        );
        void cacheAthletesLocally(mapped);
        return mapped;
      }
    }
  } catch (err) {
    console.error("[LPS Athletes] Erro ao buscar atletas no Supabase:", err);
  }

  const localFallback = readLocalFallbackAthletes().filter(
    (a) => a.status === "ativo"
  );
  if (localFallback.length > 0) {
    void cacheAthletesLocally(localFallback);
  }
  return localFallback;
}

export async function createAthleteInSupabase(
  input: AthleteMutationInput
): Promise<{ data: AthleteRecord | null; error: string | null }> {
  const supabase = createClient();
  if (!supabase) {
    return {
      data: null,
      error:
        "Cliente Supabase não inicializado. Verifique o ficheiro .env.local.",
    };
  }

  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        data: null,
        error: "Sessão expirada. Faça login novamente para cadastrar atletas.",
      };
    }

    const trimmedName = input.name.trim();
    const trimmedEmail = input.email.trim().toLowerCase();
    const trimmedPhone = input.telefone?.trim() || null;
    const trimmedGoal = input.objetivo?.trim() || null;
    const cleanTags = normalizeTags(input.tags);
    const trimmedMedical = input.observacoes_medicas?.trim() || null;

    // 1. Tentativa completa com todas as colunas CRM
    const { data: insertedRow, error: insertError } = await supabase
      .from("athletes")
      .insert({
        name: trimmedName,
        email: trimmedEmail,
        status: "ativo",
        telefone: trimmedPhone,
        objetivo: trimmedGoal,
        tags: cleanTags,
        observacoes_medicas: trimmedMedical,
        inativado_em: null,
      })
      .select(FULL_ATHLETE_SELECT)
      .single();

    if (!insertError && insertedRow) {
      const record = mapRowToAthleteRecord(
        insertedRow as Record<string, unknown>,
        readLocalCrmExtrasMap()
      );
      upsertLocalCrmExtras(record.id, {
        telefone: trimmedPhone,
        objetivo: trimmedGoal,
        tags: cleanTags,
        observacoes_medicas: trimmedMedical,
        inativado_em: null,
      });

      const existingLocal = readLocalFallbackAthletes();
      const mergedLocal = [
        record,
        ...existingLocal.filter((a) => a.id !== record.id),
      ];
      writeLocalFallbackAthletes(mergedLocal);
      void cacheAthletesLocally(mergedLocal);

      return { data: record, error: null };
    }

    // 2. Fallback automático caso as novas colunas CRM ainda não tenham sido migradas no banco
    if (isMissingColumnOrSchemaError(insertError)) {
      const { data: coreRow, error: coreError } = await supabase
        .from("athletes")
        .insert({
          name: trimmedName,
          email: trimmedEmail,
          status: "ativo",
        })
        .select(CORE_ATHLETE_SELECT)
        .single();

      if (!coreError && coreRow) {
        const record: AthleteRecord = {
          id: String(coreRow.id),
          trainer_id: user.id,
          name: String(coreRow.name),
          email: String(coreRow.email),
          status: "ativo",
          created_at: String(coreRow.created_at ?? new Date().toISOString()),
          telefone: trimmedPhone,
          objetivo: trimmedGoal,
          tags: cleanTags,
          observacoes_medicas: trimmedMedical,
          inativado_em: null,
        };

        upsertLocalCrmExtras(record.id, {
          telefone: trimmedPhone,
          objetivo: trimmedGoal,
          tags: cleanTags,
          observacoes_medicas: trimmedMedical,
          inativado_em: null,
        });

        const existingLocal = readLocalFallbackAthletes();
        const mergedLocal = [
          record,
          ...existingLocal.filter((a) => a.id !== record.id),
        ];
        writeLocalFallbackAthletes(mergedLocal);
        void cacheAthletesLocally(mergedLocal);

        return { data: record, error: null };
      }
    }

    // 3. Fallback local caso a tabela public.athletes ainda não exista
    if (isMissingTableError(insertError)) {
      const fallbackRecord: AthleteRecord = {
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `ath-${Date.now()}`,
        trainer_id: user.id,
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

      upsertLocalCrmExtras(fallbackRecord.id, {
        telefone: trimmedPhone,
        objetivo: trimmedGoal,
        tags: cleanTags,
        observacoes_medicas: trimmedMedical,
        inativado_em: null,
      });

      const existingList = readLocalFallbackAthletes();
      const updatedList = [fallbackRecord, ...existingList];
      writeLocalFallbackAthletes(updatedList);
      void cacheAthletesLocally(updatedList);

      return { data: fallbackRecord, error: null };
    }

    return {
      data: null,
      error:
        insertError?.message ??
        "Erro ao registar o atleta no Supabase. Verifique os dados informados.",
    };
  } catch (err) {
    console.error("[LPS Athletes] Exceção ao criar atleta:", err);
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
  const supabase = createClient();
  if (!supabase) {
    return { data: null, error: "Cliente Supabase não configurado." };
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { data: null, error: "Sessão expirada. Faça login novamente." };
    }

    const fullPayload: Record<string, unknown> = {};
    const corePayload: Record<string, unknown> = {};
    const extrasPatch: LocalCrmExtras = {};

    if (patch.name !== undefined) {
      fullPayload.name = patch.name.trim();
      corePayload.name = patch.name.trim();
    }
    if (patch.email !== undefined) {
      fullPayload.email = patch.email.trim().toLowerCase();
      corePayload.email = patch.email.trim().toLowerCase();
    }
    if (patch.status !== undefined) {
      fullPayload.status = patch.status;
      corePayload.status = patch.status;
    }
    if (patch.telefone !== undefined) {
      const val = patch.telefone?.trim() || null;
      fullPayload.telefone = val;
      extrasPatch.telefone = val;
    }
    if (patch.objetivo !== undefined) {
      const val = patch.objetivo?.trim() || null;
      fullPayload.objetivo = val;
      extrasPatch.objetivo = val;
    }
    if (patch.tags !== undefined) {
      const val = normalizeTags(patch.tags);
      fullPayload.tags = val;
      extrasPatch.tags = val;
    }
    if (patch.observacoes_medicas !== undefined) {
      const val = patch.observacoes_medicas?.trim() || null;
      fullPayload.observacoes_medicas = val;
      extrasPatch.observacoes_medicas = val;
    }
    if (patch.inativado_em !== undefined) {
      fullPayload.inativado_em = patch.inativado_em;
      extrasPatch.inativado_em = patch.inativado_em;
    }

    upsertLocalCrmExtras(athleteId, extrasPatch);

    // 1. Tentativa completa no Supabase
    const { data: updatedRow, error: updateError } = await supabase
      .from("athletes")
      .update(fullPayload)
      .eq("id", athleteId)
      .select(FULL_ATHLETE_SELECT)
      .single();

    if (!updateError && updatedRow) {
      const record = mapRowToAthleteRecord(
        updatedRow as Record<string, unknown>,
        readLocalCrmExtrasMap()
      );
      const existingLocal = readLocalFallbackAthletes();
      const updatedList = existingLocal.some((item) => item.id === athleteId)
        ? existingLocal.map((item) => (item.id === athleteId ? record : item))
        : [record, ...existingLocal];
      writeLocalFallbackAthletes(updatedList);
      void cacheAthletesLocally(updatedList);
      return { data: record, error: null };
    }

    // 2. Fallback caso as colunas CRM ainda não estejam presentes na tabela
    if (isMissingColumnOrSchemaError(updateError)) {
      let coreRow: Record<string, unknown> | null = null;
      if (Object.keys(corePayload).length > 0) {
        const { data: fallbackRow, error: coreError } = await supabase
          .from("athletes")
          .update(corePayload)
          .eq("id", athleteId)
          .select(CORE_ATHLETE_SELECT)
          .single();

        if (coreError) {
          return { data: null, error: coreError.message };
        }
        coreRow = fallbackRow as Record<string, unknown>;
      } else {
        const { data: currentRow } = await supabase
          .from("athletes")
          .select(CORE_ATHLETE_SELECT)
          .eq("id", athleteId)
          .single();
        coreRow = (currentRow as Record<string, unknown>) ?? null;
      }

      if (coreRow) {
        const record = mapRowToAthleteRecord(
          coreRow,
          readLocalCrmExtrasMap()
        );
        const existingLocal = readLocalFallbackAthletes();
        const updatedList = existingLocal.some((item) => item.id === athleteId)
          ? existingLocal.map((item) => (item.id === athleteId ? record : item))
          : [record, ...existingLocal];
        writeLocalFallbackAthletes(updatedList);
        void cacheAthletesLocally(updatedList);
        return { data: record, error: null };
      }
    }

    return {
      data: null,
      error: updateError?.message ?? "Erro ao atualizar dados do aluno.",
    };
  } catch (err) {
    console.error("[LPS Athletes] Exceção ao atualizar atleta:", err);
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
  const supabase = createClient();
  if (!supabase) {
    return { error: "Cliente Supabase não configurado." };
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { error: "Sessão não encontrada." };
    }

    const { error } = await supabase
      .from("athletes")
      .delete()
      .eq("id", athleteId);

    if (error && !isMissingTableError(error)) {
      return { error: error.message };
    }

    removeLocalCrmExtras(athleteId);

    const existingLocal = readLocalFallbackAthletes();
    const filtered = existingLocal.filter((item) => item.id !== athleteId);
    writeLocalFallbackAthletes(filtered);
    void cacheAthletesLocally(filtered);

    return { error: null };
  } catch (err) {
    console.error("[LPS Athletes] Erro na exclusão definitiva:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "Erro inesperado ao excluir definitivamente o aluno.",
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
