"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CloudOff,
  Database,
  Dumbbell,
  Flame,
  Image as ImageIcon,
  Link2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Timer,
  Users,
  Video,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { SwipeActionRow } from "@/components/ui/swipe-action-row";
import {
  buildBiomechanicalBlocks,
  type ExerciseBlock,
} from "@/lib/biomechanics";
import { buildOfflineBiomechanicsSvgDataUrl } from "@/lib/media-catalog";
import {
  cacheAthletesLocally,
  cacheWorkoutLocally,
  flushOfflineQueueToSupabase,
  getCachedExerciseMediaOffline,
  getOfflineFactoryFloorSnapshot,
  getPendingOfflineMutationsCount,
  saveExerciseExecutionOfflineFirst,
  setLastSelectedAthleteOffline,
} from "@/lib/dexie";
import { fetchAthletesFromSupabase } from "@/lib/supabase/athletes";
import {
  getLocalIsoDate,
  upsertExerciseLogOfflineFirst,
} from "@/lib/supabase/exercise-logs";
import {
  DEVICE_PREFERENCES_UPDATED_EVENT,
  OPERATIONAL_DEFAULTS_UPDATED_EVENT,
  readDevicePreferencesSync,
  readOperationalDefaultsSync,
  type DevicePreferences,
  type OperationalDefaults,
} from "@/lib/supabase/trainer-profile";
import { fetchOrCreateAthleteWorkout } from "@/lib/supabase/workouts";
import type {
  AthleteRecord,
  ExercisePrescription,
  WorkoutRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface FactoryFloorViewProps {
  initialAthletes: AthleteRecord[];
  initialExercises: ExercisePrescription[];
  initialSelectedAthleteId?: string;
  trainerName: string;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function triggerRestCompleteAlert(): void {
  if (typeof window === "undefined") return;

  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // Fallback silencioso caso vibração não seja suportada
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.14);

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Fallback silencioso caso áudio esteja restrito pelo navegador
  }
}

