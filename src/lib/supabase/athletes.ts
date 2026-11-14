import { cacheAthletesLocally } from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import type { AthleteRecord, AthleteStatus } from "@/types/lps";

export const ATHLETES_UPDATED_EVENT = "lps:athletes-updated";
export const ATHLETE_SELECTED_EVENT = "lps:athlete-selected";
const LOCAL_ATHLETES_KEY = "lps_fallback_athletes";

export function notifyAthletesUpdated(activeCount: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ count: number }>(ATHLETES_UPDATED_EVENT, {
      detail: { count: activeCount },
    })
  );
}

export function notifyAthleteSelected(athleteId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ athleteId: string }>(ATHLETE_SELECTED_EVENT, {
      detail: { athleteId },
    })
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

export async function fetchAthletesFromSupabase(): Promise<AthleteRecord[]> {
  const supabase = createClient();
  if (!supabase) return readLocalFallbackAthletes();

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return readLocalFallbackAthletes();

    const { data: rows, error } = await supabase
      .from("athletes")
      .select("id, trainer_id, name, email, status, created_at")
      .eq("trainer_id", user.id)
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(rows)) {
      const mapped: AthleteRecord[] = rows.map((row) => ({
        id: String(row.id),
        trainer_id: String(row.trainer_id ?? user.id),
        name: String(row.name),
        email: String(row.email),
        status: row.status === "inativo" ? "inativo" : "ativo",
        created_at: String(row.created_at ?? new Date().toISOString()),
      }));
      writeLocalFallbackAthletes(mapped);
      void cacheAthletesLocally(mapped);
      return mapped;
    }
  } catch (err) {
    console.error("[LPS Athletes] Erro ao buscar atletas:", err);
  }

  const localFallback = readLocalFallbackAthletes();
  if (localFallback.length > 0) {
    void cacheAthletesLocally(localFallback);
  }
  return localFallback;
}

interface CreateAthleteInput {
  name: string;
  email: string;
}

export async function createAthleteInSupabase(
  input: CreateAthleteInput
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

    // 1. Primary path: Insert into public.athletes table protected by RLS
    const { data: insertedRow, error: insertError } = await supabase
      .from("athletes")
      .insert({
        trainer_id: user.id,
        name: trimmedName,
        email: trimmedEmail,
        status: "ativo",
      })
      .select("id, trainer_id, name, email, status, created_at")
      .single();

    if (!insertError && insertedRow) {
      const record: AthleteRecord = {
        id: String(insertedRow.id),
        trainer_id: String(insertedRow.trainer_id ?? user.id),
        name: String(insertedRow.name),
        email: String(insertedRow.email),
        status: insertedRow.status === "inativo" ? "inativo" : "ativo",
        created_at: String(insertedRow.created_at ?? new Date().toISOString()),
      };

      const existingLocal = readLocalFallbackAthletes();
      const mergedLocal = [
        record,
        ...existingLocal.filter((a) => a.id !== record.id),
      ];
      writeLocalFallbackAthletes(mergedLocal);
      void cacheAthletesLocally(mergedLocal);

      return { data: record, error: null };
    }

    // 2. Resilient local fallback if public.athletes migration hasn't been executed yet
    const errCode = insertError?.code ?? "";
    const errMsg = (insertError?.message ?? "").toLowerCase();
    const isMissingTable =
      errCode === "42P01" ||
      errCode === "PGRST205" ||
      errMsg.includes("could not find the table") ||
      errMsg.includes("relation") ||
      errMsg.includes("does not exist");

    if (isMissingTable) {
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
      };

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

export async function updateAthleteStatusInSupabase(
  athleteId: string,
  nextStatus: AthleteStatus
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

    await supabase
      .from("athletes")
      .update({ status: nextStatus })
      .eq("id", athleteId)
      .eq("trainer_id", user.id);

    const existingLocal = readLocalFallbackAthletes();
    if (existingLocal.length > 0) {
      const updatedList = existingLocal.map((item) =>
        item.id === athleteId ? { ...item, status: nextStatus } : item
      );
      writeLocalFallbackAthletes(updatedList);
    }

    return { error: null };
  } catch (err) {
    console.error("[LPS Athletes] Erro ao atualizar status:", err);
    return {
      error:
        err instanceof Error ? err.message : "Erro ao atualizar status do atleta.",
    };
  }
}
