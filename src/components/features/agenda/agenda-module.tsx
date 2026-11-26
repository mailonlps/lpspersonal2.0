"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Wifi,
} from "lucide-react";
import { AppointmentModal } from "@/components/features/agenda/appointment-modal";
import { CheckinModal } from "@/components/features/agenda/checkin-modal";
import { FrequencyTab } from "@/components/features/agenda/frequency-tab";
import { ScheduleTab } from "@/components/features/agenda/schedule-tab";
import { LpsPulse } from "@/components/ui/lps-pulse";
import {
  flushOfflineQueueToSupabase,
  getOfflineAppointments,
  getOfflineAthletes,
  getOfflineExerciseLogs,
  getOfflineTrainingCheckins,
  getPendingOfflineMutationsCount,
} from "@/lib/dexie";
import {
  AGENDA_UPDATED_EVENT,
  deduplicateAndSortAppointments,
  deduplicateAndSortCheckins,
  fetchAppointmentsFromSupabase,
  fetchGlobalExerciseLogsForAgenda,
  fetchTrainingCheckinsFromSupabase,
} from "@/lib/supabase/agenda";
import {
  ATHLETES_UPDATED_EVENT,
  areAthleteListsEqual,
  deduplicateAndSortAthletes,
  fetchAllAthletesFromSupabase,
} from "@/lib/supabase/athletes";
import {
  EXERCISE_LOGS_UPDATED_EVENT,
  getLocalIsoDate,
} from "@/lib/supabase/exercise-logs";
import {
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
} from "@/lib/supabase/offline-auth";
import type {
  AppointmentRecord,
  AthleteRecord,
  ExerciseLogRecord,
  TrainingCheckinRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

type AgendaSubTab = "horarios" | "frequencia";

const AGENDA_TAB_STORAGE_KEY = "lps_agenda_active_subtab";

interface ToastMessage {
  id: string;
  message: string;
  submessage?: string;
  tone: "default" | "success" | "danger";
}

export function AgendaModule() {
  const [trainerName, setTrainerName] = useState<string>("Treinador LPS");
  const [activeSubTab, setActiveSubTab] = useState<AgendaSubTab>("horarios");
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncingNow, setIsSyncingNow] = useState<boolean>(false);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);

  const [athletes, setAthletes] = useState<AthleteRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [checkins, setCheckins] = useState<TrainingCheckinRecord[]>([]);
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseLogRecord[]>([]);

  // Appointment Modal state
  const [isAppointmentModalOpen, setIsAppointmentModalOpen] =
    useState<boolean>(false);
  const [editingAppointment, setEditingAppointment] =
    useState<AppointmentRecord | null>(null);
  const [appointmentDraftOpts, setAppointmentDraftOpts] = useState<{
    date?: string;
    startTime?: string;
    isBlock?: boolean;
    athleteId?: string;
  }>({});

  // Checkin Modal state
  const [isCheckinModalOpen, setIsCheckinModalOpen] = useState<boolean>(false);
  const [editingCheckin, setEditingCheckin] =
    useState<TrainingCheckinRecord | null>(null);
  const [checkinDraftOpts, setCheckinDraftOpts] = useState<{
    athleteId?: string;
    date?: string;
  }>({});

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (
      message: string,
      submessage?: string,
      tone: "default" | "success" | "danger" = "default"
    ) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({
        id: `agenda-toast-${Date.now()}`,
        message,
        submessage,
        tone,
      });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
      }, 4200);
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

  const refreshQueueCount = useCallback(async () => {
    const count = await getPendingOfflineMutationsCount();
    setPendingSyncCount(count);
  }, []);

  const reloadLocalStores = useCallback(async () => {
    const [localAthletes, localAppointments, localCheckins, localLogs] =
      await Promise.all([
        getOfflineAthletes("all"),
        getOfflineAppointments(),
        getOfflineTrainingCheckins(),
        getOfflineExerciseLogs(),
      ]);

    const dedupedAthletes = deduplicateAndSortAthletes(localAthletes);
    setAthletes((prev) =>
      areAthleteListsEqual(prev, dedupedAthletes) ? prev : dedupedAthletes
    );
    setAppointments(deduplicateAndSortAppointments(localAppointments));
    setCheckins(deduplicateAndSortCheckins(localCheckins));
    setExerciseLogs(localLogs);
    await refreshQueueCount();
  }, [refreshQueueCount]);

  // Hydrate sub-tab preference + local Dexie stores + background Supabase pull
  useEffect(() => {
    let isMounted = true;
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

    try {
      const savedTab = window.localStorage.getItem(AGENDA_TAB_STORAGE_KEY);
      if (savedTab === "horarios" || savedTab === "frequencia") {
        setActiveSubTab(savedTab);
      }
    } catch {
      // Ignore storage access warnings
    }

    const cachedTrainer = readCachedTrainerProfile();
    if (cachedTrainer?.trainerName) {
      setTrainerName(cachedTrainer.trainerName);
    }

    void resolveOfflineSafeTrainerSession().then(({ profile }) => {
      if (isMounted && profile?.trainerName) {
        setTrainerName(profile.trainerName);
      }
    });

    async function bootstrapAgenda() {
      // 1. Hidratação instantânea via IndexedDB (Dexie)
      await reloadLocalStores();
      if (isMounted) {
        setIsLoadingInitial(false);
      }

      // 2. Se estiver offline, permanece 100% local sem aguardar rede
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      // 3. Pull reconciliado em background quando online
      const [remoteAthletes, remoteAppointments, remoteCheckins, remoteLogs] =
        await Promise.all([
          fetchAllAthletesFromSupabase().catch(() => null),
          fetchAppointmentsFromSupabase().catch(() => null),
          fetchTrainingCheckinsFromSupabase().catch(() => null),
          fetchGlobalExerciseLogsForAgenda().catch(() => null),
        ]);

      if (!isMounted) return;

      if (remoteAthletes) {
        const deduped = deduplicateAndSortAthletes(remoteAthletes);
        setAthletes((prev) =>
          areAthleteListsEqual(prev, deduped) ? prev : deduped
        );
      }
      if (remoteAppointments) {
        setAppointments(deduplicateAndSortAppointments(remoteAppointments));
      }
      if (remoteCheckins) {
        setCheckins(deduplicateAndSortCheckins(remoteCheckins));
      }
      if (remoteLogs) {
        setExerciseLogs(remoteLogs);
      }

      await refreshQueueCount();
    }

    void bootstrapAgenda();

    function handleLocalMutation() {
      if (!isMounted) return;
      void reloadLocalStores();
    }

    function handleOnline() {
      setIsOnline(true);
      void flushOfflineQueueToSupabase().then(async () => {
        if (!isMounted) return;
        const [remoteAppointments, remoteCheckins, remoteLogs] =
          await Promise.all([
            fetchAppointmentsFromSupabase({ forceRefresh: true }),
            fetchTrainingCheckinsFromSupabase({ forceRefresh: true }),
            fetchGlobalExerciseLogsForAgenda({ forceRefresh: true }),
          ]);
        if (!isMounted) return;
        setAppointments(deduplicateAndSortAppointments(remoteAppointments));
        setCheckins(deduplicateAndSortCheckins(remoteCheckins));
        setExerciseLogs(remoteLogs);
        await refreshQueueCount();
      });
    }

    function handleOffline() {
      setIsOnline(false);
      void refreshQueueCount();
    }

    window.addEventListener(AGENDA_UPDATED_EVENT, handleLocalMutation);
    window.addEventListener(ATHLETES_UPDATED_EVENT, handleLocalMutation);
    window.addEventListener(EXERCISE_LOGS_UPDATED_EVENT, handleLocalMutation);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      isMounted = false;
      window.removeEventListener(AGENDA_UPDATED_EVENT, handleLocalMutation);
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleLocalMutation);
      window.removeEventListener(
        EXERCISE_LOGS_UPDATED_EVENT,
        handleLocalMutation
      );
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [reloadLocalStores, refreshQueueCount]);

  function handleSelectSubTab(tab: AgendaSubTab) {
    setActiveSubTab(tab);
    try {
      window.localStorage.setItem(AGENDA_TAB_STORAGE_KEY, tab);
    } catch {
      // Ignore storage write errors
    }
  }

  async function handleManualSync() {
    if (isSyncingNow || !isOnline) return;
    setIsSyncingNow(true);
    const res = await flushOfflineQueueToSupabase();
    const [remoteAppointments, remoteCheckins, remoteLogs] = await Promise.all([
      fetchAppointmentsFromSupabase({ forceRefresh: true }),
      fetchTrainingCheckinsFromSupabase({ forceRefresh: true }),
      fetchGlobalExerciseLogsForAgenda({ forceRefresh: true }),
    ]);
    setAppointments(deduplicateAndSortAppointments(remoteAppointments));
    setCheckins(deduplicateAndSortCheckins(remoteCheckins));
    setExerciseLogs(remoteLogs);
    await refreshQueueCount();
    setIsSyncingNow(false);

    if (res.error) {
      showToast("Sincronização parcial.", res.error, "danger");
    } else {
      showToast(
        "Agenda e frequência sincronizadas com o Supabase.",
        undefined,
        "success"
      );
    }
  }

  const todayAppointmentsCount = appointments.filter(
    (a) => !a.is_block && a.appointment_date === getLocalIsoDate()
  ).length;

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header — Dark Matte Minimalist */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-6 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Gestão Presencial & Retenção • {trainerName}</span>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-medium normal-case tracking-normal",
                isOnline
                  ? "border-zinc-800 bg-zinc-900/80 text-zinc-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
              )}
            >
              {isOnline ? (
                <Wifi className="h-3 w-3 text-emerald-400" />
              ) : (
                <CloudOff className="h-3 w-3 text-amber-400" />
              )}
              <span>
                {!isOnline
                  ? `Modo Offline (${pendingSyncCount} na fila)`
                  : pendingSyncCount > 0
                    ? `${pendingSyncCount} pendente(s)`
                    : "Sincronizado"}
              </span>
            </span>

            {isOnline && pendingSyncCount > 0 ? (
              <button
                type="button"
                disabled={isSyncingNow}
                onClick={() => void handleManualSync()}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-gold transition-colors hover:border-gold/40"
              >
                <RefreshCw
                  className={cn("h-2.5 w-2.5", isSyncingNow && "animate-spin")}
                />
                <span>Sincronizar</span>
              </button>
            ) : null}
          </div>

          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Agenda & Frequência
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Controle de horários, saldo de reposições, calendário fotográfico de
            constância e radar de retenção.
          </p>
        </div>

        {/* Sub-Abas: Horários | Frequência */}
        <div
          role="tablist"
          aria-label="Seções da Agenda"
          className="inline-flex self-start rounded-2xl border border-zinc-800/90 bg-zinc-950/90 p-1.5 lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "horarios"}
            onClick={() => handleSelectSubTab("horarios")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:text-sm",
              activeSubTab === "horarios"
                ? "bg-gold text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            <CalendarClock className="h-4 w-4" />
            <span>Horários</span>
            {todayAppointmentsCount > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums",
                  activeSubTab === "horarios"
                    ? "bg-zinc-950/20 text-zinc-950"
                    : "bg-zinc-800 text-zinc-300"
                )}
              >
                {todayAppointmentsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "frequencia"}
            onClick={() => handleSelectSubTab("frequencia")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:text-sm",
              activeSubTab === "frequencia"
                ? "bg-gold text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            <CalendarCheck2 className="h-4 w-4" />
            <span>Frequência</span>
          </button>
        </div>
      </header>

      {/* Conteúdo Principal */}
      {isLoadingInitial ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10">
          <LpsPulse size="md" label="Carregando agenda local..." />
        </div>
      ) : activeSubTab === "horarios" ? (
        <ScheduleTab
          appointments={appointments}
          athletes={athletes}
          onOpenNewModal={(opts) => {
            setEditingAppointment(null);
            setAppointmentDraftOpts(opts ?? {});
            setIsAppointmentModalOpen(true);
          }}
          onOpenEditModal={(apt) => {
            setEditingAppointment(apt);
            setAppointmentDraftOpts({});
            setIsAppointmentModalOpen(true);
          }}
          onToast={showToast}
        />
      ) : (
        <FrequencyTab
          athletes={athletes}
          checkins={checkins}
          exerciseLogs={exerciseLogs}
          onOpenCheckinModal={(opts) => {
            setEditingCheckin(opts?.editingCheckin ?? null);
            setCheckinDraftOpts({
              athleteId: opts?.athleteId,
              date: opts?.date,
            });
            setIsCheckinModalOpen(true);
          }}
          onToast={showToast}
        />
      )}

      {/* Modal: + Novo Horário / Bloquear Horário */}
      <AppointmentModal
        isOpen={isAppointmentModalOpen}
        athletes={athletes}
        initialDate={appointmentDraftOpts.date}
        initialStartTime={appointmentDraftOpts.startTime}
        initialIsBlock={appointmentDraftOpts.isBlock}
        initialAthleteId={appointmentDraftOpts.athleteId}
        editingAppointment={editingAppointment}
        onClose={() => {
          setIsAppointmentModalOpen(false);
          setEditingAppointment(null);
        }}
        onSaved={(msg) => showToast(msg, undefined, "success")}
      />

      {/* Modal: + Registrar Check-in */}
      <CheckinModal
        isOpen={isCheckinModalOpen}
        athletes={athletes}
        defaultAthleteId={checkinDraftOpts.athleteId}
        defaultDate={checkinDraftOpts.date}
        editingCheckin={editingCheckin}
        onClose={() => {
          setIsCheckinModalOpen(false);
          setEditingCheckin(null);
        }}
        onSaved={(_chk, isEdit) =>
          showToast(
            isEdit
              ? "Check-in atualizado com sucesso."
              : "Check-in de frequência registado.",
            undefined,
            "success"
          )
        }
      />

      {/* Toast Matte */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-24 right-4 z-50 max-w-sm lg:bottom-6 lg:right-6"
          >
            <div
              className={cn(
                "flex items-start gap-3 rounded-xl border bg-zinc-950/95 px-4 py-3 shadow-2xl backdrop-blur-md",
                toast.tone === "danger"
                  ? "border-red-900/70 text-red-200"
                  : toast.tone === "success"
                    ? "border-zinc-700 text-zinc-100"
                    : "border-zinc-800 text-zinc-200"
              )}
            >
              <CheckCircle2
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  toast.tone === "danger" ? "text-red-400" : "text-gold"
                )}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold">{toast.message}</p>
                {toast.submessage ? (
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    {toast.submessage}
                  </p>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
