import {
  enqueueOfflineProfileMutation,
  flushOfflineQueueToSupabase,
  getOfflineTrainerProfile,
  lpsOfflineDb,
  recordLastSyncTimestamp,
  saveOfflineTrainerProfileSnapshot,
} from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import {
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
  saveCachedTrainerProfileCustom,
} from "@/lib/supabase/offline-auth";
import type { TrainerProfileRecord } from "@/types/lps";

export const DEFAULT_BRAND_NAME = "LPS Personal";
export const DEFAULT_REST_SECONDS = 60;
export const DEFAULT_LOAD_STEP_KG = 2.0;
export const DEFAULT_SESSION_MINUTES = 60;
export const DEFAULT_INACTIVE_ALERT_DAYS = 5;
export const DEFAULT_WHATSAPP_CONFIRM_TEMPLATE =
  "Fala {nome}, confirmado nosso treino hoje às {hora}?";
export const DEFAULT_WHATSAPP_REENGAGE_TEMPLATE =
  "Fala {nome}, tudo certo? Vi que faz uns dias sem treino por aqui, bora retomar?";

const OPERATIONAL_DEFAULTS_STORAGE_KEY = "lps_operational_defaults_v1";
export const OPERATIONAL_DEFAULTS_UPDATED_EVENT =
  "lps:operational-defaults-updated";

const PREF_WAKE_LOCK_KEY = "lps_pref_wake_lock";
const PREF_REST_SOUND_VIBRATE_KEY = "lps_pref_rest_sound_vibrate";
export const PREF_CRM_VIEW_MODE_KEY = "lps_athletes_view_mode";
export const DEVICE_PREFERENCES_UPDATED_EVENT =
  "lps:device-preferences-updated";

export interface OperationalDefaults {
  defaultRestSeconds: number;
  loadStepKg: number;
  defaultSessionMinutes: number;
  defaultHourlyRate: number | null;
  inactiveAlertDays: number;
  whatsappConfirmTemplate: string;
  whatsappReengageTemplate: string;
}

export interface DevicePreferences {
  keepScreenAwake: boolean;
  restSoundAndVibration: boolean;
  defaultCrmViewMode: "grid" | "list";
}

let inFlightProfilePull: Promise<TrainerProfileRecord | null> | null = null;
let lastProfilePullTimestamp = 0;
const PROFILE_PULL_COOLDOWN_MS = 10000;

function isMissingProfileTableError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const code = (err.code ?? "").toUpperCase();
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("trainer_profiles") ||
    msg.includes("does not exist")
  );
}

export function getDefaultOperationalDefaults(): OperationalDefaults {
  return {
    defaultRestSeconds: DEFAULT_REST_SECONDS,
    loadStepKg: DEFAULT_LOAD_STEP_KG,
    defaultSessionMinutes: DEFAULT_SESSION_MINUTES,
    defaultHourlyRate: null,
    inactiveAlertDays: DEFAULT_INACTIVE_ALERT_DAYS,
    whatsappConfirmTemplate: DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
    whatsappReengageTemplate: DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
  };
}

export function extractOperationalDefaultsFromProfile(
  profile?: Partial<TrainerProfileRecord> | null
): OperationalDefaults {
  const rest = Number(profile?.default_rest_seconds);
  const step = Number(profile?.load_step_kg);
  const mins = Number(profile?.default_session_minutes);
  const rate =
    profile?.default_hourly_rate !== null &&
    profile?.default_hourly_rate !== undefined &&
    Number.isFinite(Number(profile.default_hourly_rate))
      ? Number(profile.default_hourly_rate)
      : null;
  const alertDays = Number(profile?.inactive_alert_days);

  return {
    defaultRestSeconds:
      Number.isFinite(rest) && rest >= 5 ? Math.round(rest) : DEFAULT_REST_SECONDS,
    loadStepKg:
      Number.isFinite(step) && step > 0
        ? Math.round(step * 100) / 100
        : DEFAULT_LOAD_STEP_KG,
    defaultSessionMinutes:
      Number.isFinite(mins) && mins >= 10
        ? Math.round(mins)
        : DEFAULT_SESSION_MINUTES,
    defaultHourlyRate: rate,
    inactiveAlertDays:
      Number.isFinite(alertDays) && alertDays >= 1
        ? Math.round(alertDays)
        : DEFAULT_INACTIVE_ALERT_DAYS,
    whatsappConfirmTemplate:
      profile?.whatsapp_confirm_template &&
      profile.whatsapp_confirm_template.trim().length > 0
        ? profile.whatsapp_confirm_template.trim()
        : DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
    whatsappReengageTemplate:
      profile?.whatsapp_reengage_template &&
      profile.whatsapp_reengage_template.trim().length > 0
        ? profile.whatsapp_reengage_template.trim()
        : DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
  };
}

