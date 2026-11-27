import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

const CACHED_TRAINER_STORAGE_KEY = "lps_cached_trainer_profile";
export const TRAINER_PROFILE_UPDATED_EVENT = "lps:trainer-profile-updated";
const AUTH_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidAuthUuid(value?: string | null): boolean {
  return typeof value === "string" && AUTH_UUID_REGEX.test(value.trim());
}

export function getCachedTrainerUserId(): string {
  const id = readCachedTrainerProfile()?.id?.trim() ?? "";
  return isValidAuthUuid(id) ? id : "";
}

/**
 * Obtém de forma rápida e não-bloqueante o user.id da sessão Supabase autenticada.
 * Retorna null se não houver sessão ativa (evitando requisições 401/403 sob RLS estrito).
 */
export async function getActiveSupabaseSessionUserId(
  supabase: SupabaseClient | null,
  timeoutMs = 2500
): Promise<string | null> {
  if (!supabase) return null;
  try {
    const res = await Promise.race([
      supabase.auth.getSession(),
      new Promise<"timeout">((resolve) =>
        setTimeout(() => resolve("timeout"), timeoutMs)
      ),
    ]);
    if (res === "timeout") {
      return null;
    }
    const uid = res.data.session?.user?.id ?? null;
    return uid && isValidAuthUuid(uid) ? uid : null;
  } catch {
    return null;
  }
}

export interface CachedTrainerProfile {
  id: string;
  email: string;
  trainerName: string;
  initials: string;
  brandName?: string;
  avatarUrl?: string | null;
  customSynced?: boolean;
  updatedAt: number;
}

export function formatTrainerNameFromParts(
  email?: string | null,
  fullName?: string | null
): { trainerName: string; initials: string; email: string } {
  const cleanEmail = (email ?? "").trim();
  const cleanName =
    fullName && fullName.trim().length > 0
      ? fullName.trim()
      : cleanEmail
        ? (cleanEmail.split("@")[0] ?? "Treinador LPS")
            .replace(/[._-]+/g, " ")
            .replace(/\b\w/g, (char) => char.toUpperCase())
        : "Treinador LPS";

  const parts = cleanName.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : cleanName.slice(0, 2).toUpperCase() || "LP";

  return {
    trainerName: cleanName,
    initials,
    email: cleanEmail,
  };
}

export function readCachedTrainerProfile(): CachedTrainerProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHED_TRAINER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedTrainerProfile>;
    if (!parsed || typeof parsed.trainerName !== "string") return null;
    return {
      id: String(parsed.id ?? ""),
      email: String(parsed.email ?? ""),
      trainerName: parsed.trainerName,
      initials: String(parsed.initials ?? "LP"),
      brandName:
        typeof parsed.brandName === "string" && parsed.brandName.trim()
          ? parsed.brandName.trim()
          : "LPS Personal",
      avatarUrl:
        typeof parsed.avatarUrl === "string" && parsed.avatarUrl.trim()
          ? parsed.avatarUrl
          : null,
      customSynced: Boolean(parsed.customSynced),
      updatedAt: Number(parsed.updatedAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

export function notifyTrainerProfileUpdated(
  profile: CachedTrainerProfile
): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent(TRAINER_PROFILE_UPDATED_EVENT, {
        detail: { profile },
      })
    );
  } catch {
    // Ignore event dispatch restrictions
  }
}

export function saveCachedTrainerProfileCustom(params: {
  id: string;
  email?: string | null;
  fullName?: string | null;
  brandName?: string | null;
  avatarUrl?: string | null;
}): CachedTrainerProfile {
  const existing = readCachedTrainerProfile();
  const effectiveEmail =
    (params.email ?? existing?.email ?? "").trim();
  const formatted = formatTrainerNameFromParts(
    effectiveEmail,
    params.fullName ?? existing?.trainerName ?? null
  );
  const effectiveBrand =
    params.brandName && params.brandName.trim().length > 0
      ? params.brandName.trim()
      : existing?.brandName || "LPS Personal";

  const profile: CachedTrainerProfile = {
    id: params.id || existing?.id || "offline-trainer",
    email: formatted.email,
    trainerName: formatted.trainerName,
    initials: formatted.initials,
    brandName: effectiveBrand,
    avatarUrl:
      params.avatarUrl !== undefined
        ? params.avatarUrl
        : (existing?.avatarUrl ?? null),
    customSynced: true,
    updatedAt: Date.now(),
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        CACHED_TRAINER_STORAGE_KEY,
        JSON.stringify(profile)
      );
    } catch {
      // Ignore storage quota warnings
    }
    notifyTrainerProfileUpdated(profile);
  }

  return profile;
}

