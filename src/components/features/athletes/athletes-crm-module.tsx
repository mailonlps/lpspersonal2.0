"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Info,
  LayoutGrid,
  List,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  ShieldAlert,
  Tag,
  Target,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AthleteFormModal } from "@/components/features/athletes/athlete-form-modal";
import { AthleteProfileSlideover } from "@/components/features/athletes/athlete-profile-slideover";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import {
  ATHLETES_UPDATED_EVENT,
  INACTIVE_RETENTION_DAYS,
  archiveAthleteInSupabase,
  areAthleteListsEqual,
  buildCleanWhatsAppUrl,
  calculateInactiveDaysRemaining,
  calculateDaysUntilPermanentDeletion,
  deduplicateAndSortAthletes,
  deleteAthletePermanentlyFromSupabase,
  fetchAllAthletesFromSupabase,
  formatDatePtBr,
  formatInactiveCountdown,
  notifyAthleteSelected,
  notifyAthletesUpdated,
  readCachedAthletesSync,
  restoreAthleteInSupabase,
} from "@/lib/supabase/athletes";
import {
  flushOfflineQueueToSupabase,
  getOfflineAthletes,
} from "@/lib/dexie";
import {
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
} from "@/lib/supabase/offline-auth";
import { DEVICE_PREFERENCES_UPDATED_EVENT } from "@/lib/supabase/trainer-profile";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

type StatusTab = "ativo" | "inativo";
type ViewMode = "grid" | "list";

const VIEW_MODE_STORAGE_KEY = "lps_athletes_view_mode";

interface AthletesCrmModuleProps {
  initialAthletes: AthleteRecord[];
  trainerName: string;
}

interface ToastNotification {
  id: string;
  message: string;
  submessage?: string;
  tone: "default" | "warning" | "danger" | "success";
  undoAthleteId?: string;
}

type MobileInfoSheetState =
  | {
      type: "medical";
      athleteName: string;
      restriction: string;
    }
  | {
      type: "tags";
      athleteName: string;
      hiddenTags: string[];
      allTags: string[];
    }
  | null;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function MedicalAlertTooltip({
  text,
  placement = "top",
  onTap,
}: {
  text: string;
  placement?: "top" | "bottom";
  onTap?: () => void;
}) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="group/med relative inline-flex shrink-0"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onTap?.();
        }}
        aria-label={`Alerta médico: ${text}`}
        className="inline-flex h-8 w-8 cursor-default items-center justify-center rounded-lg border border-red-500/45 bg-red-500/15 text-red-400 transition-colors hover:border-red-400 hover:bg-red-500/25 active:scale-95 focus:outline-none focus:ring-2 focus:ring-red-500/40 md:h-7 md:w-7"
      >
        <AlertTriangle className="h-4 w-4 md:h-3.5 md:w-3.5" />
      </button>

      {/* Desktop Hover Tooltip (touch devices use Tap -> Bottom Sheet) */}
      <div
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-50 hidden w-64 scale-95 rounded-xl border border-red-500/45 bg-zinc-950/95 p-3 text-left opacity-0 shadow-2xl backdrop-blur-xl transition-all duration-150 md:block group-hover/med:scale-100 group-hover/med:opacity-100 group-focus-within/med:scale-100 group-focus-within/med:opacity-100",
          placement === "top"
            ? "bottom-full right-0 mb-2 origin-bottom-right"
            : "top-full left-0 mt-2 origin-top-left"
        )}
      >
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-red-400">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>Restrição Médica</span>
        </div>
        <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-zinc-200">
          {text}
        </p>
      </div>
    </div>
  );
}

