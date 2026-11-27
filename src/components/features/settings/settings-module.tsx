"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  CloudOff,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  User,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import {
  clearAllLocalDataOnSignOut,
  clearMediaCacheOnly,
  exportLocalBackupData,
  flushOfflineQueueToSupabase,
  getOfflineSyncDiagnostics,
  getOfflineTrainerProfile,
  recordLastSyncTimestamp,
} from "@/lib/dexie";
import {
  getCachedTrainerAvatarOffline,
  processAndUploadTrainerAvatar,
} from "@/lib/media-storage";
import {
  fetchAppointmentsFromSupabase,
  fetchTrainingCheckinsFromSupabase,
} from "@/lib/supabase/agenda";
import { fetchAllAthletesFromSupabase } from "@/lib/supabase/athletes";
import { createClient } from "@/lib/supabase/client";
import { getLocalIsoDate } from "@/lib/supabase/exercise-logs";
import {
  clearCachedTrainerProfile,
  formatTrainerNameFromParts,
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
} from "@/lib/supabase/offline-auth";
import {
  DEFAULT_BRAND_NAME,
  DEFAULT_INACTIVE_ALERT_DAYS,
  DEFAULT_LOAD_STEP_KG,
  DEFAULT_REST_SECONDS,
  DEFAULT_SESSION_MINUTES,
  DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
  DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
  fetchTrainerProfileFromSupabase,
  formatWhatsAppTemplate,
  readDevicePreferencesSync,
  saveDevicePreferencesSync,
  saveTrainerProfileOfflineFirst,
  type DevicePreferences,
} from "@/lib/supabase/trainer-profile";
import { cn } from "@/lib/utils";

type SettingsTabId =
  | "profile"
  | "operational"
  | "offline"
  | "device"
  | "security";

interface SettingsTabItem {
  id: SettingsTabId;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof User;
}

const SETTINGS_TABS: SettingsTabItem[] = [
  {
    id: "profile",
    label: "Perfil & Marca",
    shortLabel: "Perfil",
    description: "Identidade profissional, logo e canais",
    icon: User,
  },
  {
    id: "operational",
    label: "Padrões Operacionais",
    shortLabel: "Operacional",
    description: "Descanso, cargas, sessão e WhatsApp",
    icon: Sliders,
  },
  {
    id: "offline",
    label: "Central Offline & Dados",
    shortLabel: "Offline & Dados",
    description: "Fila de sincronização, backup e cache",
    icon: Database,
  },
  {
    id: "device",
    label: "Preferências do Dispositivo",
    shortLabel: "Dispositivo",
    description: "Tela ativa, alertas e visão padrão",
    icon: Smartphone,
  },
  {
    id: "security",
    label: "Conta & Segurança",
    shortLabel: "Segurança",
    description: "Credenciais e encerramento seguro",
    icon: ShieldCheck,
  },
];

const REST_PRESETS = [45, 60, 90, 120];
const LOAD_STEP_PRESETS = [1, 1.25, 2, 2.5, 5];
const SESSION_MINUTES_PRESETS = [30, 45, 60, 90];

interface ToastBanner {
  id: string;
  title: string;
  subtitle?: string;
  tone: "default" | "success" | "danger";
}