export function FactoryFloorView({
  initialAthletes,
  initialExercises,
  initialSelectedAthleteId,
  trainerName,
}: FactoryFloorViewProps) {
  const [athletes, setAthletes] = useState<AthleteRecord[]>(initialAthletes);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    initialSelectedAthleteId ??
      initialAthletes.find((a) => a.status === "ativo")?.id ??
      ""
  );
  const [workout, setWorkout] = useState<WorkoutRecord | null>(null);
  const [exercises, setExercises] =
    useState<ExercisePrescription[]>(initialExercises);

  // Offline / Sync Telemetry State
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(true);
  const [simulateOffline, setSimulateOffline] = useState<boolean>(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncingQueue, setIsSyncingQueue] = useState<boolean>(false);
  const [lastSyncFeedback, setLastSyncFeedback] = useState<string | null>(null);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const [transitionHintMessage, setTransitionHintMessage] = useState<
    string | null
  >(null);

  // Padrões Operacionais & Preferências do Dispositivo (/settings)
  const [operationalDefaults, setOperationalDefaults] =
    useState<OperationalDefaults>(() => readOperationalDefaultsSync());
  const [devicePrefs, setDevicePrefs] = useState<DevicePreferences>(() =>
    readDevicePreferencesSync()
  );

  // Gym Rest Countdown Timer State
  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(
    () => readOperationalDefaultsSync().defaultRestSeconds
  );
  const [restTargetDuration, setRestTargetDuration] = useState<number>(
    () => readOperationalDefaultsSync().defaultRestSeconds
  );
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);

  useEffect(() => {
    const ops = readOperationalDefaultsSync();
    setOperationalDefaults(ops);
    setDevicePrefs(readDevicePreferencesSync());
    setRestTargetDuration(ops.defaultRestSeconds);
    setRestSecondsLeft(ops.defaultRestSeconds);

    function handleOpsUpdated() {
      const nextOps = readOperationalDefaultsSync();
      setOperationalDefaults(nextOps);
      setRestTargetDuration((prevTarget) => {
        setRestSecondsLeft((prevLeft) =>
          prevLeft === prevTarget ? nextOps.defaultRestSeconds : prevLeft
        );
        return nextOps.defaultRestSeconds;
      });
    }

    function handleDeviceUpdated() {
      setDevicePrefs(readDevicePreferencesSync());
    }

    window.addEventListener(
      OPERATIONAL_DEFAULTS_UPDATED_EVENT,
      handleOpsUpdated
    );
    window.addEventListener(
      DEVICE_PREFERENCES_UPDATED_EVENT,
      handleDeviceUpdated
    );

    return () => {
      window.removeEventListener(
        OPERATIONAL_DEFAULTS_UPDATED_EVENT,
        handleOpsUpdated
      );
      window.removeEventListener(
        DEVICE_PREFERENCES_UPDATED_EVENT,
        handleDeviceUpdated
      );
    };
  }, []);

  // Screen Wake Lock API (ativado automaticamente ao abrir /factory-floor quando ligado nas Preferências)
  useEffect(() => {
    if (!devicePrefs.keepScreenAwake) return;
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      return;
    }

    let cancelled = false;
    let activeSentinel: { release: () => Promise<void> } | null = null;

    async function acquireWakeLock() {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const navWithWake = navigator as Navigator & {
          wakeLock?: {
            request: (type: "screen") => Promise<{ release: () => Promise<void> }>;
          };
        };
        if (navWithWake.wakeLock) {
          activeSentinel = await navWithWake.wakeLock.request("screen");
        }
      } catch {
        // Fallback silencioso se o navegador ou bateria bloquear o Wake Lock
      }
    }

    void acquireWakeLock();

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void acquireWakeLock();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (activeSentinel) {
        void activeSentinel.release().catch(() => {});
      }
    };
  }, [devicePrefs.keepScreenAwake]);

  // Floating Execution Media Player State (Offline-First Image vs Online YouTube)
  const [activeMediaExerciseId, setActiveMediaExerciseId] = useState<
    string | null
  >(null);
  const [activeOfflineBlobDataUrl, setActiveOfflineBlobDataUrl] = useState<
    string | null
  >(null);
  const [forceStaticImageInPlayer, setForceStaticImageInPlayer] =
    useState<boolean>(false);

  useEffect(() => {
    if (!activeMediaExerciseId) {
      setActiveOfflineBlobDataUrl(null);
      return;
    }
    void getCachedExerciseMediaOffline(activeMediaExerciseId).then((cached) => {
      setActiveOfflineBlobDataUrl(cached);
    });
  }, [activeMediaExerciseId]);

  const effectiveOnline = isBrowserOnline && !simulateOffline;

  const { blocks } = useMemo(
    () => buildBiomechanicalBlocks(exercises),
    [exercises]
  );

  // Execute queue flush to Supabase with robust error handling and UI feedback
  const runAutoSync = useCallback(async () => {
    if (!effectiveOnline) {
      setSyncErrorMessage(
        "Modo Offline ativo. Desative a simulação offline ou restabeleça a Internet antes de sincronizar."
      );
      return;
    }

    setIsSyncingQueue(true);
    setSyncErrorMessage(null);

    try {
      const result = await flushOfflineQueueToSupabase();
      setPendingSyncCount(result.remainingCount);

      if (result.error) {
        console.error(
          "[LPS FactoryFloor] Falha reportada ao sincronizar fila Dexie:",
          result.error
        );
        setSyncErrorMessage(result.error);
      } else if (result.flushedCount > 0) {
        setLastSyncFeedback(
          `${result.flushedCount} alteração(ões) sincronizada(s) com sucesso no Supabase.`
        );
        window.setTimeout(() => setLastSyncFeedback(null), 4000);
      }
    } catch (err) {
      console.error(
        "[LPS FactoryFloor] Exceção não tratada durante sincronização manual:",
        err
      );
      setSyncErrorMessage(
        err instanceof Error
          ? err.message
          : "Falha crítica ao comunicar com o Supabase."
      );
    } finally {
      setIsSyncingQueue(false);
    }
  }, [effectiveOnline]);

  // 1. Monitor browser online/offline events for automatic reconnection sync
  useEffect(() => {
    setIsBrowserOnline(
      typeof navigator !== "undefined" ? navigator.onLine : true
    );

    function handleOnline() {
      setIsBrowserOnline(true);
      setSyncErrorMessage(null);
      void runAutoSync();
    }

    function handleOffline() {
      setIsBrowserOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [runAutoSync]);

  // Trigger auto-sync whenever simulated offline mode is turned off and items are waiting
  useEffect(() => {
    if (effectiveOnline && pendingSyncCount > 0) {
      void runAutoSync();
    }
  }, [effectiveOnline, pendingSyncCount, runAutoSync]);

  // 2. Hydrate immediately from Dexie.js (Offline-First), then refresh from Supabase on initial load / athlete switch
  useEffect(() => {
    let active = true;

    async function hydrateOfflineThenRemote() {
      try {
        if (initialAthletes.length > 0) {
          await cacheAthletesLocally(initialAthletes);
        }

        // Step A: Instant read from local Dexie.js IndexedDB
        const localSnap = await getOfflineFactoryFloorSnapshot(
          selectedAthleteId || undefined
        );

        if (!active) return;

        if (localSnap.athletes.length > 0) {
          setAthletes(localSnap.athletes);
        }
        if (localSnap.selectedAthlete && !selectedAthleteId) {
          setSelectedAthleteId(localSnap.selectedAthlete.id);
        }
        if (localSnap.workout) {
          setWorkout(localSnap.workout);
        }
        if (localSnap.exercises.length > 0) {
          setExercises(localSnap.exercises);
        }
        setPendingSyncCount(localSnap.pendingSyncCount);

        // Step B: If online, flush pending queue first, then fetch latest from Supabase
        const currentlyOnline =
          typeof navigator !== "undefined" ? navigator.onLine : true;

        if (currentlyOnline) {
          const flushRes = await flushOfflineQueueToSupabase();
          if (active) {
            setPendingSyncCount(flushRes.remainingCount);
            if (flushRes.error) {
              setSyncErrorMessage(flushRes.error);
            }
          }

          const remoteAthletes = await fetchAthletesFromSupabase();
          if (!active) return;

          const targetId =
            selectedAthleteId ||
            localSnap.selectedAthlete?.id ||
            remoteAthletes.find((a) => a.status === "ativo")?.id ||
            "";

          if (remoteAthletes.length > 0) {
            setAthletes(remoteAthletes);
          }

          if (targetId) {
            setSelectedAthleteId(targetId);
            await setLastSelectedAthleteOffline(targetId);
            const remoteBundle = await fetchOrCreateAthleteWorkout(targetId);
            if (!active) return;
            if (remoteBundle.workout) {
              setWorkout(remoteBundle.workout);
              await cacheWorkoutLocally(
                remoteBundle.workout,
                remoteBundle.exercises
              );
              const mergedSnap = await getOfflineFactoryFloorSnapshot(targetId);
              if (active && mergedSnap.exercises.length > 0) {
                setExercises(mergedSnap.exercises);
              } else if (active) {
                setExercises(remoteBundle.exercises);
              }
            }
          }
        }
      } catch (err) {
        console.error(
          "[LPS FactoryFloor] Erro ao hidratar estado inicial:",
          err
        );
      }
    }

    void hydrateOfflineThenRemote();

    return () => {
      active = false;
    };
  }, [initialAthletes, selectedAthleteId]);

  // 3. Rest Countdown Interval
  useEffect(() => {
    if (!isTimerRunning) return;
    const interval = window.setInterval(() => {
      setRestSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsTimerRunning(false);
          if (devicePrefs.restSoundAndVibration) {
            triggerRestCompleteAlert();
          }
          return restTargetDuration;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isTimerRunning, restTargetDuration, devicePrefs.restSoundAndVibration]);

  const activeAthletes = athletes.filter((a) => a.status === "ativo");
  const selectedAthlete =
    athletes.find((a) => a.id === selectedAthleteId) ??
    activeAthletes[0] ??
    null;

  const activeMediaExercise = useMemo(
    () =>
      exercises.find((item) => item.id === activeMediaExerciseId) ?? null,
    [exercises, activeMediaExerciseId]
  );

  function handleToggleFloatingMedia(exerciseId: string) {
    setForceStaticImageInPlayer(false);
    setActiveMediaExerciseId((prev) =>
      prev === exerciseId ? null : exerciseId
    );
  }

  const completedCount = exercises.filter((item) => item.completedInGym).length;
  const totalExercises = exercises.length;
  const progressPercentage =
    totalExercises > 0
      ? Math.round((completedCount / totalExercises) * 100)
      : 0;

  async function handleSelectAthlete(athleteId: string) {
    setSyncErrorMessage(null);
    setTransitionHintMessage(null);
    setSelectedAthleteId(athleteId);
    await setLastSelectedAthleteOffline(athleteId);

    const localSnap = await getOfflineFactoryFloorSnapshot(athleteId);
    if (localSnap.workout) {
      setWorkout(localSnap.workout);
      setExercises(localSnap.exercises);
    }

    if (effectiveOnline) {
      const remoteBundle = await fetchOrCreateAthleteWorkout(athleteId);
      if (remoteBundle.workout) {
        setWorkout(remoteBundle.workout);
        setExercises(remoteBundle.exercises);
      }
    }
  }

  function ensureActiveWorkoutRecord(): WorkoutRecord {
    const activeWorkoutRecord: WorkoutRecord = workout ?? {
      id: `local-wrk-${selectedAthlete?.id ?? "default"}`,
      athlete_id: selectedAthlete?.id ?? "default",
      trainer_id: selectedAthlete?.trainer_id ?? "trainer",
      title: "Microciclo A • Hipertrofia & Força",
      status: "ativo",
      created_at: new Date().toISOString(),
    };
    if (!workout) {
      setWorkout(activeWorkoutRecord);
    }
    return activeWorkoutRecord;
  }

  async function handleSwipeToggleComplete(
    exerciseId: string,
    parentBlock: ExerciseBlock
  ) {
    const target = exercises.find((ex) => ex.id === exerciseId);
    if (!target) return;

    setSyncErrorMessage(null);

    const nextCompleted = !target.completedInGym;
    const updatedExercise: ExercisePrescription = {
      ...target,
      completedInGym: nextCompleted,
    };

    const nextExercises = exercises.map((ex) =>
      ex.id === exerciseId ? updatedExercise : ex
    );
    setExercises(nextExercises);

    // Biomechanical Block Rest Rule:
    // Only trigger the Rest Countdown Timer when the ENTIRE block is completed!
    if (nextCompleted) {
      const isEntireBlockNowCompleted = parentBlock.items.every((item) =>
        item.exercise.id === exerciseId
          ? nextCompleted
          : Boolean(item.exercise.completedInGym)
      );

      if (isEntireBlockNowCompleted) {
        const blockRest =
          parentBlock.restSecondsAtEnd ||
          operationalDefaults.defaultRestSeconds ||
          60;
        setTransitionHintMessage(null);
        setRestTargetDuration(blockRest);
        setRestSecondsLeft(blockRest);
        setIsTimerRunning(true);
      } else {
        const nextPendingInBlock = parentBlock.items.find((item) =>
          item.exercise.id === exerciseId
            ? false
            : !item.exercise.completedInGym
        );
        setIsTimerRunning(false);
        setTransitionHintMessage(
          nextPendingInBlock
            ? `Bloco #${parentBlock.blockNumber} (${parentBlock.kindLabel}): Transição imediata (0s) para ${nextPendingInBlock.displayCode} — ${nextPendingInBlock.exercise.name}.`
            : null
        );
      }
    } else {
      setTransitionHintMessage(null);
    }

    const activeWorkoutRecord = ensureActiveWorkoutRecord();

    setIsSyncingQueue(effectiveOnline);
    const result = await saveExerciseExecutionOfflineFirst({
      workout: activeWorkoutRecord,
      updatedExercise,
      mutationType: "toggle_complete",
      forceQueueOnly: !effectiveOnline,
    });

    if (
      nextCompleted &&
      activeWorkoutRecord.athlete_id &&
      activeWorkoutRecord.athlete_id !== "default"
    ) {
      await upsertExerciseLogOfflineFirst({
        athlete_id: activeWorkoutRecord.athlete_id,
        workout_id: activeWorkoutRecord.id,
        exercise_id: updatedExercise.id,
        exercise_name: updatedExercise.name,
        load_kg: updatedExercise.loadKg,
        sets: updatedExercise.sets,
        reps: updatedExercise.reps,
        performed_date: getLocalIsoDate(),
        forceQueueOnly: !effectiveOnline,
      });
    }

    const totalPending = await getPendingOfflineMutationsCount();
    setPendingSyncCount(totalPending);
    if (result.error) {
      setSyncErrorMessage(result.error);
    }
    setIsSyncingQueue(false);
  }

  async function handleToggleCompleteEntireBlock(block: ExerciseBlock) {
    setSyncErrorMessage(null);
    const nextCompletedState = !block.allCompletedInGym;

    const blockIds = new Set(block.items.map((i) => i.exercise.id));
    const nextExercises = exercises.map((ex) =>
      blockIds.has(ex.id) ? { ...ex, completedInGym: nextCompletedState } : ex
    );
    setExercises(nextExercises);

    if (nextCompletedState) {
      const blockRest =
        block.restSecondsAtEnd || operationalDefaults.defaultRestSeconds || 60;
      setTransitionHintMessage(null);
      setRestTargetDuration(blockRest);
      setRestSecondsLeft(blockRest);
      setIsTimerRunning(true);
    } else {
      setIsTimerRunning(false);
    }

    const activeWorkoutRecord = ensureActiveWorkoutRecord();
    setIsSyncingQueue(effectiveOnline);

    let lastError: string | null = null;
    const todayDate = getLocalIsoDate();

    for (const item of block.items) {
      const updatedEx: ExercisePrescription = {
        ...item.exercise,
        completedInGym: nextCompletedState,
      };
      const res = await saveExerciseExecutionOfflineFirst({
        workout: activeWorkoutRecord,
        updatedExercise: updatedEx,
        mutationType: "toggle_complete",
        forceQueueOnly: !effectiveOnline,
      });
      if (res.error) lastError = res.error;

      if (
        nextCompletedState &&
        activeWorkoutRecord.athlete_id &&
        activeWorkoutRecord.athlete_id !== "default"
      ) {
        await upsertExerciseLogOfflineFirst({
          athlete_id: activeWorkoutRecord.athlete_id,
          workout_id: activeWorkoutRecord.id,
          exercise_id: updatedEx.id,
          exercise_name: updatedEx.name,
          load_kg: updatedEx.loadKg,
          sets: updatedEx.sets,
          reps: updatedEx.reps,
          performed_date: todayDate,
          forceQueueOnly: !effectiveOnline,
        });
      }
    }

    const totalPending = await getPendingOfflineMutationsCount();
    setPendingSyncCount(totalPending);
    if (lastError) setSyncErrorMessage(lastError);
    setIsSyncingQueue(false);
  }

  async function handleFatFingerLoadAdjust(
    exerciseId: string,
    deltaKg: number
  ) {
    const target = exercises.find((ex) => ex.id === exerciseId);
    if (!target) return;

    setSyncErrorMessage(null);

    const updatedExercise: ExercisePrescription = {
      ...target,
      loadKg: Math.max(0, target.loadKg + deltaKg),
    };

    const nextExercises = exercises.map((ex) =>
      ex.id === exerciseId ? updatedExercise : ex
    );
    setExercises(nextExercises);

    const activeWorkoutRecord = ensureActiveWorkoutRecord();

    setIsSyncingQueue(effectiveOnline);
    const result = await saveExerciseExecutionOfflineFirst({
      workout: activeWorkoutRecord,
      updatedExercise,
      mutationType: "adjust_load",
      forceQueueOnly: !effectiveOnline,
    });

    if (
      activeWorkoutRecord.athlete_id &&
      activeWorkoutRecord.athlete_id !== "default"
    ) {
      await upsertExerciseLogOfflineFirst({
        athlete_id: activeWorkoutRecord.athlete_id,
        workout_id: activeWorkoutRecord.id,
        exercise_id: updatedExercise.id,
        exercise_name: updatedExercise.name,
        load_kg: updatedExercise.loadKg,
        sets: updatedExercise.sets,
        reps: updatedExercise.reps,
        performed_date: getLocalIsoDate(),
        forceQueueOnly: !effectiveOnline,
      });
    }

    const totalPending = await getPendingOfflineMutationsCount();
    setPendingSyncCount(totalPending);
    if (result.error) {
      setSyncErrorMessage(result.error);
    }
    setIsSyncingQueue(false);
  }

  return (
    <div className="w-full">
      {/* DESKTOP GUARD: Hidden on Mobile, informs Desktop users that /factory-floor is mobile-exclusive */}
      <div className="hidden lg:flex lg:min-h-[75vh] lg:items-center lg:justify-center">
        <GlassCard
          variant="gold-accent"
          padding="lg"
          className="max-w-lg text-center space-y-5"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
            <Smartphone className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <span className="rounded-full border border-gold/30 bg-gold/10 px-3 py-0.5 text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
              Vista Exclusiva Mobile • Chão de Fábrica
            </span>
            <h1 className="text-xl font-bold text-zinc-100">
              Interface Otimizada para o Ginásio
            </h1>
            <p className="text-xs leading-relaxed text-zinc-400">
              A rota <code className="text-gold">/factory-floor</code> foi
              desenhada exclusivamente para operação tátil (Fat-Finger e Swipe)
              em dispositivos móveis. Redimensione a janela do navegador abaixo
              de <code className="text-zinc-200">1024px</code> (ou utilize o
              modo dispositivo móvel do navegador) para operar o Chão de
              Fábrica.
            </p>
          </div>
          <div className="flex justify-center pt-2">
            <Link href="/">
              <GoldButton
                variant="primary"
                icon={<ArrowLeft className="h-4 w-4" />}
              >
                Voltar à Sala de Comando (Desktop)
              </GoldButton>
            </Link>
          </div>
        </GlassCard>
      </div>

      {/* MOBILE CHÃO DE FÁBRICA INTERFACE: Exclusively visible on mobile screens (lg:hidden) */}
      <div className="mx-auto max-w-xl space-y-5 lg:hidden">
        {/* 1. Top Mobile Header & Offline-First Dexie Status */}
        <GlassCard variant="gold-accent" padding="md" className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                    effectiveOnline
                      ? "border border-gold/40 bg-gold/15 text-gold"
                      : "border border-amber-500/50 bg-amber-950/60 text-amber-300"
                  )}
                >
                  {effectiveOnline ? (
                    <>
                      <Wifi className="h-3 w-3" />
                      <span>Online • Supabase</span>
                    </>
                  ) : (
                    <>
                      <CloudOff className="h-3 w-3" />
                      <span>Offline • Dexie.js</span>
                    </>
                  )}
                </span>

                {pendingSyncCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-gold/40 bg-zinc-950 px-2.5 py-0.5 text-[10px] font-semibold text-gold">
                    <Database className="h-3 w-3" />
                    {pendingSyncCount} em fila local
                  </span>
                ) : null}
              </div>

              <h1 className="mt-2 text-xl font-bold tracking-tight text-zinc-100">
                Chão de Fábrica
              </h1>
              <p className="text-xs text-zinc-400">
                Coach {trainerName} • Execução Tátil Offline-First
              </p>
            </div>

            {isSyncingQueue ? (
              <LpsPulse size="sm" />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSyncErrorMessage(null);
                  setSimulateOffline((prev) => !prev);
                }}
                className={cn(
                  "flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all active:scale-95",
                  simulateOffline
                    ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                    : "border-zinc-800 bg-zinc-950/90 text-zinc-300"
                )}
              >
                <CloudOff className="h-3.5 w-3.5" />
                <span>
                  {simulateOffline ? "Restaurar Rede" : "Simular Offline"}
                </span>
              </button>
            )}
          </div>

          {/* Sync Status, Transition Cue & Red Error Notification Banners */}
          <AnimatePresence mode="wait">
            {syncErrorMessage ? (
              <motion.div
                key="sync-error-banner"
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex items-start gap-2.5 rounded-xl border border-red-900/80 bg-red-950/55 px-3.5 py-3 text-xs leading-relaxed text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="flex-1">
                  <p className="font-semibold text-red-300">
                    Falha na Sincronização com o Supabase
                  </p>
                  <p className="mt-0.5 text-red-200/90">{syncErrorMessage}</p>
                </div>
              </motion.div>
            ) : transitionHintMessage ? (
              <motion.div
                key="superset-transition-banner"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex items-start gap-2.5 rounded-xl border border-gold/50 bg-gold/15 px-3.5 py-3 text-xs leading-relaxed text-zinc-100"
              >
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                <span>{transitionHintMessage}</span>
              </motion.div>
            ) : !effectiveOnline ? (
              <motion.div
                key="offline-banner"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-zinc-950/90 px-3.5 py-2.5 text-xs text-zinc-300"
              >
                <span className="flex items-center gap-2">
                  <Database className="h-4 w-4 shrink-0 text-gold" />
                  <span>
                    Modo Offline ativo. Séries concluídas são gravadas no
                    Dexie.js e enviadas ao restabelecer a ligação.
                  </span>
                </span>
              </motion.div>
            ) : lastSyncFeedback ? (
              <motion.div
                key="sync-success-banner"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3.5 py-2.5 text-xs font-medium text-gold"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{lastSyncFeedback}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Athlete Fat-Finger Selector Pills */}
          {activeAthletes.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">
                Atleta em Sessão
              </span>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {activeAthletes.map((athlete) => {
                  const isCurrent = selectedAthlete?.id === athlete.id;
                  return (
                    <button
                      key={athlete.id}
                      type="button"
                      onClick={() => void handleSelectAthlete(athlete.id)}
                      className={cn(
                        "flex min-h-[48px] shrink-0 items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm font-bold transition-all active:scale-95",
                        isCurrent
                          ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                          : "border-zinc-800 bg-zinc-950/90 text-zinc-300"
                      )}
                    >
                      <Users className="h-4 w-4" />
                      <span>{athlete.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </GlassCard>

        {/* 2. Fat-Finger Rest Countdown & Session Progress Card */}
        {selectedAthlete ? (
          <GlassCard padding="md" className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {/* Rest Countdown Box */}
              <div className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3.5">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span className="font-semibold uppercase tracking-wider">
                    Descanso de Bloco
                  </span>
                  <Timer className="h-4 w-4 text-gold" />
                </div>
                <p className="mt-1 text-2xl font-bold tracking-tight text-zinc-100">
                  {formatTimer(restSecondsLeft)}
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTimerRunning((prev) => !prev)}
                    aria-label={
                      isTimerRunning ? "Pausar descanso" : "Iniciar descanso"
                    }
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold active:scale-95"
                  >
                    {isTimerRunning ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pausar</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Iniciar</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsTimerRunning(false);
                      setRestSecondsLeft(restTargetDuration);
                    }}
                    aria-label="Reiniciar cronómetro"
                    className="flex min-h-[44px] w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 active:scale-95"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Session Progress Box */}
              <div className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3.5">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span className="font-semibold uppercase tracking-wider">
                    Progresso
                  </span>
                  <Flame className="h-4 w-4 text-gold" />
                </div>
                <div>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-gold">
                    {completedCount}/{totalExercises}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {progressPercentage}% da ficha concluída
                  </p>
                </div>
                <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-900">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPercentage}%` }}
                    className="h-full rounded-full bg-gold"
                  />
                </div>
              </div>
            </div>

            {pendingSyncCount > 0 ? (
              <GoldButton
                type="button"
                variant={syncErrorMessage ? "primary" : "secondary"}
                size="fat-finger"
                isLoading={isSyncingQueue}
                loadingLabel="A sincronizar Dexie com Supabase"
                icon={<RefreshCw className="h-4 w-4" />}
                onClick={() => void runAutoSync()}
                className="w-full"
              >
                {syncErrorMessage
                  ? `Tentar Novamente (${pendingSyncCount} na Fila)`
                  : `Sincronizar ${pendingSyncCount} Alteração(ões) Pendente(s)`}
              </GoldButton>
            ) : null}
          </GlassCard>
        ) : null}

        {/* 3. Tactile Execution Blocks (Single Exercises & Grouped Bi-sets/Tri-sets) */}
        {!selectedAthlete ? (
          <EmptyState
            icon={Users}
            size="fat-finger"
            badgeText="Chão de Fábrica • Sem Atleta"
            title="Nenhum atleta sob a sua gestão"
            description="Cadastre o seu primeiro atleta na Sala de Comando para carregar a ficha de treino no ginásio."
            actionLabel="Ir para Sala de Comando"
            onAction={() => {
              window.location.href = "/";
            }}
          />
        ) : blocks.length === 0 ? (
          <EmptyState
            icon={Dumbbell}
            size="fat-finger"
            badgeText={`Ficha Vazia • ${selectedAthlete.name}`}
            title="Nenhum exercício prescrito nesta ficha"
            description={`Adicione exercícios ao microciclo de ${selectedAthlete.name} na Sala de Comando para habilitá-los aqui no modo Swipe.`}
            actionLabel="Prescrever na Sala de Comando"
            onAction={() => {
              window.location.href = "/";
            }}
          />
        ) : (
          <div className="space-y-4 pb-6">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-gold">
                {workout?.title ?? "Sequência Prescrita"}
              </span>
              <span className="text-[11px] text-zinc-400">
                {blocks.length} etapa(s) biomecânica(s)
              </span>
            </div>

            {blocks.map((block) => {
              const isSuperset = block.items.length >= 2;

              if (isSuperset) {
                return (
                  <GlassCard
                    key={block.blockKey}
                    variant="gold-accent"
                    padding="md"
                    className="space-y-3.5"
                  >
                    {/* Superset Stage Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold/25 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-zinc-950">
                          <Link2 className="h-3.5 w-3.5 stroke-[2.5]" />
                          {block.kindLabel} • Etapa #{block.blockNumber}
                        </span>
                      </div>

                      <span className="inline-flex items-center gap-1 rounded-lg border border-gold/30 bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-gold">
                        <Clock className="h-3.5 w-3.5" />
                        Descanso final: {block.restSecondsAtEnd}s
                      </span>
                    </div>

                    {/* Linked Exercises in the Same Execution Stage */}
                    <div className="relative ml-2 border-l-2 border-gold/60 pl-3 space-y-3">
                      {block.items.map((annotated) => {
                        const { exercise, displayCode, isLastInBlock } =
                          annotated;

                        return (
                          <div key={exercise.id} className="space-y-2">
                            <SwipeActionRow
                              completed={Boolean(exercise.completedInGym)}
                              onToggleComplete={() =>
                                void handleSwipeToggleComplete(
                                  exercise.id,
                                  block
                                )
                              }
                              actionLabel={
                                isLastInBlock
                                  ? `Concluir ${displayCode} e iniciar descanso (${block.restSecondsAtEnd}s)`
                                  : `Concluir ${displayCode} (transição s/ descanso)`
                              }
                            >
                              <div className="space-y-2.5 pr-1">
                                <div className="flex items-center gap-2">
                                  <span className="rounded-lg border border-gold/50 bg-gold/20 px-2.5 py-0.5 text-xs font-bold text-gold">
                                    {displayCode}
                                  </span>
                                  <h3
                                    className={cn(
                                      "truncate text-base font-bold",
                                      exercise.completedInGym
                                        ? "line-through text-zinc-500"
                                        : "text-zinc-100"
                                    )}
                                  >
                                    {exercise.name}
                                  </h3>
                                </div>

                                <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                                  <span className="rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 font-bold text-gold">
                                    {exercise.loadKg} kg
                                  </span>
                                  <span className="font-semibold">
                                    {exercise.sets} séries x {exercise.reps}
                                  </span>
                                  {isLastInBlock ? (
                                    <span className="flex items-center gap-1 font-semibold text-gold">
                                      <Clock className="h-3.5 w-3.5" />
                                      Descanso do bloco:{" "}
                                      {block.restSecondsAtEnd}s
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1 font-semibold text-zinc-400">
                                      <Zap className="h-3.5 w-3.5 text-gold" />
                                      0s descanso (conjugado)
                                    </span>
                                  )}
                                </div>

                                {/* Fat-Finger Load Steppers */}
                                <div className="grid grid-cols-2 gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleFatFingerLoadAdjust(
                                        exercise.id,
                                        -(operationalDefaults.loadStepKg || 2)
                                      );
                                    }}
                                    className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 active:scale-95"
                                  >
                                    <Minus className="h-4 w-4 text-gold" />
                                    <span>{operationalDefaults.loadStepKg || 2} kg</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleFatFingerLoadAdjust(
                                        exercise.id,
                                        operationalDefaults.loadStepKg || 2
                                      );
                                    }}
                                    className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-gold/10 px-3 text-xs font-bold text-gold active:scale-95"
                                  >
                                    <Plus className="h-4 w-4" />
                                    <span>{operationalDefaults.loadStepKg || 2} kg</span>
                                  </button>
                                </div>

                                {/* Tactile Floating Media Player Trigger */}
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleToggleFloatingMedia(exercise.id);
                                  }}
                                  className={cn(
                                    "flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-all active:scale-95",
                                    activeMediaExerciseId === exercise.id
                                      ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                                      : "border-gold/35 bg-zinc-950/90 text-gold"
                                  )}
                                >
                                  {!effectiveOnline ? (
                                    <>
                                      <ImageIcon className="h-4 w-4" />
                                      <span>
                                        {activeMediaExerciseId === exercise.id
                                          ? "Fechar Reprodutor Offline"
                                          : "Abrir Imagem Offline (Dexie.js)"}
                                      </span>
                                    </>
                                  ) : exercise.videoId ? (
                                    <>
                                      <Video className="h-4 w-4" />
                                      <span>
                                        {activeMediaExerciseId === exercise.id
                                          ? "Fechar Player Flutuante"
                                          : "Reprodutor YouTube (Execução)"}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <ImageIcon className="h-4 w-4" />
                                      <span>
                                        {activeMediaExerciseId === exercise.id
                                          ? "Fechar Guia Visual"
                                          : "Abrir Guia Visual Estático"}
                                      </span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </SwipeActionRow>

                            {!isLastInBlock ? (
                              <div className="flex items-center gap-1.5 pl-2 text-[11px] font-semibold text-gold/90">
                                <Zap className="h-3 w-3" />
                                <span>
                                  Transição imediata sem descanso para o próximo
                                  exercício do bloco
                                </span>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>

                    {/* Fat-Finger Full Block Completion Action */}
                    <GoldButton
                      type="button"
                      variant={
                        block.allCompletedInGym ? "secondary" : "primary"
                      }
                      size="fat-finger"
                      icon={<CheckCircle2 className="h-5 w-5" />}
                      onClick={() => void handleToggleCompleteEntireBlock(block)}
                      className="w-full"
                    >
                      {block.allCompletedInGym
                        ? `Reabrir Etapa #${block.blockNumber} (${block.kindLabel})`
                        : `Concluir Etapa #${block.blockNumber} e Iniciar Descanso (${block.restSecondsAtEnd}s)`}
                    </GoldButton>
                  </GlassCard>
                );
              }

              // SINGLE EXERCISE STAGE
              const singleItem = block.items[0];
              const exercise = singleItem.exercise;

              return (
                <SwipeActionRow
                  key={exercise.id}
                  completed={Boolean(exercise.completedInGym)}
                  onToggleComplete={() =>
                    void handleSwipeToggleComplete(exercise.id, block)
                  }
                  actionLabel="Deslize para confirmar série"
                >
                  <div className="space-y-2.5 pr-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-gold/15 px-2.5 py-0.5 text-xs font-bold text-gold">
                        {singleItem.displayCode}
                      </span>
                      <h3
                        className={cn(
                          "truncate text-base font-bold",
                          exercise.completedInGym
                            ? "line-through text-zinc-500"
                            : "text-zinc-100"
                        )}
                      >
                        {exercise.name}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                      <span className="rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 font-bold text-gold">
                        {exercise.loadKg} kg
                      </span>
                      <span className="font-semibold">
                        {exercise.sets} séries x {exercise.reps}
                      </span>
                      <span className="flex items-center gap-1 text-zinc-400">
                        <Clock className="h-3.5 w-3.5 text-gold" />
                        {exercise.restSeconds}s
                      </span>
                    </div>

                    {/* Fat-Finger Load Steppers (min-h-[48px] for gym floor ergonomics) */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleFatFingerLoadAdjust(
                            exercise.id,
                            -(operationalDefaults.loadStepKg || 2)
                          );
                        }}
                        className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 active:scale-95"
                      >
                        <Minus className="h-4 w-4 text-gold" />
                        <span>{operationalDefaults.loadStepKg || 2} kg</span>
                      </button>

                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleFatFingerLoadAdjust(
                            exercise.id,
                            operationalDefaults.loadStepKg || 2
                          );
                        }}
                        className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-gold/10 px-3 text-xs font-bold text-gold active:scale-95"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{operationalDefaults.loadStepKg || 2} kg</span>
                      </button>
                    </div>

                    {/* Tactile Floating Media Player Trigger */}
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleToggleFloatingMedia(exercise.id);
                      }}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-all active:scale-95",
                        activeMediaExerciseId === exercise.id
                          ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                          : "border-gold/35 bg-zinc-950/90 text-gold"
                      )}
                    >
                      {!effectiveOnline ? (
                        <>
                          <ImageIcon className="h-4 w-4" />
                          <span>
                            {activeMediaExerciseId === exercise.id
                              ? "Fechar Reprodutor Offline"
                              : "Abrir Imagem Offline (Dexie.js)"}
                          </span>
                        </>
                      ) : exercise.videoId ? (
                        <>
                          <Video className="h-4 w-4" />
                          <span>
                            {activeMediaExerciseId === exercise.id
                              ? "Fechar Player Flutuante"
                              : "Reprodutor YouTube (Execução)"}
                          </span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="h-4 w-4" />
                          <span>
                            {activeMediaExerciseId === exercise.id
                              ? "Fechar Guia Visual"
                              : "Abrir Guia Visual Estático"}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </SwipeActionRow>
              );
            })}
          </div>
        )}

        {/* 4. Floating Media Player (Priority: Offline -> Dexie image_url | Online + video_id -> YouTube Player) */}
        <AnimatePresence>
          {activeMediaExercise ? (
            <motion.div
              key={activeMediaExercise.id}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-lg"
            >
              <GlassCard
                variant="gold-accent"
                padding="sm"
                className="border-gold bg-zinc-950/95 shadow-2xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-gold/25 pb-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!effectiveOnline ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-950/70 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                          <Database className="h-3 w-3 text-gold" />
                          Offline • Imagem Local Dexie.js
                        </span>
                      ) : activeMediaExercise.videoId &&
                        !forceStaticImageInPlayer ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-gold px-2 py-0.5 text-[10px] font-extrabold uppercase text-zinc-950">
                          <Video className="h-3 w-3" />
                          Online • Player YouTube
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase text-gold">
                          <ImageIcon className="h-3 w-3" />
                          Plano B • Imagem Estática
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-sm font-bold text-zinc-100">
                      {activeMediaExercise.name}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {effectiveOnline &&
                    activeMediaExercise.videoId &&
                    activeMediaExercise.imageUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setForceStaticImageInPlayer((prev) => !prev)
                        }
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 active:scale-95"
                      >
                        {forceStaticImageInPlayer ? "Ver Vídeo" : "Ver Imagem"}
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setActiveMediaExerciseId(null)}
                      aria-label="Fechar reprodutor flutuante"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 active:scale-95"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Strict Priority Rendering:
                    1. If Offline (!effectiveOnline): Instantly loads local image_url from Dexie.js
                    2. If Online (effectiveOnline) & has videoId: Renders YouTube Player */}
                {!effectiveOnline ||
                !activeMediaExercise.videoId ||
                forceStaticImageInPlayer ? (
                  <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
                    <img
                      src={
                        activeOfflineBlobDataUrl ||
                        activeMediaExercise.imageUrl ||
                        buildOfflineBiomechanicsSvgDataUrl(
                          activeMediaExercise.name,
                          activeMediaExercise.muscleGroup,
                          activeMediaExercise.cadence
                        )
                      }
                      alt={`Execução Offline — ${activeMediaExercise.name}`}
                      className="max-h-56 w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${activeMediaExercise.videoId}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
                      title={`Execução ${activeMediaExercise.name}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="h-full w-full border-0"
                    />
                  </div>
                )}
              </GlassCard>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
