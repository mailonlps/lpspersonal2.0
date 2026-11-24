"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Dumbbell,
  Layers,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  Wifi,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ExerciseLogModal } from "@/components/features/loads/exercise-log-modal";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import {
  flushOfflineQueueToSupabase,
  getOfflineAthletes,
  getOfflineExerciseLogs,
  getOfflineFactoryFloorSnapshot,
  getPendingOfflineMutationsCount,
  setLastSelectedAthleteOffline,
} from "@/lib/dexie";
import {
  ATHLETE_SELECTED_EVENT,
  ATHLETES_UPDATED_EVENT,
  areAthleteListsEqual,
  deduplicateAndSortAthletes,
  fetchAllAthletesFromSupabase,
  notifyAthleteSelected,
  readSavedSelectedAthleteId,
  resolvePreferredAthleteId,
  saveSelectedAthleteId,
} from "@/lib/supabase/athletes";
import {
  EXERCISE_LOGS_UPDATED_EVENT,
  areExerciseLogListsEqual,
  deduplicateAndSortExerciseLogs,
  deleteExerciseLogOfflineFirst,
  fetchExerciseLogsFromSupabase,
  formatIsoDatePtBr,
  formatShortIsoDatePtBr,
  getLocalIsoDate,
} from "@/lib/supabase/exercise-logs";
import { fetchOrCreateAthleteWorkout } from "@/lib/supabase/workouts";
import {
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
} from "@/lib/supabase/offline-auth";
import type { AthleteRecord, ExerciseLogRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

type PeriodFilter = "30d" | "90d" | "all";
type ChartMetricMode = "load" | "volume";
type HistoryScope = "selected" | "all";

interface LoadsProgressionModuleProps {
  initialAthletes: AthleteRecord[];
  trainerName: string;
}

interface ChartDataPoint {
  id: string;
  performedDate: string;
  shortDate: string;
  fullDate: string;
  loadKg: number;
  volumeKg: number;
  sets: number;
  reps: string;
  notes: string | null;
}

interface ToastState {
  id: string;
  message: string;
  submessage?: string;
  tone: "default" | "success" | "danger";
}

function getCutoffIsoDate(days: number): string {
  const target = new Date();
  target.setHours(0, 0, 0, 0);
  target.setDate(target.getDate() - days);
  return getLocalIsoDate(target);
}

function EvolutionChartTooltip({
  active,
  payload,
  metricMode,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ChartDataPoint }>;
  metricMode: ChartMetricMode;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }

  const point = payload[0].payload;

  return (
    <div className="min-w-[190px] rounded-xl border border-zinc-700/90 bg-zinc-950/95 p-3 shadow-xl backdrop-blur-md">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
        Sessão • {point.fullDate}
      </p>

      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="text-zinc-400">Carga:</span>
          <span
            className={cn(
              "font-bold tabular-nums",
              metricMode === "load" ? "text-gold" : "text-zinc-100"
            )}
          >
            {point.loadKg.toLocaleString("pt-BR")} kg
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="text-zinc-400">Prescrição:</span>
          <span className="font-medium tabular-nums text-zinc-200">
            {point.sets} × {point.reps}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="text-zinc-400">Volume:</span>
          <span
            className={cn(
              "font-bold tabular-nums",
              metricMode === "volume" ? "text-gold" : "text-zinc-200"
            )}
          >
            {point.volumeKg.toLocaleString("pt-BR")} kg
          </span>
        </div>
      </div>

      {point.notes ? (
        <p className="mt-2 border-t border-zinc-800/80 pt-1.5 text-[11px] leading-snug text-zinc-400">
          {point.notes}
        </p>
      ) : null}
    </div>
  );
}