function formatDateTimePtBr(iso: string | null): string {
  if (!iso) return "Nenhuma sincronização registada";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Nenhuma sincronização registada";
  return parsed.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SettingsModule() {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeTab, setActiveTab] = useState<SettingsTabId>("profile");
  const [toast, setToast] = useState<ToastBanner | null>(null);

  // Identidade autenticada
  const [userId, setUserId] = useState<string>("");
  const [authEmail, setAuthEmail] = useState<string>("");

  // Bloco 1: Perfil Profissional & Marca
  const [fullName, setFullName] = useState<string>("");
  const [brandName, setBrandName] = useState<string>(DEFAULT_BRAND_NAME);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarPreviewSrc, setAvatarPreviewSrc] = useState<string | null>(null);
  const [cref, setCref] = useState<string>("");
  const [bio, setBio] = useState<string>("");
  const [whatsapp, setWhatsapp] = useState<string>("");
  const [instagram, setInstagram] = useState<string>("");
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);

  // Bloco 2: Padrões Operacionais
  const [defaultRestSeconds, setDefaultRestSeconds] = useState<string>(
    String(DEFAULT_REST_SECONDS)
  );
  const [loadStepKg, setLoadStepKg] = useState<string>(
    String(DEFAULT_LOAD_STEP_KG)
  );
  const [defaultSessionMinutes, setDefaultSessionMinutes] = useState<string>(
    String(DEFAULT_SESSION_MINUTES)
  );
  const [defaultHourlyRate, setDefaultHourlyRate] = useState<string>("");
  const [inactiveAlertDays, setInactiveAlertDays] = useState<string>(
    String(DEFAULT_INACTIVE_ALERT_DAYS)
  );
  const [whatsappConfirmTemplate, setWhatsappConfirmTemplate] =
    useState<string>(DEFAULT_WHATSAPP_CONFIRM_TEMPLATE);
  const [whatsappReengageTemplate, setWhatsappReengageTemplate] =
    useState<string>(DEFAULT_WHATSAPP_REENGAGE_TEMPLATE);
  const [isSavingOperational, setIsSavingOperational] =
    useState<boolean>(false);

  // Bloco 3: Central Offline & Dados
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [errorSyncCount, setErrorSyncCount] = useState<number>(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [lastSyncAtIso, setLastSyncAtIso] = useState<string | null>(null);
  const [mediaCacheCount, setMediaCacheCount] = useState<number>(0);
  const [isForcingSync, setIsForcingSync] = useState<boolean>(false);
  const [isExportingBackup, setIsExportingBackup] = useState<boolean>(false);
  const [isClearingMedia, setIsClearingMedia] = useState<boolean>(false);

  // Bloco 4: Preferências do Dispositivo
  const [devicePrefs, setDevicePrefs] = useState<DevicePreferences>({
    keepScreenAwake: false,
    restSoundAndVibration: true,
    defaultCrmViewMode: "grid",
  });
  const [wakeLockSupported, setWakeLockSupported] = useState<boolean>(true);

  // Bloco 5: Conta & Segurança
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [showPasswords, setShowPasswords] = useState<boolean>(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState<boolean>(false);
  const [logoutModalState, setLogoutModalState] = useState<{
    open: boolean;
    pendingCount: number;
  }>({ open: false, pendingCount: 0 });
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);

  const showToast = useCallback(
    (
      title: string,
      subtitle?: string,
      tone: "default" | "success" | "danger" = "default"
    ) => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
      setToast({
        id: `settings-toast-${Date.now()}`,
        title,
        subtitle,
        tone,
      });
      toastTimeoutRef.current = setTimeout(() => {
        setToast(null);
      }, 5000);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  const refreshDiagnostics = useCallback(async () => {
    const diag = await getOfflineSyncDiagnostics();
    setPendingSyncCount(diag.pendingCount);
    setErrorSyncCount(diag.errorCount);
    setLastSyncError(diag.lastErrorMessage);
    setLastSyncAtIso(diag.lastSyncAtIso);
    setMediaCacheCount(diag.mediaCacheCount);
  }, []);

  const populateFormFromProfile = useCallback(
    async (
      profile: {
        user_id: string;
        full_name?: string | null;
        brand_name: string;
        avatar_url?: string | null;
        cref?: string | null;
        bio?: string | null;
        whatsapp?: string | null;
        instagram?: string | null;
        default_rest_seconds: number;
        load_step_kg: number;
        default_session_minutes: number;
        default_hourly_rate?: number | null;
        inactive_alert_days: number;
        whatsapp_confirm_template: string;
        whatsapp_reengage_template: string;
      },
      fallbackName?: string
    ) => {
      setUserId(profile.user_id);
      setFullName(profile.full_name ?? fallbackName ?? "");
      setBrandName(profile.brand_name || DEFAULT_BRAND_NAME);
      setAvatarUrl(profile.avatar_url ?? null);
      setCref(profile.cref ?? "");
      setBio(profile.bio ?? "");
      setWhatsapp(profile.whatsapp ?? "");
      setInstagram(profile.instagram ?? "");

      setDefaultRestSeconds(
        String(profile.default_rest_seconds || DEFAULT_REST_SECONDS)
      );
      setLoadStepKg(String(profile.load_step_kg || DEFAULT_LOAD_STEP_KG));
      setDefaultSessionMinutes(
        String(profile.default_session_minutes || DEFAULT_SESSION_MINUTES)
      );
      setDefaultHourlyRate(
        profile.default_hourly_rate !== null &&
          profile.default_hourly_rate !== undefined
          ? String(profile.default_hourly_rate)
          : ""
      );
      setInactiveAlertDays(
        String(profile.inactive_alert_days || DEFAULT_INACTIVE_ALERT_DAYS)
      );
      setWhatsappConfirmTemplate(
        profile.whatsapp_confirm_template || DEFAULT_WHATSAPP_CONFIRM_TEMPLATE
      );
      setWhatsappReengageTemplate(
        profile.whatsapp_reengage_template || DEFAULT_WHATSAPP_REENGAGE_TEMPLATE
      );

      const cachedBlob = await getCachedTrainerAvatarOffline(profile.user_id);
      setAvatarPreviewSrc(cachedBlob || profile.avatar_url || null);
    },
    []
  );

  // Hidratação Offline-First imediata + Pull em segundo plano quando online
  useEffect(() => {
    let active = true;

    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    setWakeLockSupported(
      typeof navigator !== "undefined" && "wakeLock" in navigator
    );
    setDevicePrefs(readDevicePreferencesSync());

    const cachedAuth = readCachedTrainerProfile();
    if (cachedAuth) {
      setUserId(cachedAuth.id);
      setAuthEmail(cachedAuth.email);
      setFullName(cachedAuth.trainerName);
      setBrandName(cachedAuth.brandName || DEFAULT_BRAND_NAME);
      if (cachedAuth.avatarUrl) {
        setAvatarUrl(cachedAuth.avatarUrl);
        setAvatarPreviewSrc(cachedAuth.avatarUrl);
      }
    }

    async function hydrateSettings() {
      await refreshDiagnostics();

      const { profile: sessionProfile } =
        await resolveOfflineSafeTrainerSession();
      if (!active) return;

      const resolvedId = sessionProfile?.id || cachedAuth?.id || "";
      if (sessionProfile?.email) {
        setAuthEmail(sessionProfile.email);
      }
      if (resolvedId) {
        setUserId(resolvedId);
      }

      const localProfile = await getOfflineTrainerProfile(resolvedId);
      if (active && localProfile) {
        await populateFormFromProfile(
          localProfile,
          sessionProfile?.trainerName ?? cachedAuth?.trainerName
        );
      } else if (active && sessionProfile) {
        setFullName((prev) => prev || sessionProfile.trainerName);
        setBrandName(
          (prev) => prev || sessionProfile.brandName || DEFAULT_BRAND_NAME
        );
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      const remoteProfile = await fetchTrainerProfileFromSupabase();
      if (active && remoteProfile) {
        await populateFormFromProfile(
          remoteProfile,
          sessionProfile?.trainerName ?? cachedAuth?.trainerName
        );
      }
      if (active) {
        await refreshDiagnostics();
      }
    }

    void hydrateSettings();

    function handleOnline() {
      setIsOnline(true);
      void flushOfflineQueueToSupabase().then(() => {
        if (active) void refreshDiagnostics();
      });
    }

    function handleOffline() {
      setIsOnline(false);
      if (active) void refreshDiagnostics();
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [populateFormFromProfile, refreshDiagnostics]);

  const previewInitials = useMemo(() => {
    return formatTrainerNameFromParts(authEmail, fullName).initials;
  }, [authEmail, fullName]);

  const confirmPreviewText = useMemo(() => {
    return formatWhatsAppTemplate(whatsappConfirmTemplate, {
      nome: "Lucas",
      hora: "18:00",
      data: "27/11",
    });
  }, [whatsappConfirmTemplate]);

  const reengagePreviewText = useMemo(() => {
    return formatWhatsAppTemplate(whatsappReengageTemplate, {
      nome: "Lucas",
      dias: Number(inactiveAlertDays) || DEFAULT_INACTIVE_ALERT_DAYS,
    });
  }, [whatsappReengageTemplate, inactiveAlertDays]);

  async function handleAvatarFileSelected(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showToast(
        "Formato de ficheiro inválido.",
        "Selecione uma imagem JPG, PNG, WEBP ou SVG.",
        "danger"
      );
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const targetUserId =
        userId || readCachedTrainerProfile()?.id || "offline-trainer";
      const uploaded = await processAndUploadTrainerAvatar({
        userId: targetUserId,
        source: file,
      });

      setAvatarUrl(uploaded.avatarUrl);
      setAvatarPreviewSrc(uploaded.offlineDataUrl || uploaded.avatarUrl);
      await refreshDiagnostics();

      showToast(
        "Imagem processada com sucesso.",
        uploaded.uploadedToStorageBucket
          ? "Enviada para avatars/ no Supabase Storage. Clique em Salvar Perfil para aplicar."
          : "Guardada em cache local para uso offline. Clique em Salvar Perfil para aplicar.",
        "success"
      );
    } catch (err) {
      showToast(
        "Falha ao processar imagem.",
        err instanceof Error ? err.message : "Tente outra imagem.",
        "danger"
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  }

  function handleRemoveAvatar() {
    setAvatarUrl(null);
    setAvatarPreviewSrc(null);
  }

  async function handleSaveProfileBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingProfile) return;

    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      showToast(
        "Informe o seu nome profissional.",
        "O nome deve conter pelo menos 2 caracteres.",
        "danger"
      );
      return;
    }

    setIsSavingProfile(true);
    try {
      const result = await saveTrainerProfileOfflineFirst({
        user_id: userId || undefined,
        emailHint: authEmail,
        full_name: cleanName,
        brand_name: brandName.trim() || DEFAULT_BRAND_NAME,
        avatar_url: avatarUrl,
        cref: cref.trim() || null,
        bio: bio.trim() || null,
        whatsapp: whatsapp.trim() || null,
        instagram: instagram.trim() || null,
      });

      await refreshDiagnostics();

      if (result.error && isOnline) {
        showToast(
          "Perfil salvo localmente no dispositivo.",
          `Pendente na fila offline: ${result.error}`,
          "default"
        );
      } else if (result.syncedImmediately) {
        showToast(
          "Perfil e marca atualizados.",
          "Sincronizado com sucesso em public.trainer_profiles.",
          "success"
        );
      } else {
        showToast(
          "Perfil salvo em modo offline.",
          "Identidade atualizada localmente; será enviada assim que houver rede.",
          "success"
        );
      }
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleSaveOperationalBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingOperational) return;

    const restVal = Math.max(
      5,
      Math.round(Number(defaultRestSeconds) || DEFAULT_REST_SECONDS)
    );
    const stepVal = Math.max(
      0.25,
      Math.round(
        (Number(loadStepKg.replace(",", ".")) || DEFAULT_LOAD_STEP_KG) * 100
      ) / 100
    );
    const sessionVal = Math.max(
      10,
      Math.round(Number(defaultSessionMinutes) || DEFAULT_SESSION_MINUTES)
    );
    const parsedRate =
      defaultHourlyRate.trim().length > 0
        ? Number(defaultHourlyRate.replace(",", "."))
        : null;
    const rateVal =
      parsedRate !== null && Number.isFinite(parsedRate) && parsedRate >= 0
        ? Math.round(parsedRate * 100) / 100
        : null;
    const alertVal = Math.max(
      1,
      Math.round(Number(inactiveAlertDays) || DEFAULT_INACTIVE_ALERT_DAYS)
    );

    setDefaultRestSeconds(String(restVal));
    setLoadStepKg(String(stepVal));
    setDefaultSessionMinutes(String(sessionVal));
    setDefaultHourlyRate(rateVal !== null ? String(rateVal) : "");
    setInactiveAlertDays(String(alertVal));

    setIsSavingOperational(true);
    try {
      const result = await saveTrainerProfileOfflineFirst({
        user_id: userId || undefined,
        emailHint: authEmail,
        default_rest_seconds: restVal,
        load_step_kg: stepVal,
        default_session_minutes: sessionVal,
        default_hourly_rate: rateVal,
        inactive_alert_days: alertVal,
        whatsapp_confirm_template:
          whatsappConfirmTemplate.trim() || DEFAULT_WHATSAPP_CONFIRM_TEMPLATE,
        whatsapp_reengage_template:
          whatsappReengageTemplate.trim() || DEFAULT_WHATSAPP_REENGAGE_TEMPLATE,
      });

      await refreshDiagnostics();

      if (result.error && isOnline) {
        showToast(
          "Padrões aplicados localmente.",
          `Pendente na fila offline: ${result.error}`,
          "default"
        );
      } else if (result.syncedImmediately) {
        showToast(
          "Padrões operacionais salvos.",
          "Agenda e Chão de Fábrica já utilizam os novos valores.",
          "success"
        );
      } else {
        showToast(
          "Padrões salvos offline.",
          "Já ativos neste dispositivo; sincronização agendada quando online.",
          "success"
        );
      }
    } finally {
      setIsSavingOperational(false);
    }
  }

  async function handleForceSyncNow() {
    if (isForcingSync) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      showToast(
        "Dispositivo sem ligação à Internet.",
        "Conecte-se à rede para enviar a fila local e atualizar dados do Supabase.",
        "danger"
      );
      return;
    }

    setIsForcingSync(true);
    try {
      const pushRes = await flushOfflineQueueToSupabase();

      await Promise.allSettled([
        fetchTrainerProfileFromSupabase({ force: true }),
        fetchAllAthletesFromSupabase(),
        fetchAppointmentsFromSupabase({ forceRefresh: true }),
        fetchTrainingCheckinsFromSupabase({ forceRefresh: true }),
      ]);

      await recordLastSyncTimestamp();
      await refreshDiagnostics();

      if (pushRes.error) {
        showToast(
          "Sincronização concluída com alertas.",
          pushRes.error,
          "danger"
        );
      } else {
        showToast(
          "Sincronização completa concluída.",
          pushRes.flushedCount > 0
            ? `${pushRes.flushedCount} item(ns) enviado(s) e base local reconciliada com o Supabase.`
            : "Todos os dados locais e remotos estão reconciliados.",
          "success"
        );
      }
    } catch (err) {
      showToast(
        "Falha ao forçar sincronização.",
        err instanceof Error ? err.message : "Tente novamente em instantes.",
        "danger"
      );
    } finally {
      setIsForcingSync(false);
    }
  }

  async function handleExportBackupJson() {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    try {
      const payload = await exportLocalBackupData();
      const jsonString = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonString], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `lps-personal-backup-${getLocalIsoDate()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showToast(
        "Backup JSON gerado com sucesso.",
        "O ficheiro contém perfil, alunos, treinos, cargas, agenda e check-ins locais.",
        "success"
      );
    } catch (err) {
      showToast(
        "Erro ao exportar backup.",
        err instanceof Error ? err.message : "Não foi possível gerar o JSON.",
        "danger"
      );
    } finally {
      setIsExportingBackup(false);
    }
  }

  async function handleClearMediaCache() {
    if (isClearingMedia) return;
    setIsClearingMedia(true);
    try {
      const removed = await clearMediaCacheOnly();
      await refreshDiagnostics();
      showToast(
        "Cache de mídias limpo.",
        removed > 0
          ? `${removed} ficheiro(s) removido(s) de mediaCache. Dados e fila de sincronização intactos.`
          : "Nenhum ficheiro estava ocupado no cache de mídias.",
        "success"
      );
    } catch (err) {
      showToast(
        "Erro ao limpar cache de mídias.",
        err instanceof Error ? err.message : "Tente novamente.",
        "danger"
      );
    } finally {
      setIsClearingMedia(false);
    }
  }

  function handleUpdateDevicePref(patch: Partial<DevicePreferences>) {
    const updated = saveDevicePreferencesSync(patch);
    setDevicePrefs(updated);
    showToast(
      "Preferência aplicada neste dispositivo.",
      undefined,
      "success"
    );
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isUpdatingPassword) return;

    if (newPassword.length < 6) {
      showToast(
        "Senha muito curta.",
        "A nova palavra-passe deve possuir pelo menos 6 caracteres.",
        "danger"
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      showToast(
        "As senhas não coincidem.",
        "Confirme exatamente a mesma palavra-passe nos dois campos.",
        "danger"
      );
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      showToast(
        "Alteração de senha requer conexão.",
        "Conecte-se à Internet para atualizar a sua credencial no Supabase Auth.",
        "danger"
      );
      return;
    }

    const supabase = createClient();
    if (!supabase) {
      showToast("Cliente Supabase não configurado.", undefined, "danger");
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        showToast("Não foi possível alterar a senha.", error.message, "danger");
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      showToast(
        "Senha alterada com sucesso.",
        "Sua nova credencial já está ativa no Supabase Auth.",
        "success"
      );
    } catch (err) {
      showToast(
        "Erro ao comunicar com o servidor.",
        err instanceof Error ? err.message : "Tente novamente.",
        "danger"
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  }

  async function handleInitiateSafeLogout() {
    const diag = await getOfflineSyncDiagnostics();
    setPendingSyncCount(diag.pendingCount);
    setLogoutModalState({
      open: true,
      pendingCount: diag.pendingCount,
    });
  }

  async function handleSyncBeforeLogout() {
    if (!isOnline) {
      showToast(
        "Sem conexão para sincronizar.",
        "Restabeleça a Internet antes de enviar os itens pendentes.",
        "danger"
      );
      return;
    }

    setIsForcingSync(true);
    try {
      const res = await flushOfflineQueueToSupabase();
      await refreshDiagnostics();
      setLogoutModalState({
        open: true,
        pendingCount: res.remainingCount,
      });
      if (res.remainingCount === 0) {
        showToast(
          "Fila sincronizada com sucesso.",
          "Agora pode encerrar a sessão sem risco de perda de dados.",
          "success"
        );
      } else {
        showToast(
          "Ainda restam itens pendentes.",
          res.error ?? "Verifique a Central Offline antes de sair.",
          "danger"
        );
      }
    } finally {
      setIsForcingSync(false);
    }
  }

  async function handleConfirmSafeLogout() {
    if (isSigningOut) return;
    setIsSigningOut(true);

    try {
      const supabase = createClient();
      if (supabase) {
        const onlineNow =
          typeof navigator !== "undefined" ? navigator.onLine : false;
        await Promise.race([
          supabase.auth.signOut({ scope: onlineNow ? "global" : "local" }),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]).catch(() => {});
      }

      await clearAllLocalDataOnSignOut();
      clearCachedTrainerProfile();

      try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const key = window.localStorage.key(i);
          if (key && key.startsWith("sb-")) {
            window.localStorage.removeItem(key);
          }
        }
      } catch {
        // Ignore storage restrictions
      }

      setLogoutModalState({ open: false, pendingCount: 0 });
      router.replace("/auth");
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10">
      {/* Cabeçalho Dark Matte Minimalista */}
      <header className="flex flex-col gap-3 border-b border-zinc-800/85 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
            Configurações LPS
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-100">
            Perfil, Operação & Dados
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Personalize sua marca, ajustes padrões de prescrição e gerencie a
            camada Offline-First.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold",
              isOnline
                ? "border-zinc-800 bg-zinc-900 text-zinc-200"
                : "border-amber-500/40 bg-amber-950/40 text-amber-300"
            )}
          >
            {isOnline ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-gold" />
                <span>Online</span>
              </>
            ) : (
              <>
                <CloudOff className="h-3.5 w-3.5 text-amber-400" />
                <span>Modo Offline</span>
              </>
            )}
          </span>

          {pendingSyncCount > 0 ? (
            <button
              type="button"
              onClick={() => setActiveTab("offline")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold/35 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/15"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{pendingSyncCount} na fila</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Barra de Abas Horizontal Deslizável no Mobile */}
      <div className="-mx-4 overflow-x-auto border-b border-zinc-800/80 px-4 pb-3 lg:hidden">
        <div
          role="tablist"
          aria-label="Secções de Configurações"
          className="flex min-w-max items-center gap-2"
        >
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors",
                  isActive
                    ? "border-gold bg-gold text-zinc-950"
                    : "border-zinc-800/90 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                )}
              >
                <Icon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    isActive ? "text-zinc-950" : "text-gold"
                  )}
                />
                <span>{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Layout Principal: Navegação Lateral à Esquerda (Desktop) + Conteúdo à Direita */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr] lg:items-start">
        {/* Navegação Lateral Interna (Apenas Desktop) */}
        <aside
          aria-label="Secções de Configurações"
          className="hidden lg:block lg:sticky lg:top-6"
        >
          <nav className="space-y-1.5 rounded-2xl border border-zinc-800/85 bg-zinc-900/50 p-2.5">
            {SETTINGS_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                    isActive
                      ? "border-gold/50 bg-zinc-950 text-zinc-100"
                      : "border-transparent text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200"
                  )}
                >
                  <div
                    className={cn(
                      "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                      isActive
                        ? "border-gold bg-gold text-zinc-950"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "truncate text-xs font-bold",
                        isActive ? "text-zinc-100" : "text-zinc-300"
                      )}
                    >
                      {tab.label}
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                      {tab.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Painel de Conteúdo */}
        <section className="min-w-0">
          {/* BLOCO 1 — PERFIL PROFISSIONAL & MARCA */}
          {activeTab === "profile" ? (
            <form
              onSubmit={handleSaveProfileBlock}
              className="space-y-6 rounded-2xl border border-zinc-800/85 bg-zinc-900/45 p-5 sm:p-6"
            >
              <div className="border-b border-zinc-800/80 pb-4">
                <h2 className="text-base font-bold text-zinc-100">
                  Perfil Profissional & Marca
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Estes dados identificam sua consultoria no cabeçalho e menu do
                  sistema, funcionando também sem internet.
                </p>
              </div>

              {/* Avatar / Logo */}
              <div className="flex flex-col gap-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-gold/45 bg-zinc-900 text-lg font-bold text-gold">
                    {avatarPreviewSrc ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={avatarPreviewSrc}
                        alt={fullName || "Avatar do Treinador"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      previewInitials
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-100">
                      Foto Profissional ou Logo da Marca
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Compressão automática e cache local imediato em{" "}
                      <code className="text-zinc-300">avatars/</code>.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3.5 py-2 text-xs font-semibold text-gold transition-colors hover:bg-gold/15 disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                    <span>
                      {isUploadingAvatar
                        ? "A processar..."
                        : avatarPreviewSrc
                          ? "Trocar Imagem"
                          : "Carregar Foto / Logo"}
                    </span>
                  </button>

                  {avatarPreviewSrc ? (
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Campos Principais */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <LpsInput
                  id="settings-full-name"
                  label="Nome Profissional"
                  placeholder="Ex: Rodrigo Silva"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />

                <LpsInput
                  id="settings-brand-name"
                  label="Nome da Marca / Consultoria"
                  placeholder="LPS Personal"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                />

                <LpsInput
                  id="settings-cref"
                  label="CREF (Opcional)"
                  placeholder="Ex: 012345-G/SP"
                  value={cref}
                  onChange={(e) => setCref(e.target.value)}
                />

                <LpsInput
                  id="settings-whatsapp"
                  label="WhatsApp Profissional"
                  placeholder="Ex: (11) 99999-9999"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                />

                <div className="sm:col-span-2">
                  <LpsInput
                    id="settings-instagram"
                    label="Instagram Profissional"
                    placeholder="Ex: @rodrigosilva.personal"
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label
                    htmlFor="settings-bio"
                    className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Bio Curta / Especialidade
                  </label>
                  <textarea
                    id="settings-bio"
                    rows={3}
                    placeholder="Ex: Especialista em hipertrofia, biomecânica aplicada e reabilitação funcional."
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-gold focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-zinc-800/80 pt-4">
                <GoldButton
                  type="submit"
                  variant="primary"
                  isLoading={isSavingProfile}
                  loadingLabel="A salvar perfil"
                  icon={<Save className="h-4 w-4" />}
                >
                  Salvar Perfil & Marca
                </GoldButton>
              </div>
            </form>
          ) : null}

          {/* BLOCO 2 — PADRÕES OPERACIONAIS */}
          {activeTab === "operational" ? (
            <form
              onSubmit={handleSaveOperationalBlock}
              className="space-y-6 rounded-2xl border border-zinc-800/85 bg-zinc-900/45 p-5 sm:p-6"
            >
              <div className="border-b border-zinc-800/80 pb-4">
                <h2 className="text-base font-bold text-zinc-100">
                  Padrões Operacionais
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                   Valores aplicados automaticamente no Chão de Fábrica, novos
                  agendamentos, Radar de Retenção e mensagens rápidas.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {/* Descanso Padrão */}
                <div className="space-y-2 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="op-rest-seconds"
                      className="text-xs font-semibold uppercase tracking-wider text-zinc-300"
                    >
                      Descanso Padrão (s)
                    </label>
                    <Clock className="h-4 w-4 text-gold" />
                  </div>
                  <input
                    id="op-rest-seconds"
                    type="number"
                    min={5}
                    max={600}
                    step={5}
                    value={defaultRestSeconds}
                    onChange={(e) => setDefaultRestSeconds(e.target.value)}
                    className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {REST_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setDefaultRestSeconds(String(sec))}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          Number(defaultRestSeconds) === sec
                            ? "border-gold bg-gold/15 text-gold"
                            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                        )}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                {/* Incremento de Carga */}
                <div className="space-y-2 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="op-load-step"
                      className="text-xs font-semibold uppercase tracking-wider text-zinc-300"
                    >
                      Incremento de Carga (kg)
                    </label>
                    <Sliders className="h-4 w-4 text-gold" />
                  </div>
                  <input
                    id="op-load-step"
                    type="number"
                    min={0.25}
                    max={50}
                    step={0.25}
                    value={loadStepKg}
                    onChange={(e) => setLoadStepKg(e.target.value)}
                    className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {LOAD_STEP_PRESETS.map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => setLoadStepKg(String(step))}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          Number(loadStepKg) === step
                            ? "border-gold bg-gold/15 text-gold"
                            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                        )}
                      >
                        +{step} kg
                      </button>
                    ))}
                  </div>
                </div>

                {/* Duração Padrão da Sessão */}
                <div className="space-y-2 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <label
                    htmlFor="op-session-minutes"
                    className="block text-xs font-semibold uppercase tracking-wider text-zinc-300"
                  >
                    Duração Padrão da Sessão (min)
                  </label>
                  <input
                    id="op-session-minutes"
                    type="number"
                    min={10}
                    max={240}
                    step={5}
                    value={defaultSessionMinutes}
                    onChange={(e) => setDefaultSessionMinutes(e.target.value)}
                    className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {SESSION_MINUTES_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDefaultSessionMinutes(String(mins))}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          Number(defaultSessionMinutes) === mins
                            ? "border-gold bg-gold/15 text-gold"
                            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                        )}
                      >
                        {mins} min
                      </button>
                    ))}
                  </div>
                </div>

                {/* Valor Padrão da Hora-Aula + Prazo Radar */}
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="op-hourly-rate"
                      className="block text-xs font-semibold uppercase tracking-wider text-zinc-300"
                    >
                      Valor Hora-Aula (R$ • Opcional)
                    </label>
                    <input
                      id="op-hourly-rate"
                      type="number"
                      min={0}
                      step={5}
                      placeholder="Ex: 150.00"
                      value={defaultHourlyRate}
                      onChange={(e) => setDefaultHourlyRate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 placeholder:text-zinc-600 focus:border-gold focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="op-inactive-days"
                      className="block text-xs font-semibold uppercase tracking-wider text-zinc-300"
                    >
                      Alerta Radar de Sumidos (Dias sem treino)
                    </label>
                    <input
                      id="op-inactive-days"
                      type="number"
                      min={1}
                      max={60}
                      value={inactiveAlertDays}
                      onChange={(e) => setInactiveAlertDays(e.target.value)}
                      className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Templates Editáveis de WhatsApp */}
              <div className="space-y-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-gold" />
                    <h3 className="text-sm font-bold text-zinc-100">
                      Templates Rápidos de WhatsApp
                    </h3>
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    Variáveis suportadas:{" "}
                    <code className="text-gold">{"{nome}"}</code>,{" "}
                    <code className="text-gold">{"{hora}"}</code>,{" "}
                    <code className="text-gold">{"{dias}"}</code>
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="tpl-confirm"
                      className="text-xs font-semibold text-zinc-300"
                    >
                      Confirmação de Atendimento (Agenda)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setWhatsappConfirmTemplate(
                          DEFAULT_WHATSAPP_CONFIRM_TEMPLATE
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-gold"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Padrão</span>
                    </button>
                  </div>
                  <textarea
                    id="tpl-confirm"
                    rows={2}
                    value={whatsappConfirmTemplate}
                    onChange={(e) => setWhatsappConfirmTemplate(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Prévia: <span className="text-zinc-300">{confirmPreviewText}</span>
                  </p>
                </div>

                <div className="space-y-2 border-t border-zinc-800/70 pt-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="tpl-reengage"
                      className="text-xs font-semibold text-zinc-300"
                    >
                      Reengajamento (Radar de Alunos Sumidos)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setWhatsappReengageTemplate(
                          DEFAULT_WHATSAPP_REENGAGE_TEMPLATE
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-gold"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Padrão</span>
                    </button>
                  </div>
                  <textarea
                    id="tpl-reengage"
                    rows={2}
                    value={whatsappReengageTemplate}
                    onChange={(e) =>
                      setWhatsappReengageTemplate(e.target.value)
                    }
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Prévia: <span className="text-zinc-300">{reengagePreviewText}</span>
                  </p>
                </div>
              </div>

              <div className="flex justify-end border-t border-zinc-800/80 pt-4">
                <GoldButton
                  type="submit"
                  variant="primary"
                  isLoading={isSavingOperational}
                  loadingLabel="A salvar padrões"
                  icon={<Save className="h-4 w-4" />}
                >
                  Salvar Padrões Operacionais
                </GoldButton>
              </div>
            </form>
          ) : null}

          {/* BLOCO 3 — CENTRAL OFFLINE & DADOS */}
          {activeTab === "offline" ? (
            <div className="space-y-6 rounded-2xl border border-zinc-800/85 bg-zinc-900/45 p-5 sm:p-6">
              <div className="border-b border-zinc-800/80 pb-4">
                <h2 className="text-base font-bold text-zinc-100">
                  Central Offline & Dados
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Diagnóstico em tempo real do banco local IndexedDB (Dexie v6),
                  fila de sincronização e cópia de segurança.
                </p>
              </div>

              {/* Métricas de Diagnóstico */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-zinc-800/85 bg-zinc-950/80 p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Estado da Rede
                  </span>
                  <div className="mt-2 flex items-center gap-2">
                    {isOnline ? (
                      <>
                        <Wifi className="h-4 w-4 text-emerald-400" />
                        <span className="text-sm font-bold text-zinc-100">
                          Conectado ao Supabase
                        </span>
                      </>
                    ) : (
                      <>
                        <CloudOff className="h-4 w-4 text-amber-400" />
                        <span className="text-sm font-bold text-amber-300">
                          Operando Offline
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/85 bg-zinc-950/80 p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Fila syncQueue
                  </span>
                  <p className="mt-2 text-sm font-bold text-zinc-100">
                    {pendingSyncCount} pendente(s){" "}
                    <span
                      className={cn(
                        "text-xs font-medium",
                        errorSyncCount > 0 ? "text-red-400" : "text-zinc-500"
                      )}
                    >
                      • {errorSyncCount} com erro
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800/85 bg-zinc-950/80 p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Última Sincronização
                  </span>
                  <p className="mt-2 truncate text-xs font-semibold text-zinc-200">
                    {formatDateTimePtBr(lastSyncAtIso)}
                  </p>
                </div>
              </div>

              {lastSyncError ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-900/60 bg-red-950/35 p-3.5 text-xs text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <div>
                    <p className="font-semibold">
                      Último alerta registado na fila:
                    </p>
                    <p className="mt-0.5 text-red-200/85">{lastSyncError}</p>
                  </div>
                </div>
              ) : null}

              {/* 3 Ações da Central Offline */}
              <div className="space-y-3">
                <div className="flex flex-col gap-3 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">
                      Forçar Sincronização Agora
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Envia todas as alterações pendentes (Push) e reconcilia os
                      dados remotos (Pull).
                    </p>
                  </div>
                  <GoldButton
                    type="button"
                    variant="primary"
                    isLoading={isForcingSync}
                    loadingLabel="A sincronizar"
                    onClick={() => void handleForceSyncNow()}
                    icon={<RefreshCw className="h-4 w-4" />}
                    className="shrink-0"
                  >
                    Sincronizar Agora
                  </GoldButton>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">
                      Exportar Backup Local (JSON)
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Baixa uma cópia integral com perfil, alunos, treinos,
                      histórico de cargas, agenda e check-ins.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isExportingBackup}
                    onClick={() => void handleExportBackupJson()}
                    className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-50"
                  >
                    <Download className="h-4 w-4 text-gold" />
                    <span>
                      {isExportingBackup
                        ? "A gerar JSON..."
                        : "Exportar Backup (JSON)"}
                    </span>
                  </button>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-zinc-100">
                        Limpar Cache de Mídias
                      </p>
                      <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
                        {mediaCacheCount} item(ns)
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Libera espaço removendo apenas miniaturas offline (
                      <code className="text-zinc-300">mediaCache</code>), sem
                      apagar dados nem a fila de sincronização.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isClearingMedia}
                    onClick={() => void handleClearMediaCache()}
                    className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-300 transition-colors hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                  >
                    <HardDrive className="h-4 w-4 text-zinc-400" />
                    <span>
                      {isClearingMedia ? "A limpar..." : "Limpar Mídias"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* BLOCO 4 — PREFERÊNCIAS DO DISPOSITIVO */}
          {activeTab === "device" ? (
            <div className="space-y-6 rounded-2xl border border-zinc-800/85 bg-zinc-900/45 p-5 sm:p-6">
              <div className="border-b border-zinc-800/80 pb-4">
                <h2 className="text-base font-bold text-zinc-100">
                  Preferências deste Dispositivo
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Ajustes ergonómicos guardados localmente neste telemóvel ou
                  computador.
                </p>
              </div>

              <div className="space-y-3">
                {/* Toggle 1: Screen Wake Lock */}
                <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-zinc-100">
                        Manter Tela Ligada no Treino
                      </p>
                      {!wakeLockSupported ? (
                        <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-500">
                          Não suportado neste navegador
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Impede o bloqueio automático do ecrã ao operar o Chão de
                      Fábrica (<code className="text-zinc-300">/factory-floor</code>).
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={devicePrefs.keepScreenAwake}
                    onClick={() =>
                      handleUpdateDevicePref({
                        keepScreenAwake: !devicePrefs.keepScreenAwake,
                      })
                    }
                    className={cn(
                      "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors",
                      devicePrefs.keepScreenAwake
                        ? "border-gold bg-gold"
                        : "border-zinc-700 bg-zinc-900"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-5 w-5 transform rounded-full transition-transform",
                        devicePrefs.keepScreenAwake
                          ? "translate-x-6 bg-zinc-950"
                          : "translate-x-1 bg-zinc-400"
                      )}
                    />
                  </button>
                </div>

                {/* Toggle 2: Som e Vibração */}
                <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Volume2 className="h-4 w-4 text-gold" />
                      <p className="text-sm font-semibold text-zinc-100">
                        Som e Vibração ao Finalizar Descanso
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Dispara alerta sonoro discreto e vibração tátil quando o
                      cronómetro de descanso chega a zero.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={devicePrefs.restSoundAndVibration}
                    onClick={() =>
                      handleUpdateDevicePref({
                        restSoundAndVibration:
                          !devicePrefs.restSoundAndVibration,
                      })
                    }
                    className={cn(
                      "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors",
                      devicePrefs.restSoundAndVibration
                        ? "border-gold bg-gold"
                        : "border-zinc-700 bg-zinc-900"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-5 w-5 transform rounded-full transition-transform",
                        devicePrefs.restSoundAndVibration
                          ? "translate-x-6 bg-zinc-950"
                          : "translate-x-1 bg-zinc-400"
                      )}
                    />
                  </button>
                </div>

                {/* Seletor 3: Visualização padrão do CRM */}
                <div className="flex flex-col gap-3 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">
                      Visualização Padrão do CRM de Alunos
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Escolha como a lista de Atletas & Alunos abre por padrão
                      neste dispositivo.
                    </p>
                  </div>

                  <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateDevicePref({ defaultCrmViewMode: "grid" })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                        devicePrefs.defaultCrmViewMode === "grid"
                          ? "bg-gold text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      <span>Cards</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateDevicePref({ defaultCrmViewMode: "list" })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                        devicePrefs.defaultCrmViewMode === "list"
                          ? "bg-gold text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      <List className="h-3.5 w-3.5" />
                      <span>Lista</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* BLOCO 5 — CONTA & SEGURANÇA */}
          {activeTab === "security" ? (
            <div className="space-y-6 rounded-2xl border border-zinc-800/85 bg-zinc-900/45 p-5 sm:p-6">
              <div className="border-b border-zinc-800/80 pb-4">
                <h2 className="text-base font-bold text-zinc-100">
                  Conta & Segurança
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Credenciais autenticadas via Supabase Auth e encerramento
                  seguro de sessão neste dispositivo.
                </p>
              </div>

              {/* E-mail Autenticado */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-gold">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      E-mail Autenticado
                    </span>
                    <p className="truncate text-sm font-bold text-zinc-100">
                      {authEmail || "Sessão local autenticada"}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Ativa
                </span>
              </div>

              {/* Alterar Senha */}
              <form
                onSubmit={handleChangePassword}
                className="space-y-4 rounded-xl border border-zinc-800/85 bg-zinc-950/70 p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-100">
                    Alterar Palavra-passe
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowPasswords((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-gold"
                  >
                    {showPasswords ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Ocultar</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span>Mostrar</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <LpsInput
                    id="security-new-password"
                    label="Nova Palavra-passe"
                    type={showPasswords ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Mínimo de 6 caracteres"
                    icon={Lock}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <LpsInput
                    id="security-confirm-password"
                    label="Confirmar Nova Palavra-passe"
                    type={showPasswords ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Repita a nova palavra-passe"
                    icon={Lock}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <GoldButton
                    type="submit"
                    variant="secondary"
                    isLoading={isUpdatingPassword}
                    loadingLabel="A atualizar senha"
                    icon={<Lock className="h-4 w-4" />}
                  >
                    Atualizar Senha
                  </GoldButton>
                </div>
              </form>

              {/* Sair com Segurança */}
              <div className="flex flex-col gap-3 rounded-xl border border-red-900/45 bg-red-950/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-zinc-100">
                    Sair com Segurança
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Verifica pendências na{" "}
                    <code className="text-zinc-300">syncQueue</code> antes de
                    encerrar a sessão e limpar o armazenamento local deste
                    dispositivo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleInitiateSafeLogout()}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-2 text-xs font-bold text-red-200 transition-colors hover:bg-red-900/50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sair com Segurança</span>
                </button>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {/* Modal de Confirmação de Logout Seguro (Verifica syncQueue) */}
      <AnimatePresence>
        {logoutModalState.open ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar saída com segurança"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() =>
                !isSigningOut &&
                setLogoutModalState({ open: false, pendingCount: 0 })
              }
              className="fixed inset-0 bg-zinc-950/85 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                      logoutModalState.pendingCount > 0
                        ? "border-amber-500/45 bg-amber-950/50 text-amber-300"
                        : "border-zinc-800 bg-zinc-900 text-gold"
                    )}
                  >
                    {logoutModalState.pendingCount > 0 ? (
                      <AlertTriangle className="h-5 w-5" />
                    ) : (
                      <LogOut className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-zinc-100">
                      {logoutModalState.pendingCount > 0
                        ? "Atenção: Alterações Pendentes"
                        : "Encerrar Sessão com Segurança"}
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Limpeza de credenciais e base local IndexedDB
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() =>
                    setLogoutModalState({ open: false, pendingCount: 0 })
                  }
                  className="rounded-lg p-1.5 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {logoutModalState.pendingCount > 0 ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3.5 text-xs leading-relaxed text-amber-200">
                  Existem{" "}
                  <strong>
                    {logoutModalState.pendingCount} alteração(ões)
                  </strong>{" "}
                  na fila offline (<code className="text-amber-100">syncQueue</code>)
                  que ainda não foram enviadas ao Supabase. Se sair agora, o
                  IndexedDB local será limpo e essas alterações não enviadas
                  serão descartadas.
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-zinc-300">
                  Todas as alterações locais já estão sincronizadas (0 itens na{" "}
                  <code className="text-zinc-200">syncQueue</code>). Ao
                  confirmar, sua sessão será encerrada e os dados em cache neste
                  dispositivo serão limpos com segurança.
                </p>
              )}

              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
                {logoutModalState.pendingCount > 0 && isOnline ? (
                  <GoldButton
                    type="button"
                    variant="primary"
                    isLoading={isForcingSync}
                    loadingLabel="A sincronizar"
                    onClick={() => void handleSyncBeforeLogout()}
                    icon={<RefreshCw className="h-4 w-4" />}
                  >
                    Sincronizar Antes
                  </GoldButton>
                ) : null}

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() =>
                    setLogoutModalState({ open: false, pendingCount: 0 })
                  }
                  className="min-h-[42px] rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-300 hover:text-zinc-100"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => void handleConfirmSafeLogout()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-red-500/45 bg-red-950/70 px-4 py-2 text-xs font-bold text-red-200 transition-colors hover:bg-red-900/70 disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>
                    {isSigningOut
                      ? "A encerrar..."
                      : logoutModalState.pendingCount > 0
                        ? "Sair Mesmo Assim"
                        : "Confirmar Saída"}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Toast Feedback Discreto */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className={cn(
              "fixed bottom-24 right-4 z-50 flex max-w-sm items-start gap-3 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl lg:bottom-6 lg:right-6",
              toast.tone === "danger"
                ? "border-red-900/70 bg-zinc-950/95 text-red-200"
                : toast.tone === "success"
                  ? "border-gold/45 bg-zinc-950/95 text-zinc-100"
                  : "border-zinc-800 bg-zinc-950/95 text-zinc-200"
            )}
          >
            {toast.tone === "danger" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
            )}
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-bold">{toast.title}</p>
              {toast.subtitle ? (
                <p className="mt-0.5 text-zinc-400">{toast.subtitle}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-zinc-500 hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