function LimitedTagsRow({
  tags,
  placement = "top",
  onOverflowTap,
}: {
  tags?: string[];
  placement?: "top" | "bottom";
  onOverflowTap?: (hiddenTags: string[], allTags: string[]) => void;
}) {
  const list = tags ?? [];
  if (list.length === 0) {
    return (
      <span className="text-[11px] italic text-zinc-600">Sem tags</span>
    );
  }

  const visibleTags = list.slice(0, 2);
  const hiddenTags = list.slice(2);
  const overflowCount = hiddenTags.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visibleTags.map((tag) => (
        <span
          key={tag}
          className="inline-flex max-w-[130px] truncate rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-semibold text-gold"
        >
          {tag}
        </span>
      ))}
      {overflowCount > 0 ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="group/tags relative inline-flex shrink-0"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOverflowTap?.(hiddenTags, list);
            }}
            aria-label={`Mais ${overflowCount} tags: ${hiddenTags.join(", ")}`}
            className="inline-flex cursor-default items-center rounded-md border border-zinc-700/90 bg-zinc-900 px-2 py-0.5 text-[10px] font-bold text-zinc-300 transition-colors hover:border-gold/50 hover:text-gold active:scale-95 focus:outline-none focus:ring-2 focus:ring-gold/30"
          >
            +{overflowCount}
          </button>

          {/* Desktop Hover Tooltip (touch devices use Tap -> Bottom Sheet) */}
          <div
            role="tooltip"
            className={cn(
              "pointer-events-none absolute left-0 z-50 hidden w-52 scale-95 rounded-xl border border-gold/40 bg-zinc-950/95 p-2.5 text-left opacity-0 shadow-2xl backdrop-blur-xl transition-all duration-150 md:block group-hover/tags:scale-100 group-hover/tags:opacity-100 group-focus-within/tags:scale-100 group-focus-within/tags:opacity-100",
              placement === "top"
                ? "bottom-full mb-2 origin-bottom-left"
                : "top-full mt-2 origin-top-left"
            )}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gold">
              <Tag className="h-3 w-3 shrink-0" />
              <span>Outras Tags</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {hiddenTags.map((hiddenTag) => (
                <span
                  key={hiddenTag}
                  className="inline-flex rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-100"
                >
                  {hiddenTag}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AthletesCrmModule({
  initialAthletes,
  trainerName,
}: AthletesCrmModuleProps) {
  const router = useRouter();
  const athleteSelection = useAthleteSelection();
  const athleteSelectionRef = useRef(athleteSelection);

  useEffect(() => {
    athleteSelectionRef.current = athleteSelection;
  }, [athleteSelection]);

  const [athletes, setAthletes] = useState<AthleteRecord[]>(() => {
    if (initialAthletes && initialAthletes.length > 0) {
      return deduplicateAndSortAthletes(initialAthletes);
    }
    return deduplicateAndSortAthletes(readCachedAthletesSync());
  });
  const [isLoading, setIsLoading] = useState<boolean>(
    initialAthletes.length === 0
  );
  const [activeTab, setActiveTab] = useState<StatusTab>("ativo");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  // Slide-over & Modals
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(
    null
  );
  const [isFormModalOpen, setIsFormModalOpen] = useState<boolean>(false);
  const [editingAthlete, setEditingAthlete] = useState<AthleteRecord | null>(
    null
  );
  const [pendingHardDelete, setPendingHardDelete] =
    useState<AthleteRecord | null>(null);
  const [isDeletingPermanent, setIsDeletingPermanent] =
    useState<boolean>(false);
  const [busyAthleteId, setBusyAthleteId] = useState<string | null>(null);
  const [mobileInfoSheet, setMobileInfoSheet] =
    useState<MobileInfoSheetState>(null);

  useEffect(() => {
    function handleSheetEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && mobileInfoSheet) {
        setMobileInfoSheet(null);
      }
    }
    if (mobileInfoSheet) {
      window.addEventListener("keydown", handleSheetEscape);
    }
    return () => window.removeEventListener("keydown", handleSheetEscape);
  }, [mobileInfoSheet]);

  // Toast with Undo
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (nextToast: Omit<ToastNotification, "id">, durationMs = 7000) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({ ...nextToast, id: `toast-${Date.now()}` });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Hydrate viewMode preference from localStorage
  useEffect(() => {
    function syncStoredViewMode() {
      try {
        const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
        if (saved === "grid" || saved === "list") {
          setViewMode(saved);
        }
      } catch {
        // Ignore storage restrictions
      }
    }

    syncStoredViewMode();
    window.addEventListener(
      DEVICE_PREFERENCES_UPDATED_EVENT,
      syncStoredViewMode
    );
    return () => {
      window.removeEventListener(
        DEVICE_PREFERENCES_UPDATED_EVENT,
        syncStoredViewMode
      );
    };
  }, []);

  function handleChangeViewMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage write errors
    }
  }

  const [displayTrainerName, setDisplayTrainerName] =
    useState<string>(trainerName);

  // Hydrate inicial (montagem única) com leitura Dexie imediata + Pull Supabase somente se online
  useEffect(() => {
    let isMounted = true;

    const cachedTrainer = readCachedTrainerProfile();
    if (cachedTrainer?.trainerName) {
      setDisplayTrainerName(cachedTrainer.trainerName);
    }
    void resolveOfflineSafeTrainerSession().then(({ profile }) => {
      if (isMounted && profile?.trainerName) {
        setDisplayTrainerName(profile.trainerName);
      }
    });

    async function initAthletes() {
      // 1. Leitura imediata do cache local Dexie (zero delay)
      const localCached = await getOfflineAthletes("all").catch(() => []);
      if (isMounted && localCached.length > 0) {
        const dedupedLocal = deduplicateAndSortAthletes(localCached);
        setAthletes((prev) =>
          areAthleteListsEqual(prev, dedupedLocal) ? prev : dedupedLocal
        );
        setIsLoading(false);
      }

      // Se estiver sem rede, encerra imediatamente usando apenas os dados locais do Dexie
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (isMounted) setIsLoading(false);
        return;
      }

      // 2. Fetch remoto Supabase único em background quando online
      try {
        const remote = await fetchAllAthletesFromSupabase();
        if (isMounted) {
          const dedupedRemote = deduplicateAndSortAthletes(remote);
          setAthletes((prev) => {
            if (areAthleteListsEqual(prev, dedupedRemote)) return prev;
            return dedupedRemote;
          });

          const activeOnly = dedupedRemote.filter((a) => a.status === "ativo");
          const currentActive = athleteSelectionRef.current?.athletes ?? [];
          if (!areAthleteListsEqual(currentActive, activeOnly)) {
            athleteSelectionRef.current?.setAthletes(activeOnly);
          }
        }
      } catch (err) {
        console.warn("[CRM Sync] Executando em modo offline:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void initAthletes();

    // Listener para mutações locais disparadas por modais/slide-over: lê APENAS do IndexedDB (zero fetch remoto)
    function handleAthletesUpdated() {
      void getOfflineAthletes("all").then((data) => {
        if (isMounted) {
          const deduped = deduplicateAndSortAthletes(data);
          setAthletes((prev) => {
            if (areAthleteListsEqual(prev, deduped)) return prev;
            return deduped;
          });
        }
      });
    }

    // Listener de reconexão de rede
    function handleOnline() {
      void flushOfflineQueueToSupabase().then(() => {
        void fetchAllAthletesFromSupabase({ forceRefresh: true }).then((remote) => {
          if (isMounted) {
            const dedupedRemote = deduplicateAndSortAthletes(remote);
            setAthletes((prev) => {
              if (areAthleteListsEqual(prev, dedupedRemote)) return prev;
              return dedupedRemote;
            });
          }
        });
      });
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);

    return () => {
      isMounted = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
    };
  }, []); // Dependência vazia: executa EXATAMENTE UMA VEZ na montagem!

  const broadcastActiveList = useCallback(
    (nextFullList: AthleteRecord[]) => {
      const deduped = deduplicateAndSortAthletes(nextFullList);
      const activeOnly = deduped.filter((item) => item.status === "ativo");
      athleteSelectionRef.current?.setAthletes(activeOnly);
      notifyAthletesUpdated(activeOnly.length);
    },
    []
  );

  // Derived lists & counts
  const activeCount = useMemo(
    () => athletes.filter((a) => a.status === "ativo").length,
    [athletes]
  );
  const inactiveCount = useMemo(
    () => athletes.filter((a) => a.status === "inativo").length,
    [athletes]
  );

  const filteredAthletes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return athletes
      .filter((athlete) => athlete.status === activeTab)
      .filter((athlete) => {
        if (!q) return true;
        const tagsJoined = (athlete.tags ?? []).join(" ").toLowerCase();
        return (
          athlete.name.toLowerCase().includes(q) ||
          athlete.email.toLowerCase().includes(q) ||
          (athlete.telefone ?? "").toLowerCase().includes(q) ||
          (athlete.objetivo ?? "").toLowerCase().includes(q) ||
          (athlete.observacoes_medicas ?? "").toLowerCase().includes(q) ||
          tagsJoined.includes(q)
        );
      });
  }, [athletes, activeTab, searchQuery]);

  const selectedProfile = useMemo(
    () => athletes.find((item) => item.id === selectedProfileId) ?? null,
    [athletes, selectedProfileId]
  );

  // Handlers
  function handleOpenCreateModal() {
    setEditingAthlete(null);
    setIsFormModalOpen(true);
  }

  function handleOpenEditModal(athlete: AthleteRecord) {
    setEditingAthlete(athlete);
    setIsFormModalOpen(true);
  }

  function handleFormSaved(savedAthlete: AthleteRecord, mode: "create" | "edit") {
    setAthletes((prev) => {
      const nextList =
        mode === "create"
          ? [savedAthlete, ...prev.filter((a) => a.id !== savedAthlete.id)]
          : prev.map((a) => (a.id === savedAthlete.id ? savedAthlete : a));
      broadcastActiveList(nextList);
      return nextList;
    });

    if (mode === "create") {
      setActiveTab("ativo");
      showToast(
        {
          message: `${savedAthlete.name} cadastrado com sucesso.`,
          submessage: "Perfil sincronizado no Supabase.",
          tone: "success",
        },
        4500
      );
    } else {
      showToast(
        {
          message: `Perfil de ${savedAthlete.name} atualizado.`,
          tone: "success",
        },
        4000
      );
    }
  }

  async function handleArchiveAthlete(athlete: AthleteRecord) {
    if (busyAthleteId === athlete.id) return;
    setBusyAthleteId(athlete.id);

    const archivedTimestamp = new Date().toISOString();

    // Optimistic update
    setAthletes((prev) => {
      const nextList = prev.map((item) =>
        item.id === athlete.id
          ? {
              ...item,
              status: "inativo" as const,
              inativado_em: archivedTimestamp,
            }
          : item
      );
      broadcastActiveList(nextList);
      return nextList;
    });

    const { data, error } = await archiveAthleteInSupabase(athlete.id);
    setBusyAthleteId(null);

    if (error) {
      // Rollback
      setAthletes((prev) => {
        const rolledBack = prev.map((item) =>
          item.id === athlete.id ? athlete : item
        );
        broadcastActiveList(rolledBack);
        return rolledBack;
      });
      showToast(
        {
          message: "Erro ao arquivar aluno.",
          submessage: error,
          tone: "danger",
        },
        5000
      );
      return;
    }

    if (data) {
      setAthletes((prev) => {
        const synced = prev.map((item) =>
          item.id === athlete.id ? data : item
        );
        broadcastActiveList(synced);
        return synced;
      });
    }

    showToast(
      {
        message: `${athlete.name} foi arquivado.`,
        submessage: `Exclusão automática programada em ${INACTIVE_RETENTION_DAYS} dias.`,
        tone: "warning",
        undoAthleteId: athlete.id,
      },
      8000
    );
  }

  async function handleRestoreAthlete(athleteId: string) {
    const target = athletes.find((a) => a.id === athleteId);
    if (!target || busyAthleteId === athleteId) return;

    setBusyAthleteId(athleteId);
    if (toast?.undoAthleteId === athleteId) {
      setToast(null);
    }

    // Optimistic update
    setAthletes((prev) => {
      const nextList = prev.map((item) =>
        item.id === athleteId
          ? { ...item, status: "ativo" as const, inativado_em: null }
          : item
      );
      broadcastActiveList(nextList);
      return nextList;
    });

    const { data, error } = await restoreAthleteInSupabase(athleteId);
    setBusyAthleteId(null);

    if (error) {
      setAthletes((prev) => {
        const rolledBack = prev.map((item) =>
          item.id === athleteId ? target : item
        );
        broadcastActiveList(rolledBack);
        return rolledBack;
      });
      showToast(
        {
          message: "Não foi possível reativar o aluno.",
          submessage: error,
          tone: "danger",
        },
        5000
      );
      return;
    }

    if (data) {
      setAthletes((prev) => {
        const synced = prev.map((item) =>
          item.id === athleteId ? data : item
        );
        broadcastActiveList(synced);
        return synced;
      });
    }

    showToast(
      {
        message: `${target.name} reativado com sucesso.`,
        tone: "success",
      },
      4000
    );
  }

  async function handleConfirmHardDelete() {
    if (!pendingHardDelete || isDeletingPermanent) return;
    const target = pendingHardDelete;
    setIsDeletingPermanent(true);

    const { error } = await deleteAthletePermanentlyFromSupabase(target.id);
    setIsDeletingPermanent(false);

    if (error) {
      showToast(
        {
          message: "Falha ao excluir definitivamente.",
          submessage: error,
          tone: "danger",
        },
        5000
      );
      return;
    }

    setAthletes((prev) => {
      const nextList = prev.filter((item) => item.id !== target.id);
      broadcastActiveList(nextList);
      return nextList;
    });

    if (selectedProfileId === target.id) {
      setSelectedProfileId(null);
    }
    setPendingHardDelete(null);

    showToast(
      {
        message: `${target.name} excluído definitivamente.`,
        submessage: "Registo removido permanentemente do Supabase.",
        tone: "default",
      },
      4500
    );
  }

  function handleOpenInCommandCenter(athlete: AthleteRecord) {
    athleteSelection?.selectAthlete(athlete.id, athlete);
    notifyAthleteSelected(athlete.id, athlete);
    setSelectedProfileId(null);
    router.push("/");
  }

  function renderAthleteCardsGrid() {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredAthletes.map((athlete) => {
          const whatsappUrl = buildCleanWhatsAppUrl(athlete.telefone);
          const hasMedicalAlert = Boolean(athlete.observacoes_medicas?.trim());
          const isInactive = athlete.status === "inativo";
          const archivedDate = athlete.inativado_em ?? athlete.created_at;
          const daysRemaining = isInactive
            ? calculateInactiveDaysRemaining(archivedDate)
            : null;
          const countdownText = isInactive
            ? formatInactiveCountdown(archivedDate)
            : "";
          const isBusy = busyAthleteId === athlete.id;

          return (
            <div
              key={athlete.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedProfileId(athlete.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedProfileId(athlete.id);
                }
              }}
              className={cn(
                "group relative flex cursor-pointer flex-col justify-between rounded-2xl border p-5 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-gold/40",
                isInactive
                  ? "border-zinc-800/80 bg-zinc-900/45 hover:border-zinc-700"
                  : "border-zinc-800/90 bg-zinc-900/60 backdrop-blur-xl hover:border-gold/45 hover:bg-zinc-900/85 hover:shadow-gold-sm"
              )}
            >
              {/* Top Row: Avatar + Name + Status + Medical Alert (Hover Desktop / Tap Bottom Sheet Mobile) */}
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-xs font-extrabold tracking-wider",
                        isInactive
                          ? "border-zinc-700 bg-zinc-950 text-zinc-500"
                          : "border-gold/40 bg-gold/10 text-gold"
                      )}
                    >
                      {getInitials(athlete.name)}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-zinc-100 group-hover:text-gold transition-colors">
                          {athlete.name}
                        </h3>
                        <span
                          className={cn(
                            "shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                            isInactive
                              ? "border-zinc-700 bg-zinc-950 text-zinc-400"
                              : "border-gold/35 bg-gold/10 text-gold"
                          )}
                        >
                          {isInactive ? "Inativo" : "Ativo"}
                        </span>
                      </div>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-400">
                        <Mail className="h-3 w-3 shrink-0 text-zinc-500" />
                        <span className="truncate">{athlete.email}</span>
                      </p>
                      {athlete.telefone ? (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-zinc-400">
                          <Phone className="h-3 w-3 shrink-0 text-zinc-500" />
                          <span className="truncate">{athlete.telefone}</span>
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Alerta Médico: Hover Tooltip no Desktop + Tap Bottom Sheet no Mobile */}
                  {hasMedicalAlert ? (
                    <MedicalAlertTooltip
                      text={athlete.observacoes_medicas ?? ""}
                      onTap={() =>
                        setMobileInfoSheet({
                          type: "medical",
                          athleteName: athlete.name,
                          restriction: athlete.observacoes_medicas ?? "",
                        })
                      }
                    />
                  ) : null}
                </div>

                {/* Objetivo */}
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <Target className="h-3 w-3 text-gold" />
                    Objetivo
                  </span>
                  <p className="mt-0.5 line-clamp-2 text-xs font-medium text-zinc-200">
                    {athlete.objetivo || "Objetivo não definido"}
                  </p>
                </div>

                {/* Tags Limitadas (máx 2 + badge +X interativo no Desktop e Mobile) */}
                <div className="min-h-[24px]">
                  <LimitedTagsRow
                    tags={athlete.tags}
                    onOverflowTap={(hiddenTags, allTags) =>
                      setMobileInfoSheet({
                        type: "tags",
                        athleteName: athlete.name,
                        hiddenTags,
                        allTags,
                      })
                    }
                  />
                </div>

                {/* Contagem regressiva exclusiva para Inativos */}
                {isInactive ? (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2 text-amber-300">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Clock className="h-3 w-3 shrink-0" />
                        Arquivado em {formatDatePtBr(archivedDate)}
                      </span>
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 font-bold",
                        daysRemaining !== null && daysRemaining <= 0
                          ? "text-red-400"
                          : "text-amber-200"
                      )}
                    >
                      {countdownText}
                    </p>
                  </div>
                ) : null}
              </div>

              {/* Footer Actions */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3.5"
              >
                {/* WhatsApp Limpo (sem mensagem automática) */}
                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Abrir WhatsApp de ${athlete.name}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-400 hover:bg-emerald-500/20"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </a>
                ) : (
                  <span
                    title="Telefone não cadastrado"
                    className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 text-xs font-medium text-zinc-600"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    <span>Sem fone</span>
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(athlete)}
                    disabled={isBusy}
                    title="Editar aluno"
                    aria-label={`Editar ${athlete.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>

                  {!isInactive ? (
                    <button
                      type="button"
                      onClick={() => void handleArchiveAthlete(athlete)}
                      disabled={isBusy}
                      title="Arquivar aluno"
                      aria-label={`Arquivar ${athlete.name}`}
                      className="flex h-8 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-semibold text-zinc-400 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-40"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>Arquivar</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRestoreAthlete(athlete.id)}
                        disabled={isBusy}
                        title="Reativar aluno"
                        className="flex h-8 items-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2.5 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reativar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPendingHardDelete(athlete)}
                        disabled={isBusy}
                        title="Excluir Definitivamente"
                        className="flex h-8 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/25 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Excluir Definitivamente</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function renderAthleteListTable() {
    const isInactiveTab = activeTab === "inativo";

    return (
      <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/55 backdrop-blur-xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-800/80 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3.5">Aluno</th>
                <th className="px-4 py-3.5">Objetivo</th>
                <th className="px-4 py-3.5">Tags</th>
                {isInactiveTab ? (
                  <th className="px-4 py-3.5">Arquivamento / Limpeza</th>
                ) : (
                  <th className="px-4 py-3.5">Contato</th>
                )}
                <th className="px-4 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 text-sm">
              {filteredAthletes.map((athlete, rowIndex) => {
                const whatsappUrl = buildCleanWhatsAppUrl(athlete.telefone);
                const hasMedicalAlert = Boolean(
                  athlete.observacoes_medicas?.trim()
                );
                const archivedDate = athlete.inativado_em ?? athlete.created_at;
                const daysRemaining = isInactiveTab
                  ? calculateInactiveDaysRemaining(archivedDate)
                  : null;
                const countdownText = isInactiveTab
                  ? formatInactiveCountdown(archivedDate)
                  : "";
                const isBusy = busyAthleteId === athlete.id;

                return (
                  <tr
                    key={athlete.id}
                    onClick={() => setSelectedProfileId(athlete.id)}
                    className="group cursor-pointer transition-colors hover:bg-zinc-900/90"
                  >
                    {/* Aluno + Alerta Médico */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[11px] font-extrabold",
                            isInactiveTab
                              ? "border-zinc-700 bg-zinc-950 text-zinc-500"
                              : "border-gold/40 bg-gold/10 text-gold"
                          )}
                        >
                          {getInitials(athlete.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold text-zinc-100 group-hover:text-gold transition-colors">
                              {athlete.name}
                            </span>
                            {hasMedicalAlert ? (
                              <MedicalAlertTooltip
                                text={athlete.observacoes_medicas ?? ""}
                                placement={rowIndex === 0 ? "bottom" : "top"}
                                onTap={() =>
                                  setMobileInfoSheet({
                                    type: "medical",
                                    athleteName: athlete.name,
                                    restriction:
                                      athlete.observacoes_medicas ?? "",
                                  })
                                }
                              />
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-zinc-400">
                            {athlete.email}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Objetivo */}
                    <td className="max-w-[200px] px-4 py-3.5">
                      <p className="truncate text-xs text-zinc-300">
                        {athlete.objetivo || "Não informado"}
                      </p>
                    </td>

                    {/* Tags (Máximo 2 + badge +X) */}
                    <td className="px-4 py-3.5">
                      <LimitedTagsRow
                        tags={athlete.tags}
                        placement={rowIndex === 0 ? "bottom" : "top"}
                        onOverflowTap={(hiddenTags, allTags) =>
                          setMobileInfoSheet({
                            type: "tags",
                            athleteName: athlete.name,
                            hiddenTags,
                            allTags,
                          })
                        }
                      />
                    </td>

                    {/* Contato ou Contagem Regressiva */}
                    {isInactiveTab ? (
                      <td className="px-4 py-3.5">
                        <div className="text-xs">
                          <p className="text-zinc-400">
                            Arquivado em {formatDatePtBr(archivedDate)}
                          </p>
                          <p
                            className={cn(
                              "mt-0.5 font-bold",
                              daysRemaining !== null && daysRemaining <= 0
                                ? "text-red-400"
                                : "text-amber-300"
                            )}
                          >
                            {countdownText}
                          </p>
                        </div>
                      </td>
                    ) : (
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {whatsappUrl ? (
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-400 hover:bg-emerald-500/20"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <span className="text-xs text-zinc-500">
                            {athlete.telefone || "Sem telefone"}
                          </span>
                        )}
                      </td>
                    )}

                    {/* Ações */}
                    <td
                      className="px-4 py-3.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isInactiveTab && whatsappUrl ? (
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir WhatsApp"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 transition-colors hover:bg-emerald-500/20"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(athlete)}
                          disabled={isBusy}
                          title="Editar aluno"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold disabled:opacity-40"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>

                        {!isInactiveTab ? (
                          <button
                            type="button"
                            onClick={() => void handleArchiveAthlete(athlete)}
                            disabled={isBusy}
                            title="Arquivar aluno"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-semibold text-zinc-400 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-40"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>Arquivar</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleRestoreAthlete(athlete.id)
                              }
                              disabled={isBusy}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2.5 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 disabled:opacity-40"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reativar</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setPendingHardDelete(athlete)}
                              disabled={isBusy}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/25 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Excluir Definitivamente</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <Users className="h-3.5 w-3.5" />
            <span>CRM de Alta Performance • {displayTrainerName}</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Atletas & Alunos
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Gerencie perfis clínicos, contato direto via WhatsApp, segmentação
            por tags e ciclo de retenção.
          </p>
        </div>

        <GoldButton
          type="button"
          variant="primary"
          icon={<UserPlus className="h-4 w-4" />}
          onClick={handleOpenCreateModal}
          className="h-11 self-start px-5 text-xs sm:self-auto"
        >
          Novo Aluno
        </GoldButton>
      </header>

      {/* Toolbar: Search Bar + Status Tabs + Grid/List View Toggle */}
      <GlassCard padding="sm" className="space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 lg:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, email, telefone, objetivo ou tag..."
              aria-label="Buscar alunos"
              className="h-10 w-full rounded-xl border border-zinc-800/90 bg-zinc-950/90 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Tabs: Ativos vs Inativos/Arquivados */}
            <div
              role="tablist"
              aria-label="Filtrar alunos por status"
              className="inline-flex rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "ativo"}
                onClick={() => setActiveTab("ativo")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all",
                  activeTab === "ativo"
                    ? "bg-gold text-zinc-950 shadow-gold-sm"
                    : "text-zinc-400 hover:text-zinc-100"
                )}
              >
                <span>Ativos</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold",
                    activeTab === "ativo"
                      ? "bg-zinc-950/20 text-zinc-950"
                      : "bg-zinc-800 text-zinc-300"
                  )}
                >
                  {activeCount}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "inativo"}
                onClick={() => setActiveTab("inativo")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all",
                  activeTab === "inativo"
                    ? "bg-zinc-800 text-zinc-100 shadow"
                    : "text-zinc-400 hover:text-zinc-100"
                )}
              >
                <span>Inativos / Arquivados</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold",
                    activeTab === "inativo"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-zinc-800 text-zinc-400"
                  )}
                >
                  {inactiveCount}
                </span>
              </button>
            </div>

            {/* Grid / List Toggle (Persistido no localStorage | Oculto no mobile para forçar Grid) */}
            <div
              role="group"
              aria-label="Modo de visualização"
              className="hidden items-center rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1 md:inline-flex"
            >
              <button
                type="button"
                onClick={() => handleChangeViewMode("grid")}
                title="Visualização em Grid (Cards)"
                aria-pressed={viewMode === "grid"}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                  viewMode === "grid"
                    ? "bg-gold/15 text-gold border border-gold/40"
                    : "border border-transparent text-zinc-400 hover:text-zinc-200"
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Grid</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeViewMode("list")}
                title="Visualização em Lista (Tabela)"
                aria-pressed={viewMode === "list"}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                  viewMode === "list"
                    ? "bg-gold/15 text-gold border border-gold/40"
                    : "border border-transparent text-zinc-400 hover:text-zinc-200"
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span>Lista</span>
              </button>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Banner Sutil de Limpeza na Aba "Inativos/Arquivados" */}
      {activeTab === "inativo" ? (
        <div className="flex items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90">
          <Info className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Alunos inativos há mais de 160 dias são excluídos automaticamente.
          </span>
        </div>
      ) : null}

      {/* Main Content Area */}
      {isLoading ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10">
          <LpsPulse size="md" label="Sincronizando base de alunos..." />
        </div>
      ) : filteredAthletes.length === 0 ? (
        <EmptyState
          icon={activeTab === "ativo" ? Users : Archive}
          title={
            searchQuery.trim()
              ? "Nenhum aluno encontrado para a busca"
              : activeTab === "ativo"
                ? "Nenhum aluno ativo cadastrado"
                : "Nenhum aluno na lixeira de arquivados"
          }
          description={
            searchQuery.trim()
              ? "Tente ajustar o termo pesquisado ou limpar o filtro de busca."
              : activeTab === "ativo"
                ? "Cadastre seu primeiro aluno para gerenciar treinos, restrições médicas e acompanhamento."
                : "Quando você arquivar um aluno ativo, ele aparecerá aqui com contagem regressiva de 160 dias."
          }
          actionLabel={
            searchQuery.trim()
              ? "Limpar Busca"
              : activeTab === "ativo"
                ? "Cadastrar Primeiro Aluno"
                : "Voltar para Alunos Ativos"
          }
          actionIcon={
            searchQuery.trim() ? (
              <X className="h-4 w-4" />
            ) : activeTab === "ativo" ? (
              <UserPlus className="h-4 w-4" />
            ) : (
              <Users className="h-4 w-4" />
            )
          }
          onAction={() => {
            if (searchQuery.trim()) {
              setSearchQuery("");
            } else if (activeTab === "ativo") {
              handleOpenCreateModal();
            } else {
              setActiveTab("ativo");
            }
          }}
        />
      ) : viewMode === "list" ? (
        <>
          {/* Desktop: Tabela | Mobile: Força Grid */}
          <div className="hidden md:block">{renderAthleteListTable()}</div>
          <div className="block md:hidden">{renderAthleteCardsGrid()}</div>
        </>
      ) : (
        renderAthleteCardsGrid()
      )}

      {/* Slide-over de Perfil Completo */}
      <AthleteProfileSlideover
        athlete={selectedProfile}
        onClose={() => setSelectedProfileId(null)}
        onEdit={(athlete) => handleOpenEditModal(athlete)}
        onArchive={(athlete) => void handleArchiveAthlete(athlete)}
        onRestore={(athlete) => void handleRestoreAthlete(athlete.id)}
        onDeletePermanent={(athlete) => setPendingHardDelete(athlete)}
        onOpenCommandCenter={handleOpenInCommandCenter}
      />

      {/* Modal Novo / Editar Aluno */}
      <AthleteFormModal
        isOpen={isFormModalOpen}
        editingAthlete={editingAthlete}
        onClose={() => setIsFormModalOpen(false)}
        onSaved={handleFormSaved}
      />

      {/* Modal de Confirmação de Segurança para Hard-Delete */}
      <AnimatePresence>
        {pendingHardDelete ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hard-delete-confirm-title"
            className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isDeletingPermanent) setPendingHardDelete(null);
              }}
              className="fixed inset-0 bg-zinc-950/85 backdrop-blur-md"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative z-10 w-full max-w-md rounded-2xl border border-red-500/40 bg-zinc-950 p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/15 text-red-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="hard-delete-confirm-title"
                    className="text-base font-bold text-zinc-100"
                  >
                    Excluir Definitivamente?
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    Esta ação removerá permanentemente{" "}
                    <strong className="text-zinc-100">
                      {pendingHardDelete.name}
                    </strong>{" "}
                    e todos os treinos vinculados no Supabase. Não será possível
                    desfazer.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isDeletingPermanent}
                  onClick={() => setPendingHardDelete(null)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-4 text-xs font-semibold text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isDeletingPermanent}
                  onClick={() => void handleConfirmHardDelete()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-red-500/60 bg-red-600 px-4 text-xs font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {isDeletingPermanent
                      ? "Excluindo..."
                      : "Confirmar Exclusão Definitiva"}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Toast Notification com Botão "Desfazer" para Soft-Delete */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            role="status"
            aria-live="polite"
            className={cn(
              "fixed bottom-24 right-4 z-[70] flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3.5 shadow-2xl backdrop-blur-2xl sm:right-6 lg:bottom-6",
              toast.tone === "warning" &&
                "border-amber-500/40 bg-zinc-950/95 text-zinc-100",
              toast.tone === "danger" &&
                "border-red-500/45 bg-red-950/95 text-red-100",
              toast.tone === "success" &&
                "border-gold/45 bg-zinc-950/95 text-zinc-100",
              toast.tone === "default" &&
                "border-zinc-700/80 bg-zinc-950/95 text-zinc-100"
            )}
          >
            {toast.tone === "warning" ? (
              <Archive className="h-4 w-4 shrink-0 text-amber-400" />
            ) : toast.tone === "danger" ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-gold" />
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-zinc-100">{toast.message}</p>
              {toast.submessage ? (
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {toast.submessage}
                </p>
              ) : null}
            </div>

            {toast.undoAthleteId ? (
              <button
                type="button"
                onClick={() => void handleRestoreAthlete(toast.undoAthleteId!)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-3 text-xs font-bold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Desfazer</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Fechar aviso"
              className="rounded-lg p-1 text-zinc-500 transition-colors hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Bottom Sheet Interativo para Touch / Mobile (Alerta Médico & Tags +X) */}
      <AnimatePresence>
        {mobileInfoSheet ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              mobileInfoSheet.type === "medical"
                ? "Restrição Médica do Aluno"
                : "Tags do Aluno"
            }
            className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setMobileInfoSheet(null)}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ y: "100%", opacity: 0.8 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0.8 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              className={cn(
                "relative z-10 w-full max-w-md rounded-t-3xl border bg-zinc-950 p-5 pb-8 shadow-2xl sm:rounded-2xl sm:pb-6",
                mobileInfoSheet.type === "medical"
                  ? "border-red-500/45"
                  : "border-gold/45"
              )}
            >
              {/* Drag indicator pill on mobile */}
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-800 sm:hidden" />

              {mobileInfoSheet.type === "medical" ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/45 bg-red-500/15 text-red-400">
                        <ShieldAlert className="h-5 w-5" />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-red-400">
                          Restrição Médica
                        </span>
                        <h3 className="text-sm font-bold text-zinc-100">
                          {mobileInfoSheet.athleteName}
                        </h3>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMobileInfoSheet(null)}
                      aria-label="Fechar restrição médica"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="rounded-xl border border-red-500/30 bg-red-950/35 p-4">
                    <p className="whitespace-pre-line text-sm leading-relaxed text-red-100">
                      {mobileInfoSheet.restriction}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobileInfoSheet(null)}
                    className="flex h-10 w-full items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-bold text-zinc-200 transition-colors hover:border-zinc-700"
                  >
                    Fechar
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/45 bg-gold/15 text-gold">
                        <Tag className="h-5 w-5" />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gold">
                          Tags de Segmentação
                        </span>
                        <h3 className="text-sm font-bold text-zinc-100">
                          {mobileInfoSheet.athleteName}
                        </h3>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMobileInfoSheet(null)}
                      aria-label="Fechar tags"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Tags Ocultadas no Card ({mobileInfoSheet.hiddenTags.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {mobileInfoSheet.hiddenTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex rounded-lg border border-gold/40 bg-gold/15 px-2.5 py-1 text-xs font-semibold text-gold"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Todas as Tags ({mobileInfoSheet.allTags.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {mobileInfoSheet.allTags.map((tag) => (
                        <span
                          key={`all-${tag}`}
                          className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobileInfoSheet(null)}
                    className="flex h-10 w-full items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-bold text-zinc-200 transition-colors hover:border-zinc-700"
                  >
                    Fechar
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