export function LoadsProgressionModule({
  initialAthletes,
  trainerName,
}: LoadsProgressionModuleProps) {
  const router = useRouter();
  const athleteSelection = useAthleteSelection();
  const athleteSelectionRef = useRef(athleteSelection);
  athleteSelectionRef.current = athleteSelection;

  const [displayTrainerName, setDisplayTrainerName] =
    useState<string>(trainerName);
  const [isClientMounted, setIsClientMounted] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncingNow, setIsSyncingNow] = useState<boolean>(false);

  const [athletes, setAthletes] = useState<AthleteRecord[]>(() =>
    deduplicateAndSortAthletes(initialAthletes)
  );
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(() =>
    resolvePreferredAthleteId(initialAthletes)
  );
  const [selectedExercise, setSelectedExercise] = useState<string>("");
  const [prescribedExercises, setPrescribedExercises] = useState<string[]>([]);

  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("90d");
  const [metricMode, setMetricMode] = useState<ChartMetricMode>("load");
  const [historyScope, setHistoryScope] = useState<HistoryScope>("selected");

  const [logs, setLogs] = useState<ExerciseLogRecord[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(true);

  const [isLogModalOpen, setIsLogModalOpen] = useState<boolean>(false);
  const [editingLog, setEditingLog] = useState<ExerciseLogRecord | null>(null);
  const [pendingDeleteLog, setPendingDeleteLog] =
    useState<ExerciseLogRecord | null>(null);
  const [isDeletingLog, setIsDeletingLog] = useState<boolean>(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (next: Omit<ToastState, "id">, durationMs = 4000) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({
        ...next,
        id: `loads-toast-${Date.now()}`,
      });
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

  const refreshQueueCount = useCallback(async () => {
    const count = await getPendingOfflineMutationsCount();
    setPendingSyncCount(count);
  }, []);

  // 1. Mount: hydrate athletes (Offline-First) + online/offline listeners (runs once)
  useEffect(() => {
    let isMounted = true;
    setIsClientMounted(true);
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

    const cachedTrainer = readCachedTrainerProfile();
    if (cachedTrainer?.trainerName) {
      setDisplayTrainerName(cachedTrainer.trainerName);
    }
    void resolveOfflineSafeTrainerSession().then(({ profile }) => {
      if (isMounted && profile?.trainerName) {
        setDisplayTrainerName(profile.trainerName);
      }
    });

    async function hydrateAthletes() {
      const savedId = readSavedSelectedAthleteId();
      const localAthletes = await getOfflineAthletes("all").catch(() => []);

      if (isMounted && localAthletes.length > 0) {
        const dedupedLocal = deduplicateAndSortAthletes(localAthletes);
        setAthletes((prev) =>
          areAthleteListsEqual(prev, dedupedLocal) ? prev : dedupedLocal
        );
        setSelectedAthleteId((prev) =>
          resolvePreferredAthleteId(dedupedLocal, savedId || prev || undefined)
        );
      } else if (isMounted && savedId) {
        setSelectedAthleteId((prev) =>
          resolvePreferredAthleteId(initialAthletes, savedId || prev || undefined)
        );
      }

      if (typeof navigator !== "undefined" && navigator.onLine) {
        try {
          const remoteAthletes = await fetchAllAthletesFromSupabase();
          if (isMounted) {
            const dedupedRemote = deduplicateAndSortAthletes(remoteAthletes);
            setAthletes((prev) =>
              areAthleteListsEqual(prev, dedupedRemote) ? prev : dedupedRemote
            );
            setSelectedAthleteId((prev) => {
              const currentSaved = readSavedSelectedAthleteId();
              return resolvePreferredAthleteId(
                dedupedRemote,
                prev || currentSaved || undefined
              );
            });
          }
        } catch {
          // Offline fallback already hydrated
        }
      }

      if (isMounted) {
        await refreshQueueCount();
      }
    }

    void hydrateAthletes();

    function handleAthletesUpdated() {
      void getOfflineAthletes("all").then((localData) => {
        if (!isMounted) return;
        const deduped = deduplicateAndSortAthletes(localData);
        setAthletes((prev) =>
          areAthleteListsEqual(prev, deduped) ? prev : deduped
        );
      });
    }

    function handleExternalAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{ athleteId?: string }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
      }
    }

    window.addEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
    window.addEventListener(
      ATHLETE_SELECTED_EVENT,
      handleExternalAthleteSelected
    );

    return () => {
      isMounted = false;
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
      window.removeEventListener(
        ATHLETE_SELECTED_EVENT,
        handleExternalAthleteSelected
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshQueueCount]);

  // Keep synchronized if global AppShell selection changes
  useEffect(() => {
    if (
      athleteSelection?.selectedAthleteId &&
      athleteSelection.selectedAthleteId !== selectedAthleteId
    ) {
      setSelectedAthleteId(athleteSelection.selectedAthleteId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athleteSelection?.selectedAthleteId]);

  // 2. Hydrate exercise logs & prescribed exercises when selectedAthleteId changes
  useEffect(() => {
    if (!selectedAthleteId) {
      setLogs([]);
      setPrescribedExercises([]);
      setIsLoadingLogs(false);
      return;
    }

    let isCurrent = true;
    setIsLoadingLogs(true);

    async function loadAthleteProgression() {
      // Leitura instantânea do Dexie local
      const [localLogs, localWorkoutSnap] = await Promise.all([
        getOfflineExerciseLogs(selectedAthleteId),
        getOfflineFactoryFloorSnapshot(selectedAthleteId),
      ]);

      if (!isCurrent) return;

      const dedupedLocalLogs = deduplicateAndSortExerciseLogs(localLogs);
      setLogs((prev) =>
        areExerciseLogListsEqual(prev, dedupedLocalLogs)
          ? prev
          : dedupedLocalLogs
      );

      if (localWorkoutSnap.exercises.length > 0) {
        const names = Array.from(
          new Set(
            localWorkoutSnap.exercises
              .map((ex) => ex.name.trim())
              .filter(Boolean)
          )
        );
        setPrescribedExercises(names);
      } else {
        setPrescribedExercises([]);
      }

      if (dedupedLocalLogs.length > 0) {
        setIsLoadingLogs(false);
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await refreshQueueCount();
        if (isCurrent) {
          setIsLoadingLogs(false);
        }
        return;
      }

      // Pull reconciliado do Supabase (com trava de concorrência e cooldown)
      const [remoteLogs, remoteWorkout] = await Promise.all([
        fetchExerciseLogsFromSupabase(selectedAthleteId),
        typeof navigator !== "undefined" && navigator.onLine
          ? fetchOrCreateAthleteWorkout(selectedAthleteId).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (!isCurrent) return;

      const dedupedRemoteLogs = deduplicateAndSortExerciseLogs(remoteLogs);
      setLogs((prev) =>
        areExerciseLogListsEqual(prev, dedupedRemoteLogs)
          ? prev
          : dedupedRemoteLogs
      );

      if (remoteWorkout && remoteWorkout.exercises.length > 0) {
        const names = Array.from(
          new Set(
            remoteWorkout.exercises.map((ex) => ex.name.trim()).filter(Boolean)
          )
        );
        setPrescribedExercises(names);
      }

      await refreshQueueCount();
      if (isCurrent) {
        setIsLoadingLogs(false);
      }
    }

    void loadAthleteProgression();

    // Listener de mutações locais em exerciseLogs (lê apenas do IndexedDB — zero loop remoto)
    function handleLocalLogsUpdated(event: Event) {
      const customEvent = event as CustomEvent<{ athleteId?: string }>;
      if (
        customEvent.detail?.athleteId &&
        customEvent.detail.athleteId !== selectedAthleteId
      ) {
        return;
      }
      void getOfflineExerciseLogs(selectedAthleteId).then((data) => {
        if (!isCurrent) return;
        const deduped = deduplicateAndSortExerciseLogs(data);
        setLogs((prev) =>
          areExerciseLogListsEqual(prev, deduped) ? prev : deduped
        );
        void refreshQueueCount();
      });
    }

    function handleOnline() {
      setIsOnline(true);
      void flushOfflineQueueToSupabase()
        .then(() =>
          fetchExerciseLogsFromSupabase(selectedAthleteId, {
            forceRefresh: true,
          })
        )
        .then((reconciled) => {
          if (!isCurrent) return;
          const deduped = deduplicateAndSortExerciseLogs(reconciled);
          setLogs((prev) =>
            areExerciseLogListsEqual(prev, deduped) ? prev : deduped
          );
          void refreshQueueCount();
        });
    }

    function handleOffline() {
      setIsOnline(false);
      void refreshQueueCount();
    }

    window.addEventListener(
      EXERCISE_LOGS_UPDATED_EVENT,
      handleLocalLogsUpdated
    );
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      isCurrent = false;
      window.removeEventListener(
        EXERCISE_LOGS_UPDATED_EVENT,
        handleLocalLogsUpdated
      );
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [selectedAthleteId, refreshQueueCount]);

  const selectableAthletes = useMemo(() => {
    const active = athletes.filter((a) => a.status === "ativo");
    if (active.length > 0) return active;
    return athletes;
  }, [athletes]);

  const currentAthlete = useMemo(
    () =>
      athletes.find((a) => a.id === selectedAthleteId) ??
      selectableAthletes[0] ??
      null,
    [athletes, selectableAthletes, selectedAthleteId]
  );

  // Lista consolidada de exercícios (primeiro os que já possuem histórico recente, depois os prescritos na ficha)
  const exerciseOptions = useMemo(() => {
    const countMap = new Map<string, number>();
    const orderedLoggedNames: string[] = [];

    for (const log of logs) {
      const clean = log.exercise_name.trim();
      if (!clean) continue;
      if (!countMap.has(clean)) {
        orderedLoggedNames.push(clean);
      }
      countMap.set(clean, (countMap.get(clean) ?? 0) + 1);
    }

    const extraPrescribed: string[] = [];
    for (const name of prescribedExercises) {
      const clean = name.trim();
      if (
        clean &&
        !orderedLoggedNames.some(
          (logged) => logged.toLowerCase() === clean.toLowerCase()
        )
      ) {
        extraPrescribed.push(clean);
      }
    }

    return [
      ...orderedLoggedNames.map((name) => ({
        name,
        sessionsCount: countMap.get(name) ?? 0,
      })),
      ...extraPrescribed.map((name) => ({
        name,
        sessionsCount: 0,
      })),
    ];
  }, [logs, prescribedExercises]);

  // Mantém um exercício válido selecionado sempre que os dados do aluno carregam ou mudam
  useEffect(() => {
    if (exerciseOptions.length === 0) {
      if (selectedExercise !== "") {
        setSelectedExercise("");
      }
      return;
    }

    const exists = exerciseOptions.some(
      (opt) => opt.name.toLowerCase() === selectedExercise.toLowerCase()
    );
    if (!selectedExercise || !exists) {
      setSelectedExercise(exerciseOptions[0].name);
    }
  }, [exerciseOptions, selectedExercise]);

  function handleChangeAthlete(nextAthleteId: string) {
    setSelectedAthleteId(nextAthleteId);
    setSelectedExercise("");
    saveSelectedAthleteId(nextAthleteId);
    void setLastSelectedAthleteOffline(nextAthleteId);
    const record = athletes.find((a) => a.id === nextAthleteId);
    athleteSelectionRef.current?.selectAthlete(nextAthleteId, record);
    notifyAthleteSelected(nextAthleteId, record);
  }

  async function handleManualSyncQueue() {
    if (isSyncingNow || !isOnline) return;
    setIsSyncingNow(true);
    const res = await flushOfflineQueueToSupabase();
    if (selectedAthleteId) {
      const reconciled = await fetchExerciseLogsFromSupabase(
        selectedAthleteId,
        { forceRefresh: true }
      );
      setLogs(deduplicateAndSortExerciseLogs(reconciled));
    }
    await refreshQueueCount();
    setIsSyncingNow(false);

    if (res.error) {
      showToast({
        message: "Sincronização parcial.",
        submessage: res.error,
        tone: "danger",
      });
    } else {
      showToast({
        message: "Histórico sincronizado com o Supabase.",
        tone: "success",
      });
    }
  }

  // Todos os logs do exercício selecionado (ordem decrescente de data)
  const allLogsForSelectedExercise = useMemo(() => {
    if (!selectedExercise) return [];
    const targetLower = selectedExercise.trim().toLowerCase();
    return logs.filter(
      (item) => item.exercise_name.trim().toLowerCase() === targetLower
    );
  }, [logs, selectedExercise]);

  const cutoffDate = useMemo(() => {
    if (periodFilter === "30d") return getCutoffIsoDate(30);
    if (periodFilter === "90d") return getCutoffIsoDate(90);
    return null;
  }, [periodFilter]);

  // Logs do exercício selecionado filtrados pelo período (ordem decrescente)
  const filteredExerciseLogsDesc = useMemo(() => {
    if (!cutoffDate) return allLogsForSelectedExercise;
    return allLogsForSelectedExercise.filter(
      (item) => item.performed_date >= cutoffDate
    );
  }, [allLogsForSelectedExercise, cutoffDate]);

  // Ordem cronológica crescente para o gráfico e cálculos de progressão
  const filteredExerciseLogsAsc = useMemo(
    () => [...filteredExerciseLogsDesc].reverse(),
    [filteredExerciseLogsDesc]
  );

  // Recorde Pessoal Global do Exercício (para destacar badges de PR na tabela)
  const allTimePrLoadKg = useMemo(() => {
    if (allLogsForSelectedExercise.length === 0) return 0;
    return Math.max(...allLogsForSelectedExercise.map((l) => l.load_kg));
  }, [allLogsForSelectedExercise]);

  // KPI 1: Recorde Pessoal (PR em kg no escopo ativo)
  const prRecord = useMemo(() => {
    const source =
      filteredExerciseLogsAsc.length > 0
        ? filteredExerciseLogsAsc
        : allLogsForSelectedExercise;
    if (source.length === 0) return null;

    return source.reduce((best, current) =>
      current.load_kg >= best.load_kg ? current : best
    );
  }, [filteredExerciseLogsAsc, allLogsForSelectedExercise]);

  // KPI 2 & 3: Última Sessão e Progressão vs Sessão Anterior
  const progressionStats = useMemo(() => {
    if (filteredExerciseLogsAsc.length === 0) {
      return null;
    }

    const latest =
      filteredExerciseLogsAsc[filteredExerciseLogsAsc.length - 1];

    // Se houver ao menos 2 sessões no período filtrado, compara com a imediatamente anterior no período;
    // caso haja apenas 1 no período, busca se existe alguma sessão anterior fora do corte para referência real.
    let previous: ExerciseLogRecord | null = null;
    if (filteredExerciseLogsAsc.length >= 2) {
      previous = filteredExerciseLogsAsc[filteredExerciseLogsAsc.length - 2];
    } else {
      const allAsc = [...allLogsForSelectedExercise].reverse();
      const idx = allAsc.findIndex(
        (item) => item.performed_date === latest.performed_date
      );
      if (idx > 0) {
        previous = allAsc[idx - 1];
      }
    }

    if (!previous) {
      return {
        latest,
        previous: null,
        deltaKg: 0,
        deltaPct: 0,
        isBaselineOnly: true,
      };
    }

    const deltaKg = Number((latest.load_kg - previous.load_kg).toFixed(2));
    const deltaPct =
      previous.load_kg > 0
        ? Number(((deltaKg / previous.load_kg) * 100).toFixed(1))
        : 0;

    return {
      latest,
      previous,
      deltaKg,
      deltaPct,
      isBaselineOnly: false,
    };
  }, [filteredExerciseLogsAsc, allLogsForSelectedExercise]);

  // Pontos do Gráfico Recharts
  const chartData: ChartDataPoint[] = useMemo(
    () =>
      filteredExerciseLogsAsc.map((item) => ({
        id: item.id,
        performedDate: item.performed_date,
        shortDate: formatShortIsoDatePtBr(item.performed_date),
        fullDate: formatIsoDatePtBr(item.performed_date),
        loadKg: item.load_kg,
        volumeKg: item.volume_kg,
        sets: item.sets,
        reps: item.reps,
        notes: item.notes ?? null,
      })),
    [filteredExerciseLogsAsc]
  );

  // Lista do Histórico Cronológico (respeitando filtro de período e escopo exercício vs todos)
  const historyList = useMemo(() => {
    const base =
      historyScope === "all" ? logs : allLogsForSelectedExercise;
    if (!cutoffDate) return base;
    return base.filter((item) => item.performed_date >= cutoffDate);
  }, [historyScope, logs, allLogsForSelectedExercise, cutoffDate]);

  const suggestedExerciseNames = useMemo(
    () => exerciseOptions.map((opt) => opt.name),
    [exerciseOptions]
  );

  function handleOpenCreateModal() {
    setEditingLog(null);
    setIsLogModalOpen(true);
  }

  function handleOpenEditModal(log: ExerciseLogRecord) {
    setEditingLog(log);
    setIsLogModalOpen(true);
  }

  function handleLogSaved(
    savedLog: ExerciseLogRecord,
    mode: "create" | "edit",
    syncedImmediately: boolean
  ) {
    setSelectedExercise(savedLog.exercise_name);
    void refreshQueueCount();

    showToast({
      message:
        mode === "create"
          ? `Carga registada para ${savedLog.exercise_name}.`
          : `Registo de ${savedLog.exercise_name} atualizado.`,
      submessage: syncedImmediately
        ? "Sincronizado com o Supabase."
        : "Salvo localmente na fila Offline-First.",
      tone: "success",
    });
  }

  async function handleConfirmDeleteLog() {
    if (!pendingDeleteLog || isDeletingLog) return;
    setIsDeletingLog(true);
    const target = pendingDeleteLog;

    const { error } = await deleteExerciseLogOfflineFirst(target);
    setIsDeletingLog(false);

    if (error) {
      showToast({
        message: "Erro ao excluir registo de carga.",
        submessage: error,
        tone: "danger",
      });
      return;
    }

    setPendingDeleteLog(null);
    void refreshQueueCount();
    showToast({
      message: `Registo de ${formatIsoDatePtBr(target.performed_date)} removido.`,
      tone: "default",
    });
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header — Matte Minimalist Style */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <Activity className="h-3.5 w-3.5" />
            <span>Periodização & Força • {displayTrainerName}</span>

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
                onClick={() => void handleManualSyncQueue()}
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
            Cargas & Progressão
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Acompanhe recordes pessoais, tonelagem por sessão e evolução
            histórica integrada ao Chão de Fábrica.
          </p>
        </div>

        <GoldButton
          type="button"
          variant="primary"
          disabled={!currentAthlete}
          icon={<Plus className="h-4 w-4" />}
          onClick={handleOpenCreateModal}
          className="h-11 self-start px-5 text-xs shadow-none sm:self-auto"
        >
          + Registar Carga
        </GoldButton>
      </header>

      {/* Top Filter Bar: Athlete Selector + Exercise Selector + Period Filter */}
      <GlassCard
        padding="sm"
        className="border-zinc-800/85 bg-zinc-900/45 shadow-none"
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
          {/* Seletor de Aluno */}
          <div className="space-y-1.5 lg:col-span-4">
            <label
              htmlFor="loads-athlete-select"
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
            >
              <Users className="h-3.5 w-3.5 text-gold" />
              <span>Aluno</span>
            </label>
            <div className="relative">
              <select
                id="loads-athlete-select"
                value={currentAthlete?.id ?? ""}
                onChange={(e) => handleChangeAthlete(e.target.value)}
                disabled={selectableAthletes.length === 0}
                className="h-10 w-full appearance-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 pl-3.5 pr-9 text-sm font-medium text-zinc-100 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20 disabled:opacity-50"
              >
                {selectableAthletes.length === 0 ? (
                  <option value="">Nenhum aluno disponível</option>
                ) : (
                  selectableAthletes.map((athlete) => (
                    <option key={athlete.id} value={athlete.id}>
                      {athlete.name}
                      {athlete.status === "inativo" ? " (Arquivado)" : ""}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            </div>
          </div>

          {/* Seletor de Exercício */}
          <div className="space-y-1.5 lg:col-span-5">
            <label
              htmlFor="loads-exercise-select"
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
            >
              <Dumbbell className="h-3.5 w-3.5 text-gold" />
              <span>Exercício</span>
            </label>
            <div className="relative">
              <select
                id="loads-exercise-select"
                value={selectedExercise}
                onChange={(e) => setSelectedExercise(e.target.value)}
                disabled={exerciseOptions.length === 0}
                className="h-10 w-full appearance-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 pl-3.5 pr-9 text-sm font-medium text-zinc-100 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20 disabled:opacity-50"
              >
                {exerciseOptions.length === 0 ? (
                  <option value="">Sem exercícios registados</option>
                ) : (
                  exerciseOptions.map((opt) => (
                    <option key={opt.name} value={opt.name}>
                      {opt.name}
                      {opt.sessionsCount > 0
                        ? ` (${opt.sessionsCount} ${opt.sessionsCount === 1 ? "sessão" : "sessões"})`
                        : " (Sem histórico)"}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            </div>
          </div>

          {/* Filtro de Período */}
          <div className="space-y-1.5 lg:col-span-3">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <Calendar className="h-3.5 w-3.5 text-gold" />
              <span>Período</span>
            </span>
            <div
              role="group"
              aria-label="Filtrar por período"
              className="grid h-10 grid-cols-3 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1"
            >
              {(
                [
                  { id: "30d", label: "30 dias" },
                  { id: "90d", label: "90 dias" },
                  { id: "all", label: "Tudo" },
                ] as const
              ).map((option) => {
                const active = periodFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPeriodFilter(option.id)}
                    className={cn(
                      "rounded-lg text-xs font-semibold transition-colors",
                      active
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Empty Athlete Guard */}
      {!currentAthlete ? (
        <EmptyState
          icon={Users}
          variant="default"
          title="Nenhum aluno ativo selecionado"
          description="Cadastre um aluno na aba Atletas & Alunos para registar cargas e acompanhar a evolução de força."
          actionLabel="Ir para Atletas & Alunos"
          onAction={() => {
            router.push("/athletes");
          }}
        />
      ) : isLoadingLogs ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10">
          <LpsPulse size="md" label="Carregando histórico de progressão..." />
        </div>
      ) : (
        <>
          {/* 3 Matte KPI Cards */}
          <section
            aria-label="Indicadores de progressão"
            className="grid grid-cols-1 gap-4 sm:grid-cols-3"
          >
            {/* KPI 1: Recorde Pessoal (PR) */}
            <GlassCard
              padding="md"
              className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Recorde Pessoal (PR)
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-100 sm:text-3xl">
                    {prRecord
                      ? `${prRecord.load_kg.toLocaleString("pt-BR")} kg`
                      : "—"}
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-gold">
                  <Trophy className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-xs text-zinc-500">
                {prRecord
                  ? `Máxima em ${formatIsoDatePtBr(prRecord.performed_date)} (${prRecord.sets} × ${prRecord.reps})`
                  : selectedExercise
                    ? `Sem registos para ${selectedExercise}`
                    : "Registe uma sessão para calcular o PR"}
              </p>
            </GlassCard>

            {/* KPI 2: Progressão (Carga Atual vs Sessão Anterior) */}
            <GlassCard
              padding="md"
              className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Progressão de Carga
                  </p>
                  {!progressionStats ? (
                    <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-100 sm:text-3xl">
                      —
                    </p>
                  ) : progressionStats.isBaselineOnly ? (
                    <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-200 sm:text-3xl">
                      {progressionStats.latest.load_kg.toLocaleString("pt-BR")}{" "}
                      kg
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-baseline gap-2">
                      <span
                        className={cn(
                          "text-2xl font-bold tabular-nums sm:text-3xl",
                          progressionStats.deltaKg > 0
                            ? "text-emerald-400"
                            : progressionStats.deltaKg < 0
                              ? "text-amber-300"
                              : "text-zinc-200"
                        )}
                      >
                        {progressionStats.deltaKg > 0 ? "+" : ""}
                        {progressionStats.deltaKg.toLocaleString("pt-BR")} kg
                      </span>
                      <span
                        className={cn(
                          "rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                          progressionStats.deltaKg > 0
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                            : progressionStats.deltaKg < 0
                              ? "border-amber-500/25 bg-amber-500/10 text-amber-300"
                              : "border-zinc-800 bg-zinc-950 text-zinc-400"
                        )}
                      >
                        {progressionStats.deltaPct > 0 ? "+" : ""}
                        {progressionStats.deltaPct.toLocaleString("pt-BR")}%
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-300">
                  {progressionStats && !progressionStats.isBaselineOnly ? (
                    progressionStats.deltaKg > 0 ? (
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                    ) : progressionStats.deltaKg < 0 ? (
                      <TrendingDown className="h-4 w-4 text-amber-300" />
                    ) : (
                      <Minus className="h-4 w-4 text-zinc-400" />
                    )
                  ) : (
                    <TrendingUp className="h-4 w-4 text-gold" />
                  )}
                </div>
              </div>

              <p className="mt-3 text-xs text-zinc-500">
                {!progressionStats
                  ? "Aguardando sessões no período"
                  : progressionStats.isBaselineOnly
                    ? `Carga base inicial em ${formatIsoDatePtBr(progressionStats.latest.performed_date)}`
                    : `Atual ${progressionStats.latest.load_kg.toLocaleString("pt-BR")} kg vs ${progressionStats.previous?.load_kg.toLocaleString("pt-BR")} kg (${formatIsoDatePtBr(progressionStats.previous?.performed_date ?? "")})`}
              </p>
            </GlassCard>

            {/* KPI 3: Volume / Tonelagem da Última Sessão */}
            <GlassCard
              padding="md"
              className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Volume da Última Sessão
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-100 sm:text-3xl">
                    {progressionStats
                      ? `${progressionStats.latest.volume_kg.toLocaleString("pt-BR")} kg`
                      : "—"}
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-gold">
                  <Layers className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-xs text-zinc-500">
                {progressionStats
                  ? `${progressionStats.latest.sets} séries × ${progressionStats.latest.reps} reps × ${progressionStats.latest.load_kg.toLocaleString("pt-BR")} kg`
                  : "Tonelagem (séries × reps × carga)"}
              </p>
            </GlassCard>
          </section>

          {/* Gráfico de Evolução (Recharts) */}
          <GlassCard
            padding="md"
            className="space-y-4 border-zinc-800/85 bg-zinc-900/50 shadow-none"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-gold" />
                  <h2 className="text-base font-bold text-zinc-100">
                    {selectedExercise
                      ? `Evolução • ${selectedExercise}`
                      : "Curva de Evolução"}
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {chartData.length > 0
                    ? `${chartData.length} ${chartData.length === 1 ? "sessão registada" : "sessões registadas"} no período selecionado`
                    : "Toque ou passe o cursor sobre os pontos para inspecionar cada sessão"}
                </p>
              </div>

              {/* Alternância Discreta: Carga vs Volume */}
              <div
                role="group"
                aria-label="Métrica do gráfico"
                className="inline-flex self-start rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1 sm:self-auto"
              >
                <button
                  type="button"
                  aria-pressed={metricMode === "load"}
                  onClick={() => setMetricMode("load")}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    metricMode === "load"
                      ? "bg-zinc-800 text-gold"
                      : "text-zinc-400 hover:text-zinc-200"
                  )}
                >
                  Carga (kg)
                </button>
                <button
                  type="button"
                  aria-pressed={metricMode === "volume"}
                  onClick={() => setMetricMode("volume")}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    metricMode === "volume"
                      ? "bg-zinc-800 text-gold"
                      : "text-zinc-400 hover:text-zinc-200"
                  )}
                >
                  Volume (kg)
                </button>
              </div>
            </div>

            {chartData.length === 0 ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-8 text-center">
                <Dumbbell className="h-7 w-7 text-zinc-600" />
                <p className="mt-3 text-sm font-semibold text-zinc-300">
                  {selectedExercise
                    ? `Nenhuma sessão de ${selectedExercise} neste período`
                    : "Nenhum histórico de carga registado para este aluno"}
                </p>
                <p className="mt-1 max-w-md text-xs text-zinc-500">
                  Ajuste cargas no Chão de Fábrica durante o treino ou adicione
                  um registo manual para visualizar o gráfico de evolução.
                </p>
                <GoldButton
                  type="button"
                  variant="secondary"
                  icon={<Plus className="h-4 w-4" />}
                  onClick={handleOpenCreateModal}
                  className="mt-4 h-9 px-4 text-xs"
                >
                  + Registar Carga
                </GoldButton>
              </div>
            ) : (
              <div className="h-[270px] w-full pt-2 sm:h-[300px]">
                {isClientMounted ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient
                          id="lpsMatteGoldArea"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="#D4AF37"
                            stopOpacity={0.18}
                          />
                          <stop
                            offset="95%"
                            stopColor="#D4AF37"
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>

                      <CartesianGrid
                        stroke="#27272a"
                        strokeDasharray="3 3"
                        vertical={false}
                      />

                      <XAxis
                        dataKey="shortDate"
                        stroke="#71717a"
                        tick={{ fill: "#a1a1aa", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        dy={6}
                      />

                      <YAxis
                        stroke="#71717a"
                        tick={{ fill: "#a1a1aa", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={52}
                        domain={["auto", "auto"]}
                        tickFormatter={(val: number) => `${val}`}
                      />

                      <Tooltip
                        content={
                          <EvolutionChartTooltip metricMode={metricMode} />
                        }
                        cursor={{
                          stroke: "#52525b",
                          strokeWidth: 1,
                          strokeDasharray: "3 3",
                        }}
                      />

                      <Area
                        type="monotone"
                        dataKey={metricMode === "load" ? "loadKg" : "volumeKg"}
                        stroke="#D4AF37"
                        strokeWidth={2}
                        fill="url(#lpsMatteGoldArea)"
                        dot={{
                          r: 3.5,
                          fill: "#09090b",
                          stroke: "#D4AF37",
                          strokeWidth: 2,
                        }}
                        activeDot={{
                          r: 5.5,
                          fill: "#D4AF37",
                          stroke: "#09090b",
                          strokeWidth: 2,
                        }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : null}
              </div>
            )}
          </GlassCard>

          {/* Histórico Cronológico de Sessões */}
          <GlassCard
            padding="md"
            className="space-y-4 border-zinc-800/85 bg-zinc-900/50 shadow-none"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-bold text-zinc-100">
                  Histórico de Sessões
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Registos cronológicos sincronizados entre Chão de Fábrica,
                  Desktop e Mobile.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Escopo do histórico"
                  className="inline-flex rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1"
                >
                  <button
                    type="button"
                    onClick={() => setHistoryScope("selected")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                      historyScope === "selected"
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    Exercício Atual
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryScope("all")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                      historyScope === "all"
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    Todos ({logs.length})
                  </button>
                </div>

                <GoldButton
                  type="button"
                  variant="secondary"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={handleOpenCreateModal}
                  className="h-9 px-3.5 text-xs"
                >
                  + Registar Carga
                </GoldButton>
              </div>
            </div>

            {historyList.length === 0 ? (
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-4 py-8 text-center">
                <p className="text-sm font-medium text-zinc-300">
                  Nenhum registo encontrado para os filtros atuais.
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Utilize o botão &quot;+ Registar Carga&quot; para lançar uma
                  sessão manual ou retroativa.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table View */}
                <div className="hidden overflow-x-auto rounded-xl border border-zinc-800/80 bg-zinc-950/70 md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-zinc-800/80 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        <th className="px-4 py-3">Data</th>
                        <th className="px-4 py-3">Exercício</th>
                        <th className="px-4 py-3">Carga</th>
                        <th className="px-4 py-3">Séries × Reps</th>
                        <th className="px-4 py-3">Volume</th>
                        <th className="px-4 py-3">Observações</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {historyList.map((entry) => {
                        const isSelectedEx =
                          entry.exercise_name.trim().toLowerCase() ===
                          selectedExercise.trim().toLowerCase();
                        const isPr =
                          isSelectedEx &&
                          allTimePrLoadKg > 0 &&
                          entry.load_kg === allTimePrLoadKg;

                        return (
                          <tr
                            key={entry.id}
                            className="transition-colors hover:bg-zinc-900/50"
                          >
                            <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums text-zinc-200">
                              {formatIsoDatePtBr(entry.performed_date)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedExercise(entry.exercise_name)
                                  }
                                  className="font-medium text-zinc-100 hover:text-gold"
                                >
                                  {entry.exercise_name}
                                </button>
                                {isPr ? (
                                  <span className="rounded border border-gold/35 bg-gold/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                                    PR
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-bold tabular-nums text-gold">
                              {entry.load_kg.toLocaleString("pt-BR")} kg
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-300">
                              {entry.sets} × {entry.reps}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums text-zinc-200">
                              {entry.volume_kg.toLocaleString("pt-BR")} kg
                            </td>
                            <td className="max-w-xs truncate px-4 py-3 text-xs text-zinc-400">
                              {entry.notes || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditModal(entry)}
                                  title="Editar registo"
                                  aria-label={`Editar registo de ${entry.exercise_name} em ${formatIsoDatePtBr(entry.performed_date)}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteLog(entry)}
                                  title="Excluir registo"
                                  aria-label={`Excluir registo de ${entry.exercise_name} em ${formatIsoDatePtBr(entry.performed_date)}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-red-900/70 hover:bg-red-950/30 hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards View — 100% Feature Parity */}
                <div className="space-y-3 md:hidden">
                  {historyList.map((entry) => {
                    const isSelectedEx =
                      entry.exercise_name.trim().toLowerCase() ===
                      selectedExercise.trim().toLowerCase();
                    const isPr =
                      isSelectedEx &&
                      allTimePrLoadKg > 0 &&
                      entry.load_kg === allTimePrLoadKg;

                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-zinc-800/85 bg-zinc-950/80 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold tabular-nums text-zinc-400">
                                {formatIsoDatePtBr(entry.performed_date)}
                              </span>
                              {isPr ? (
                                <span className="rounded border border-gold/35 bg-gold/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                                  PR
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedExercise(entry.exercise_name)
                              }
                              className="mt-1 truncate text-left text-sm font-bold text-zinc-100 hover:text-gold"
                            >
                              {entry.exercise_name}
                            </button>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(entry)}
                              aria-label="Editar registo"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 active:scale-95"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteLog(entry)}
                              aria-label="Excluir registo"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-red-400 active:scale-95"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-3 py-2">
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                              Carga
                            </p>
                            <p className="mt-0.5 text-sm font-bold tabular-nums text-gold">
                              {entry.load_kg.toLocaleString("pt-BR")} kg
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                              Séries × Reps
                            </p>
                            <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-200">
                              {entry.sets} × {entry.reps}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                              Volume
                            </p>
                            <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-200">
                              {entry.volume_kg.toLocaleString("pt-BR")} kg
                            </p>
                          </div>
                        </div>

                        {entry.notes ? (
                          <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                            {entry.notes}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </GlassCard>
        </>
      )}

      {/* Modal: + Registar Carga / Editar Registo */}
      <ExerciseLogModal
        isOpen={isLogModalOpen}
        athleteId={currentAthlete?.id ?? ""}
        athleteName={currentAthlete?.name ?? ""}
        defaultExerciseName={selectedExercise}
        suggestedExercises={suggestedExerciseNames}
        editingLog={editingLog}
        onClose={() => {
          setIsLogModalOpen(false);
          setEditingLog(null);
        }}
        onSaved={handleLogSaved}
      />

      {/* Modal de Confirmação de Exclusão */}
      <AnimatePresence>
        {pendingDeleteLog ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-log-dialog-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isDeletingLog) setPendingDeleteLog(null);
              }}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative z-10 w-full max-w-md"
            >
              <GlassCard
                padding="lg"
                className="border-zinc-800 bg-zinc-950 shadow-2xl"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-900/60 bg-red-950/40 text-red-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3
                      id="delete-log-dialog-title"
                      className="text-base font-bold text-zinc-100"
                    >
                      Excluir registo de carga?
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                      A sessão de{" "}
                      <strong className="text-zinc-200">
                        {pendingDeleteLog.exercise_name}
                      </strong>{" "}
                      ({pendingDeleteLog.load_kg.toLocaleString("pt-BR")} kg em{" "}
                      {formatIsoDatePtBr(pendingDeleteLog.performed_date)}) será
                      removida localmente e no Supabase.
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                  <GoldButton
                    type="button"
                    variant="secondary"
                    disabled={isDeletingLog}
                    onClick={() => setPendingDeleteLog(null)}
                    className="w-full sm:w-auto"
                  >
                    Cancelar
                  </GoldButton>
                  <button
                    type="button"
                    disabled={isDeletingLog}
                    onClick={() => void handleConfirmDeleteLog()}
                    className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-red-800/80 bg-red-950/70 px-4 text-sm font-semibold text-red-200 transition-colors hover:bg-red-900/60 disabled:opacity-50 sm:w-auto"
                  >
                    {isDeletingLog ? "Excluindo..." : "Confirmar Exclusão"}
                  </button>
                </div>
              </GlassCard>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Toast Minimalista */}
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