export function saveCachedTrainerProfileFromUser(
  user: Pick<User, "id" | "email" | "user_metadata">
): CachedTrainerProfile {
  const existing = readCachedTrainerProfile();
  const sameUserWithCustom =
    existing && existing.id === user.id && existing.customSynced;

  const metaName =
    (sameUserWithCustom && existing.trainerName) ||
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
    (typeof user.user_metadata?.display_name === "string" &&
      user.user_metadata.display_name) ||
    null;

  const formatted = formatTrainerNameFromParts(user.email, metaName);
  const profile: CachedTrainerProfile = {
    id: user.id,
    email: formatted.email,
    trainerName: formatted.trainerName,
    initials: formatted.initials,
    brandName: sameUserWithCustom
      ? existing.brandName || "LPS Personal"
      : "LPS Personal",
    avatarUrl: sameUserWithCustom ? (existing.avatarUrl ?? null) : null,
    customSynced: Boolean(sameUserWithCustom),
    updatedAt: Date.now(),
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        CACHED_TRAINER_STORAGE_KEY,
        JSON.stringify(profile)
      );
    } catch {
      // Ignore storage quota warnings
    }
  }

  return profile;
}

export function clearCachedTrainerProfile(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CACHED_TRAINER_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

export function hasLocalSupabaseAuthArtifact(): boolean {
  if (typeof window === "undefined") return false;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith("sb-") && key.includes("auth-token")) {
        return true;
      }
    }
    if (typeof document !== "undefined" && document.cookie.includes("sb-")) {
      return true;
    }
  } catch {
    // Ignore storage inspection restrictions
  }
  return false;
}

/**
 * Valida a sessão do treinador sem bloquear a interface nem tentar renovar JWT sem rede:
 * - Se navigator.onLine === false: utiliza exclusivamente o cache local (0ms).
 * - Se navigator.onLine === true: consulta getSession() com timeout curto e atualiza o cache local.
 */
export async function resolveOfflineSafeTrainerSession(): Promise<{
  isAuthenticated: boolean;
  profile: CachedTrainerProfile | null;
}> {
  const cached = readCachedTrainerProfile();
  const hasArtifact = hasLocalSupabaseAuthArtifact();
  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;

  if (!isOnline) {
    if (cached) {
      return { isAuthenticated: true, profile: cached };
    }
    if (hasArtifact) {
      return {
        isAuthenticated: true,
        profile: {
          id: "offline-trainer",
          email: "",
          trainerName: "Treinador LPS",
          initials: "LP",
          brandName: "LPS Personal",
          avatarUrl: null,
          updatedAt: Date.now(),
        },
      };
    }
    return { isAuthenticated: false, profile: null };
  }

  const supabase = createClient();
  if (!supabase) {
    return {
      isAuthenticated: Boolean(cached || hasArtifact),
      profile: cached,
    };
  }

  try {
    const sessionPromise = supabase.auth.getSession();
    const timeoutPromise = new Promise<"timeout">((resolve) => {
      setTimeout(() => resolve("timeout"), 2500);
    });

    const raceResult = await Promise.race([sessionPromise, timeoutPromise]);

    if (raceResult === "timeout") {
      return {
        isAuthenticated: Boolean(cached || hasArtifact),
        profile: cached,
      };
    }

    if (raceResult.error) {
      const msg = raceResult.error.message.toLowerCase();
      const isNetworkFailure =
        msg.includes("fetch") ||
        msg.includes("network") ||
        msg.includes("retryable");
      if (isNetworkFailure && (cached || hasArtifact)) {
        return { isAuthenticated: true, profile: cached };
      }
    }

    const user = raceResult.data.session?.user ?? null;
    if (user) {
      const updatedProfile = saveCachedTrainerProfileFromUser(user);
      return { isAuthenticated: true, profile: updatedProfile };
    }

    clearCachedTrainerProfile();
    return { isAuthenticated: false, profile: null };
  } catch {
    if (cached || hasArtifact) {
      return { isAuthenticated: true, profile: cached };
    }
    return { isAuthenticated: false, profile: null };
  }
}