export function readOperationalDefaultsSync(): OperationalDefaults {
  if (typeof window === "undefined") {
    return getDefaultOperationalDefaults();
  }
  try {
    const raw = window.localStorage.getItem(OPERATIONAL_DEFAULTS_STORAGE_KEY);
    if (!raw) return getDefaultOperationalDefaults();
    const parsed = JSON.parse(raw) as Partial<OperationalDefaults>;
    return {
      defaultRestSeconds:
        typeof parsed.defaultRestSeconds === "number" &&
        parsed.defaultRestSeconds >= 5
          ? parsed.defaultRestSeconds
          : DEFAULT_REST_SECONDS,
      loadStepKg:
        typeof parsed.loadStepKg === "number" && parsed.loadStepKg > 0
          ? parsed.loadStepKg
          : DEFAULT_LOAD_STEP_KG,
      defaultSessionMinutes:
        typeof parsed.defaultSessionMinutes === "number" &&
        parsed.defaultSessionMinutes >= 10
          ? parsed.defaultSessionMinutes
          : DEFAULT_SESSION_MINUTES,
      defaultHourlyRate:
        typeof parsed.defaultHourlyRate === "number"
          ? parsed.defaultHourlyRate
          : null,
      inactiveAlertDays:
        typeof parsed.inactiveAlertDays === "number" &&
        parsed.inactiveAlertDays >= 1
          ? parsed.inactiveAlertDays
          : DEFAULT_INACTIVE_ALERT_DAYS,
      whatsappConfirmTemplate:
        typeof parsed.whatsappConfirmTemplate === "string" &&
        parsed.whatsappConfirmTemplate.trim().length > 0
          ? parsed.whatsappConfirmTemplate
          : DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
      whatsappReengageTemplate:
        typeof parsed.whatsappReengageTemplate === "string" &&
        parsed.whatsappReengageTemplate.trim().length > 0
          ? parsed.whatsappReengageTemplate
          : DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
    };
  } catch {
    return getDefaultOperationalDefaults();
  }
}

export function cacheOperationalDefaultsSync(
  profile: Partial<TrainerProfileRecord>
): OperationalDefaults {
  const defaults = extractOperationalDefaultsFromProfile(profile);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        OPERATIONAL_DEFAULTS_STORAGE_KEY,
        JSON.stringify(defaults)
      );
      window.dispatchEvent(
        new CustomEvent(OPERATIONAL_DEFAULTS_UPDATED_EVENT, {
          detail: { defaults },
        })
      );
    } catch {
      // Ignore storage quota warnings
    }
  }
  return defaults;
}

export function formatWhatsAppTemplate(
  template: string,
  variables: {
    nome: string;
    hora?: string;
    data?: string;
    dias?: number;
  }
): string {
  const base = (template || "").trim();
  if (!base) return "";

  return base
    .replace(/\{nome\}/gi, variables.nome || "Aluno")
    .replace(/\{hora\}/gi, variables.hora || "")
    .replace(/\{data\}/gi, variables.data || "")
    .replace(/\{dias\}/gi, variables.dias !== undefined ? String(variables.dias) : "");
}

export function readDevicePreferencesSync(): DevicePreferences {
  if (typeof window === "undefined") {
    return {
      keepScreenAwake: false,
      restSoundAndVibration: true,
      defaultCrmViewMode: "grid",
    };
  }

  try {
    const rawWake = window.localStorage.getItem(PREF_WAKE_LOCK_KEY);
    const rawSound = window.localStorage.getItem(PREF_REST_SOUND_VIBRATE_KEY);
    const rawCrm = window.localStorage.getItem(PREF_CRM_VIEW_MODE_KEY);

    return {
      keepScreenAwake: rawWake === "true",
      restSoundAndVibration: rawSound === null ? true : rawSound === "true",
      defaultCrmViewMode: rawCrm === "list" ? "list" : "grid",
    };
  } catch {
    return {
      keepScreenAwake: false,
      restSoundAndVibration: true,
      defaultCrmViewMode: "grid",
    };
  }
}

export function saveDevicePreferencesSync(
  next: Partial<DevicePreferences>
): DevicePreferences {
  const current = readDevicePreferencesSync();
  const merged: DevicePreferences = {
    keepScreenAwake:
      typeof next.keepScreenAwake === "boolean"
        ? next.keepScreenAwake
        : current.keepScreenAwake,
    restSoundAndVibration:
      typeof next.restSoundAndVibration === "boolean"
        ? next.restSoundAndVibration
        : current.restSoundAndVibration,
    defaultCrmViewMode:
      next.defaultCrmViewMode === "list" || next.defaultCrmViewMode === "grid"
        ? next.defaultCrmViewMode
        : current.defaultCrmViewMode,
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        PREF_WAKE_LOCK_KEY,
        String(merged.keepScreenAwake)
      );
      window.localStorage.setItem(
        PREF_REST_SOUND_VIBRATE_KEY,
        String(merged.restSoundAndVibration)
      );
      window.localStorage.setItem(
        PREF_CRM_VIEW_MODE_KEY,
        merged.defaultCrmViewMode
      );
      window.dispatchEvent(
        new CustomEvent(DEVICE_PREFERENCES_UPDATED_EVENT, {
          detail: { preferences: merged },
        })
      );
    } catch {
      // Ignore storage write errors
    }
  }

  return merged;
}

export function buildDefaultTrainerProfile(params: {
  userId: string;
  fullName?: string | null;
  brandName?: string | null;
  avatarUrl?: string | null;
}): TrainerProfileRecord {
  const nowIso = new Date().toISOString();
  return {
    user_id: params.userId || "offline-trainer",
    full_name: params.fullName ?? null,
    brand_name:
      params.brandName && params.brandName.trim()
        ? params.brandName.trim()
        : DEFAULT_BRAND_NAME,
    avatar_url: params.avatarUrl ?? null,
    cref: null,
    bio: null,
    whatsapp: null,
    instagram: null,
    default_rest_seconds: DEFAULT_REST_SECONDS,
    load_step_kg: DEFAULT_LOAD_STEP_KG,
    default_session_minutes: DEFAULT_SESSION_MINUTES,
    default_hourly_rate: null,
    inactive_alert_days: DEFAULT_INACTIVE_ALERT_DAYS,
    whatsapp_confirm_template: DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
    whatsapp_reengage_template: DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function normalizeRemoteProfileRow(
  row: Record<string, unknown>
): TrainerProfileRecord {
  const nowIso = new Date().toISOString();
  return {
    user_id: String(row.user_id ?? ""),
    full_name:
      typeof row.full_name === "string" ? row.full_name : null,
    brand_name:
      typeof row.brand_name === "string" && row.brand_name.trim()
        ? row.brand_name
        : DEFAULT_BRAND_NAME,
    avatar_url:
      typeof row.avatar_url === "string" ? row.avatar_url : null,
    cref: typeof row.cref === "string" ? row.cref : null,
    bio: typeof row.bio === "string" ? row.bio : null,
    whatsapp: typeof row.whatsapp === "string" ? row.whatsapp : null,
    instagram: typeof row.instagram === "string" ? row.instagram : null,
    default_rest_seconds: Number(row.default_rest_seconds) || DEFAULT_REST_SECONDS,
    load_step_kg: Number(row.load_step_kg) || DEFAULT_LOAD_STEP_KG,
    default_session_minutes:
      Number(row.default_session_minutes) || DEFAULT_SESSION_MINUTES,
    default_hourly_rate:
      row.default_hourly_rate !== null &&
      row.default_hourly_rate !== undefined &&
      Number.isFinite(Number(row.default_hourly_rate))
        ? Number(row.default_hourly_rate)
        : null,
    inactive_alert_days:
      Number(row.inactive_alert_days) || DEFAULT_INACTIVE_ALERT_DAYS,
    whatsapp_confirm_template:
      typeof row.whatsapp_confirm_template === "string" &&
      row.whatsapp_confirm_template.trim()
        ? row.whatsapp_confirm_template
        : DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
    whatsapp_reengage_template:
      typeof row.whatsapp_reengage_template === "string" &&
      row.whatsapp_reengage_template.trim()
        ? row.whatsapp_reengage_template
        : DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
    created_at:
      typeof row.created_at === "string" ? row.created_at : nowIso,
    updated_at:
      typeof row.updated_at === "string" ? row.updated_at : nowIso,
  };
}

/**
 * Sincroniza instantaneamente o estado local de identidade (localStorage) e padrões operacionais
 * para que AppShell, Sidebar, Drawer, Agenda e Chão de Fábrica reflitam sem depender de rede.
 */
export function syncLocalCachesFromTrainerProfile(
  profile: TrainerProfileRecord,
  emailHint?: string | null
): void {
  const existingCached = readCachedTrainerProfile();
  saveCachedTrainerProfileCustom({
    id: profile.user_id || existingCached?.id || "offline-trainer",
    email: emailHint ?? existingCached?.email ?? "",
    fullName: profile.full_name ?? existingCached?.trainerName ?? "Treinador LPS",
    brandName: profile.brand_name || DEFAULT_BRAND_NAME,
    avatarUrl: profile.avatar_url ?? null,
  });
  cacheOperationalDefaultsSync(profile);
}

/**
 * Pull reconciliado de public.trainer_profiles com trava de concorrência e cooldown (zero loops).
 */
export async function fetchTrainerProfileFromSupabase(options?: {
  force?: boolean;
}): Promise<TrainerProfileRecord | null> {
  const force = Boolean(options?.force);

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return getOfflineTrainerProfile(readCachedTrainerProfile()?.id);
  }

  const now = Date.now();
  if (
    !force &&
    lastProfilePullTimestamp > 0 &&
    now - lastProfilePullTimestamp < PROFILE_PULL_COOLDOWN_MS
  ) {
    return getOfflineTrainerProfile(readCachedTrainerProfile()?.id);
  }

  if (inFlightProfilePull) {
    return inFlightProfilePull;
  }

  inFlightProfilePull = (async () => {
    try {
      await flushOfflineQueueToSupabase();

      const supabase = createClient();
      if (!supabase) {
        return getOfflineTrainerProfile(readCachedTrainerProfile()?.id);
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const authUser = sessionData.session?.user ?? null;
      if (!authUser) {
        return getOfflineTrainerProfile(readCachedTrainerProfile()?.id);
      }

      // Se ainda houver mutação pendente de perfil na syncQueue, preserva a escrita local otimista
      const pendingProfileMutation = await lpsOfflineDb.syncQueue
        .get(`sync-profile-${authUser.id}`)
        .catch(() => undefined);
      if (pendingProfileMutation) {
        return (
          pendingProfileMutation.profileSnapshot ??
          (await getOfflineTrainerProfile(authUser.id))
        );
      }

      const { data, error } = await supabase
        .from("trainer_profiles")
        .select("*")
        .eq("user_id", authUser.id)
        .maybeSingle();

      if (error) {
        if (!isMissingProfileTableError(error)) {
          console.error(
            "[LPS TrainerProfile] Erro ao consultar public.trainer_profiles:",
            error
          );
        }
        return getOfflineTrainerProfile(authUser.id);
      }

      lastProfilePullTimestamp = Date.now();
      await recordLastSyncTimestamp();

      if (!data) {
        const localExisting = await getOfflineTrainerProfile(authUser.id);
        if (localExisting) {
          cacheOperationalDefaultsSync(localExisting);
          return localExisting;
        }

        const cachedAuth = readCachedTrainerProfile();
        const seeded = buildDefaultTrainerProfile({
          userId: authUser.id,
          fullName:
            (typeof authUser.user_metadata?.full_name === "string" &&
              authUser.user_metadata.full_name) ||
            cachedAuth?.trainerName ||
            null,
          brandName: cachedAuth?.brandName || DEFAULT_BRAND_NAME,
          avatarUrl: cachedAuth?.avatarUrl ?? null,
        });
        await saveOfflineTrainerProfileSnapshot(seeded);
        cacheOperationalDefaultsSync(seeded);
        return seeded;
      }

      const remoteProfile = normalizeRemoteProfileRow(
        data as Record<string, unknown>
      );
      await saveOfflineTrainerProfileSnapshot(remoteProfile);
      syncLocalCachesFromTrainerProfile(remoteProfile, authUser.email);
      return remoteProfile;
    } catch (err) {
      console.error(
        "[LPS TrainerProfile] Exceção durante pull de trainer_profiles:",
        err
      );
      return getOfflineTrainerProfile(readCachedTrainerProfile()?.id);
    } finally {
      inFlightProfilePull = null;
    }
  })();

  return inFlightProfilePull;
}

/**
 * Escrita 100% Offline-First do Perfil & Padrões Operacionais:
 * 1. Escrita otimista imediata no IndexedDB (trainerProfiles + syncQueue profile_upsert)
 * 2. Sincronização instantânea no localStorage (lps_cached_trainer_profile + lps_operational_defaults_v1)
 * 3. Push imediato se online via flushOfflineQueueToSupabase()
 */
export async function saveTrainerProfileOfflineFirst(
  input: Partial<TrainerProfileRecord> & { emailHint?: string | null }
): Promise<{
  profile: TrainerProfileRecord;
  syncedImmediately: boolean;
  error: string | null;
}> {
  const { profile: sessionProfile } = await resolveOfflineSafeTrainerSession();
  const cached = readCachedTrainerProfile();

  const resolvedUserId =
    input.user_id ||
    sessionProfile?.id ||
    cached?.id ||
    "offline-trainer";

  const existingLocal = await getOfflineTrainerProfile(resolvedUserId);
  const nowIso = new Date().toISOString();

  const nextProfile: TrainerProfileRecord = {
    user_id: resolvedUserId,
    full_name:
      input.full_name !== undefined
        ? input.full_name
        : (existingLocal?.full_name ?? sessionProfile?.trainerName ?? null),
    brand_name:
      input.brand_name !== undefined && input.brand_name.trim().length > 0
        ? input.brand_name.trim()
        : (existingLocal?.brand_name || DEFAULT_BRAND_NAME),
    avatar_url:
      input.avatar_url !== undefined
        ? input.avatar_url
        : (existingLocal?.avatar_url ?? null),
    cref:
      input.cref !== undefined ? input.cref : (existingLocal?.cref ?? null),
    bio: input.bio !== undefined ? input.bio : (existingLocal?.bio ?? null),
    whatsapp:
      input.whatsapp !== undefined
        ? input.whatsapp
        : (existingLocal?.whatsapp ?? null),
    instagram:
      input.instagram !== undefined
        ? input.instagram
        : (existingLocal?.instagram ?? null),
    default_rest_seconds:
      input.default_rest_seconds !== undefined
        ? Math.max(5, Math.round(Number(input.default_rest_seconds) || DEFAULT_REST_SECONDS))
        : (existingLocal?.default_rest_seconds ?? DEFAULT_REST_SECONDS),
    load_step_kg:
      input.load_step_kg !== undefined
        ? Math.max(0.25, Math.round((Number(input.load_step_kg) || DEFAULT_LOAD_STEP_KG) * 100) / 100)
        : (existingLocal?.load_step_kg ?? DEFAULT_LOAD_STEP_KG),
    default_session_minutes:
      input.default_session_minutes !== undefined
        ? Math.max(10, Math.round(Number(input.default_session_minutes) || DEFAULT_SESSION_MINUTES))
        : (existingLocal?.default_session_minutes ?? DEFAULT_SESSION_MINUTES),
    default_hourly_rate:
      input.default_hourly_rate !== undefined
        ? input.default_hourly_rate !== null &&
          Number.isFinite(Number(input.default_hourly_rate))
          ? Number(input.default_hourly_rate)
          : null
        : (existingLocal?.default_hourly_rate ?? null),
    inactive_alert_days:
      input.inactive_alert_days !== undefined
        ? Math.max(1, Math.round(Number(input.inactive_alert_days) || DEFAULT_INACTIVE_ALERT_DAYS))
        : (existingLocal?.inactive_alert_days ?? DEFAULT_INACTIVE_ALERT_DAYS),
    whatsapp_confirm_template:
      input.whatsapp_confirm_template !== undefined &&
      input.whatsapp_confirm_template.trim().length > 0
        ? input.whatsapp_confirm_template.trim()
        : (existingLocal?.whatsapp_confirm_template ||
          DEFAULT_WHATSAPP_CONFIRM_TEMPLATE),
    whatsapp_reengage_template:
      input.whatsapp_reengage_template !== undefined &&
      input.whatsapp_reengage_template.trim().length > 0
        ? input.whatsapp_reengage_template.trim()
        : (existingLocal?.whatsapp_reengage_template ||
          DEFAULT_WHATSAPP_REENGAGE_TEMPLATE),
    created_at: existingLocal?.created_at || nowIso,
    updated_at: nowIso,
  };

  // 1. Escrita otimista no IndexedDB + fila syncQueue
  await enqueueOfflineProfileMutation(nextProfile);

  // 2. Atualização instantânea no localStorage e emissão de eventos globais
  syncLocalCachesFromTrainerProfile(
    nextProfile,
    input.emailHint ?? sessionProfile?.email ?? cached?.email ?? ""
  );

  // 3. Push imediato caso online
  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;
  if (!isOnline) {
    return {
      profile: nextProfile,
      syncedImmediately: false,
      error: null,
    };
  }

  const flushRes = await flushOfflineQueueToSupabase();
  const refreshedLocal =
    (await getOfflineTrainerProfile(resolvedUserId)) ?? nextProfile;

  return {
    profile: refreshedLocal,
    syncedImmediately: flushRes.remainingCount === 0,
    error: flushRes.error,
  };
}
