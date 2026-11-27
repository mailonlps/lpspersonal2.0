"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Award,
  CalendarCheck2,
  Clock,
  Dumbbell,
  Flame,
  Layers,
  Link2,
  Minus,
  Pencil,
  Play,
  Plus,
  Power,
  Smartphone,
  SlidersHorizontal,
  Sparkles,
  Timer,
  TrendingUp,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { AddAthleteModal } from "@/components/features/athletes/add-athlete-modal";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { MobileWorkoutEditor } from "@/components/features/workouts/mobile-workout-editor";
import { WorkoutPrescriptionBuilder } from "@/components/features/workouts/workout-prescription-builder";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { SwipeActionRow } from "@/components/ui/swipe-action-row";
import { buildBiomechanicalBlocks } from "@/lib/biomechanics";
import {
  ATHLETE_SELECTED_EVENT,
  fetchAthletesFromSupabase,
  notifyAthleteSelected,
  notifyAthletesUpdated,
  readSavedSelectedAthleteId,
  resolvePreferredAthleteId,
  saveSelectedAthleteId,
  updateAthleteStatusInSupabase,
} from "@/lib/supabase/athletes";
import { cleanupLegacyUserMetadataIfNeeded } from "@/lib/supabase/client";
import {
  getOfflineAthletes,
  setLastSelectedAthleteOffline,
} from "@/lib/dexie";
import {
  getLocalIsoDate,
  upsertExerciseLogOfflineFirst,
} from "@/lib/supabase/exercise-logs";
import {
  OPERATIONAL_DEFAULTS_UPDATED_EVENT,
  readOperationalDefaultsSync,
} from "@/lib/supabase/trainer-profile";
import {
  fetchOrCreateAthleteWorkout,
  updateExerciseVariablesInSupabase,
} from "@/lib/supabase/workouts";
import type {
  AthleteRecord,
  AthleteStatus,
  ExercisePrescription,
  StudentTelemetry,
  WorkoutRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface SplitWorkspaceProps {
  initialAthletes: AthleteRecord[];
  initialExercises: ExercisePrescription[];
  student: StudentTelemetry | null;
  athletesCount: number;
  todaySessionsCount: number;
  activeWorkoutsCount: number;
  complianceRate: number | null;
  trainerName: string;
}

export function SplitWorkspace({
  initialAthletes,
  initialExercises,
  student,
  athletesCount: initialAthletesCount,
  todaySessionsCount,
  activeWorkoutsCount: initialWorkoutsCount,
  complianceRate,
  trainerName,
}: SplitWorkspaceProps) {
  const athleteSelection = useAthleteSelection();
  const [loadStepKg, setLoadStepKg] = useState<number>(
    () => readOperationalDefaultsSync().loadStepKg || 2
  );

  useEffect(() => {
    setLoadStepKg(readOperationalDefaultsSync().loadStepKg || 2);
    function handleOpsUpdated() {
      setLoadStepKg(readOperationalDefaultsSync().loadStepKg || 2);
    }
    window.addEventListener(
      OPERATIONAL_DEFAULTS_UPDATED_EVENT,
      handleOpsUpdated
    );
    return () => {
      window.removeEventListener(
        OPERATIONAL_DEFAULTS_UPDATED_EVENT,
        handleOpsUpdated
      );
    };
  }, []);
  const [athletes, setAthletes] = useState<AthleteRecord[]>(
    initialAthletes.length > 0
      ? initialAthletes
      : athleteSelection?.athletes ?? []
  );
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(() => {
    const savedId = readSavedSelectedAthleteId();
    if (savedId) {
      return savedId;
    }
    return (
      athleteSelection?.selectedAthleteId ||
      initialAthletes.find((a) => a.status === "ativo")?.id ||
      student?.id ||
      ""
    );
  });
  const [activeWorkout, setActiveWorkout] = useState<WorkoutRecord | null>(
    null
  );
  const [exercises, setExercises] =
    useState<ExercisePrescription[]>(initialExercises);
  const [workoutsCount, setWorkoutsCount] =
    useState<number>(initialWorkoutsCount);
  const [isLoadingWorkout, setIsLoadingWorkout] = useState<boolean>(false);
  const [previewMobileMode, setPreviewMobileMode] = useState<boolean>(false);
  const [mobileWorkoutMode, setMobileWorkoutMode] = useState<
    "execution" | "edit"
  >("execution");
  const [isAddAthleteModalOpen, setIsAddAthleteModalOpen] =
    useState<boolean>(false);
  const [togglingAthleteId, setTogglingAthleteId] = useState<string | null>(
    null
  );

  // Hydrate saved athlete from localStorage (lps_last_athlete) on client mount
  useEffect(() => {
    const savedId = readSavedSelectedAthleteId();
    if (savedId) {
      setSelectedAthleteId(savedId);
    }
  }, []);

  // Sync with global AthleteSelectionContext when Flyout Menu updates selected athlete
  useEffect(() => {
    if (athleteSelection?.athletes && athleteSelection.athletes.length > 0) {
      setAthletes(athleteSelection.athletes);
    }
    if (athleteSelection?.selectedAthleteId) {
      setSelectedAthleteId(athleteSelection.selectedAthleteId);
    }
  }, [athleteSelection?.athletes, athleteSelection?.selectedAthleteId]);

  // Limpeza em background apenas quando online
  useEffect(() => {
    const cleanupTimer = window.setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void cleanupLegacyUserMetadataIfNeeded();
      }
    }, 1500);
    return () => window.clearTimeout(cleanupTimer);
  }, []);

  useEffect(() => {
    let active = true;

    async function hydrateWorkspaceAthletes() {
      const localActive = await getOfflineAthletes("ativo").catch(() => []);
      if (active && localActive.length > 0) {
        setAthletes(localActive);
        setSelectedAthleteId((prev) => {
          const preferred = resolvePreferredAthleteId(localActive, prev);
          if (preferred) {
            saveSelectedAthleteId(preferred);
          }
          return preferred;
        });
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      const remoteAthletes = await fetchAthletesFromSupabase();
      if (!active || remoteAthletes.length === 0) return;
      setAthletes(remoteAthletes);
      athleteSelection?.setAthletes(remoteAthletes);
      setSelectedAthleteId((prev) => {
        const preferred = resolvePreferredAthleteId(remoteAthletes, prev);
        if (preferred) {
          saveSelectedAthleteId(preferred);
        }
        return preferred;
      });
    }

    void hydrateWorkspaceAthletes();

    function handleExternalAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{
        athleteId: string;
        athlete?: AthleteRecord;
      }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
      }
      if (customEvent.detail?.athlete) {
        const incoming = customEvent.detail.athlete;
        setAthletes((prev) =>
          prev.some((a) => a.id === incoming.id) ? prev : [incoming, ...prev]
        );
      }
    }

    window.addEventListener(
      ATHLETE_SELECTED_EVENT,
      handleExternalAthleteSelected
    );

    return () => {
      active = false;
      window.removeEventListener(
        ATHLETE_SELECTED_EVENT,
        handleExternalAthleteSelected
      );
    };
  }, []);

  const activeAthletes = athletes.filter((item) => item.status === "ativo");
  const activeAthletesCount =
    athletes.length > 0 ? activeAthletes.length : initialAthletesCount;

  const selectedAthleteRecord =
    athletes.find((item) => item.id === selectedAthleteId) ??
    activeAthletes[0] ??
    null;

  // Load or initialize the selected athlete's workout and exercises from Supabase
  useEffect(() => {
    const targetAthleteId = selectedAthleteRecord?.id;
    if (!targetAthleteId) {
      setActiveWorkout(null);
      setExercises([]);
      return;
    }

    let isCurrent = true;
    setIsLoadingWorkout(true);
    void setLastSelectedAthleteOffline(targetAthleteId);
    notifyAthleteSelected(targetAthleteId);

    fetchOrCreateAthleteWorkout(targetAthleteId).then((result) => {
      if (!isCurrent) return;
      setActiveWorkout(result.workout);
      setExercises(result.exercises);
      if (result.totalWorkoutsCount > 0) {
        setWorkoutsCount(result.totalWorkoutsCount);
      }
      setIsLoadingWorkout(false);
    });

    return () => {
      isCurrent = false;
    };
  }, [selectedAthleteRecord?.id]);

  const { blocks: mobileBlocks } = useMemo(
    () => buildBiomechanicalBlocks(exercises),
    [exercises]
  );

  const hasExercises = exercises.length > 0;
  const completedCount = exercises.filter((item) => item.completedInGym).length;
  const progressPercentage = hasExercises
    ? Math.round((completedCount / exercises.length) * 100)
    : 0;

  function handleAthleteCreated(newAthlete: AthleteRecord) {
    setAthletes((prev) => {
      const next = [
        newAthlete,
        ...prev.filter((item) => item.id !== newAthlete.id),
      ];
      const nextActiveCount = next.filter(
        (item) => item.status === "ativo"
      ).length;
      notifyAthletesUpdated(nextActiveCount);
      return next;
    });
    setSelectedAthleteId(newAthlete.id);
    athleteSelection?.selectAthlete(newAthlete.id, newAthlete);
    notifyAthleteSelected(newAthlete.id, newAthlete);
  }

  async function handleToggleAthleteStatus(athlete: AthleteRecord) {
    if (togglingAthleteId) return;
    const nextStatus: AthleteStatus =
      athlete.status === "ativo" ? "inativo" : "ativo";
    setTogglingAthleteId(athlete.id);

    setAthletes((prev) => {
      const updated = prev.map((item) =>
        item.id === athlete.id ? { ...item, status: nextStatus } : item
      );
      const nextActiveCount = updated.filter(
        (item) => item.status === "ativo"
      ).length;
      notifyAthletesUpdated(nextActiveCount);
      return updated;
    });

    await updateAthleteStatusInSupabase(athlete.id, nextStatus);
    setTogglingAthleteId(null);
  }

  function handleToggleCompleteInGym(exerciseId: string) {
    const target = exercises.find((item) => item.id === exerciseId);
    if (!target) return;

    const updatedExercise: ExercisePrescription = {
      ...target,
      completedInGym: !target.completedInGym,
    };

    const nextList = exercises.map((item) =>
      item.id === exerciseId ? updatedExercise : item
    );
    setExercises(nextList);

    if (activeWorkout) {
      void updateExerciseVariablesInSupabase({
        workout: activeWorkout,
        exercise: updatedExercise,
        allExercises: nextList,
      });

      if (updatedExercise.completedInGym && activeWorkout.athlete_id) {
        void upsertExerciseLogOfflineFirst({
          athlete_id: activeWorkout.athlete_id,
          workout_id: activeWorkout.id,
          exercise_id: updatedExercise.id,
          exercise_name: updatedExercise.name,
          load_kg: updatedExercise.loadKg,
          sets: updatedExercise.sets,
          reps: updatedExercise.reps,
          performed_date: getLocalIsoDate(),
        });
      }
    }
  }

  function handleAdjustLoadInGym(exerciseId: string, deltaKg: number) {
    const target = exercises.find((item) => item.id === exerciseId);
    if (!target) return;

    const updatedExercise: ExercisePrescription = {
      ...target,
      loadKg: Math.max(0, target.loadKg + deltaKg),
    };

    const nextList = exercises.map((item) =>
      item.id === exerciseId ? updatedExercise : item
    );
    setExercises(nextList);

    if (activeWorkout) {
      void updateExerciseVariablesInSupabase({
        workout: activeWorkout,
        exercise: updatedExercise,
        allExercises: nextList,
      });

      if (activeWorkout.athlete_id) {
        void upsertExerciseLogOfflineFirst({
          athlete_id: activeWorkout.athlete_id,
          workout_id: activeWorkout.id,
          exercise_id: updatedExercise.id,
          exercise_name: updatedExercise.name,
          load_kg: updatedExercise.loadKg,
          sets: updatedExercise.sets,
          reps: updatedExercise.reps,
          performed_date: getLocalIsoDate(),
        });
      }
    }
  }

  const effectiveWorkoutsCount =
    workoutsCount > 0 ? workoutsCount : hasExercises ? 1 : 0;

  const executiveMetrics = [
    {
      id: "active-athletes",
      label: "Consultoria Ativa",
      value:
        activeAthletesCount === 1
          ? "1 Atleta"
          : `${activeAthletesCount} Atletas`,
      delta:
        activeAthletesCount === 0
          ? "Nenhum atleta sob a sua gestão"
          : `${activeAthletesCount} ativo(s) • Supabase RLS`,
      icon: Award,
    },
    {
      id: "gym-sessions",
      label: "Sessões Hoje (Chão de Fábrica)",
      value: `${todaySessionsCount} Presenciais`,
      delta:
        hasExercises
          ? `${completedCount}/${exercises.length} séries concluídas`
          : "Nenhuma sessão agendada hoje",
      icon: Dumbbell,
    },
    {
      id: "workouts",
      label: "Planos & Periodizações",
      value:
        effectiveWorkoutsCount === 1
          ? "1 Prescrição"
          : `${effectiveWorkoutsCount} Prescrições`,
      delta:
        hasExercises
          ? `${exercises.length} exercício(s) no microciclo focado`
          : "Aguardando exercícios no microciclo",
      icon: TrendingUp,
    },
    {
      id: "compliance",
      label: "Aderência de Ciclos",
      value:
        hasExercises
          ? `${progressPercentage}%`
          : complianceRate !== null
            ? `${complianceRate}%`
            : activeAthletesCount > 0
              ? "100%"
              : "—",
      delta:
        hasExercises
          ? "Progresso real da ficha ativa"
          : activeAthletesCount > 0
            ? "Atleta pronto para prescrição"
            : "Sem histórico de séries ainda",
      icon: CalendarCheck2,
    },
  ];

  return (
    <div className="w-full min-w-0 space-y-8 overflow-x-hidden">
      {/* Real-Time Executive KPI Row */}
      <section
        aria-label="Indicadores Executivos Reais"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {executiveMetrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <GlassCard
              key={metric.id}
              padding="md"
              className="flex items-start justify-between"
            >
              <div>
                <p className="text-xs font-medium text-zinc-400">
                  {metric.label}
                </p>
                <motion.p
                  key={metric.value}
                  initial={{ opacity: 0.4, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-2 text-2xl font-bold tracking-tight text-zinc-100"
                >
                  {metric.value}
                </motion.p>
                <p className="mt-1 text-xs font-medium text-gold">
                  {metric.delta}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold">
                <Icon className="h-5 w-5" />
              </div>
            </GlassCard>
          );
        })}
      </section>

      {/* Top Action & Active Athlete Context Bar */}
      <GlassCard
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-gold">
            <Layers className="h-5 w-5" />
          </div>

          <div className="min-w-0">
            {selectedAthleteRecord ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-sm font-semibold text-zinc-100">
                    Atleta Selecionado: {selectedAthleteRecord.name}
                  </h2>
                  <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                    {selectedAthleteRecord.status}
                  </span>
                  <button
                    type="button"
                    disabled={togglingAthleteId === selectedAthleteRecord.id}
                    onClick={() =>
                      void handleToggleAthleteStatus(selectedAthleteRecord)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-semibold text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
                  >
                    <Power className="h-3 w-3 text-gold" />
                    <span>
                      {selectedAthleteRecord.status === "ativo"
                        ? "Inativar"
                        : "Reativar"}
                    </span>
                  </button>
                </div>
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  ID:{" "}
                  <strong className="text-zinc-200">
                    {selectedAthleteRecord.id.slice(0, 8)}
                  </strong>{" "}
                  • E-mail:{" "}
                  <strong className="text-zinc-200">
                    {selectedAthleteRecord.email}
                  </strong>{" "}
                  • {exercises.length} exercício(s) prescrito(s) na ficha ativa
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Nenhum atleta sob a sua gestão
                  </h2>
                  <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                    Base Limpa
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Treinador:{" "}
                  <strong className="text-zinc-200">{trainerName}</strong> •
                  Cadastre o seu primeiro atleta para iniciar a operação.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Seletor rápido de Atleta no Mobile (Paridade com o Flyout Menu do Desktop) */}
          {activeAthletes.length > 1 ? (
            <div className="relative flex items-center lg:hidden">
              <Users className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-gold" />
              <select
                aria-label="Trocar atleta ativo"
                value={selectedAthleteRecord?.id ?? ""}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const nextAthlete = activeAthletes.find(
                    (a) => a.id === nextId
                  );
                  if (nextId) {
                    setSelectedAthleteId(nextId);
                    saveSelectedAthleteId(nextId);
                    athleteSelection?.selectAthlete(nextId, nextAthlete);
                    notifyAthleteSelected(nextId, nextAthlete);
                  }
                }}
                className="h-10 rounded-xl border border-gold/40 bg-zinc-950 pl-8 pr-3 text-xs font-semibold text-zinc-100 focus:border-gold focus:outline-none"
              >
                {activeAthletes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <GoldButton
            variant={previewMobileMode ? "primary" : "secondary"}
            onClick={() => setPreviewMobileMode((prev) => !prev)}
            icon={<Smartphone className="h-4 w-4" />}
            className="hidden lg:inline-flex"
          >
            {previewMobileMode
              ? "Voltar à Sala de Comando"
              : "Simular Chão de Fábrica"}
          </GoldButton>

          <GoldButton
            variant="primary"
            icon={<UserPlus className="h-4 w-4" />}
            onClick={() => setIsAddAthleteModalOpen(true)}
          >
            {athletes.length === 0
              ? "Cadastrar Primeiro Atleta"
              : "Novo Atleta"}
          </GoldButton>
        </div>
      </GlassCard>

      {/* FULL-WIDTH WORKOUT ENGINEERING ("Sala de Comando" 100% Elastic Width, Zero Horizontal Overflow — Desktop Preserved 100%) */}
      <div
        className={cn(
          "flex-1 w-full min-w-0 overflow-x-hidden transition-all duration-300 ease-in-out",
          previewMobileMode ? "hidden" : "hidden lg:block"
        )}
      >
        {!selectedAthleteRecord ? (
          <EmptyState
            icon={SlidersHorizontal}
            variant="default"
            badgeText="Engenharia de Treino • 100% Full-Width"
            title="Selecione ou Cadastre um Atleta"
            description="Passe o rato sobre o botão 'Sala de Comando' na barra lateral para selecionar um atleta ativo via Flyout Menu, ou cadastre o seu primeiro aluno."
            actionLabel="Cadastrar Primeiro Atleta"
            actionIcon={<Sparkles className="h-4 w-4" />}
            onAction={() => setIsAddAthleteModalOpen(true)}
            className="min-h-[420px] w-full"
          />
        ) : (
          <div className="w-full min-w-0 overflow-x-hidden">
            <WorkoutPrescriptionBuilder
              athlete={selectedAthleteRecord}
              workout={activeWorkout}
              exercises={exercises}
              isLoadingWorkout={isLoadingWorkout}
              onExercisesChange={setExercises}
            />
          </div>
        )}
      </div>

      {/* MOBILE COMMAND CENTER: Context Switch ("Execução" vs "Edição") + 100% Feature Parity */}
      <div
        id="chao-de-fabrica"
        className={cn(
          "mx-auto max-w-xl space-y-4",
          previewMobileMode ? "block" : "block lg:hidden"
        )}
      >
        {!selectedAthleteRecord ? (
          <EmptyState
            icon={Dumbbell}
            size="fat-finger"
            badgeText="Sala de Comando • Mobile"
            title="Nenhum atleta sob a sua gestão"
            description="Ainda não existem alunos registados para operação no ginásio. Toque abaixo para cadastrar o seu primeiro atleta."
            actionLabel="Cadastrar Primeiro Atleta"
            actionIcon={<UserPlus className="h-5 w-5" />}
            onAction={() => setIsAddAthleteModalOpen(true)}
          />
        ) : (
          <>
            {/* 1. O Switch de Contexto (Apenas Mobile / Preview Mobile): "Execução" vs "Edição" */}
            <div
              role="tablist"
              aria-label="Modo da Sala de Comando Mobile"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/90 p-1.5 shadow-lg backdrop-blur-xl"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileWorkoutMode === "execution"}
                onClick={() => setMobileWorkoutMode("execution")}
                className={cn(
                  "relative flex h-11 items-center justify-center gap-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors",
                  mobileWorkoutMode === "execution"
                    ? "text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                {mobileWorkoutMode === "execution" ? (
                  <motion.span
                    layoutId="lps-mobile-context-switch-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gold shadow-gold-sm"
                  />
                ) : null}
                <Play className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">Execução</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mobileWorkoutMode === "edit"}
                onClick={() => setMobileWorkoutMode("edit")}
                className={cn(
                  "relative flex h-11 items-center justify-center gap-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors",
                  mobileWorkoutMode === "edit"
                    ? "text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                {mobileWorkoutMode === "edit" ? (
                  <motion.span
                    layoutId="lps-mobile-context-switch-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gold shadow-gold-sm"
                  />
                ) : null}
                <Pencil className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">Edição</span>
              </button>
            </div>

            {mobileWorkoutMode === "edit" ? (
              <MobileWorkoutEditor
                athlete={selectedAthleteRecord}
                allAthletes={activeAthletes}
                workout={activeWorkout}
                exercises={exercises}
                isLoadingWorkout={isLoadingWorkout}
                onExercisesChange={setExercises}
                onWorkoutTitleChange={(nextTitle) =>
                  setActiveWorkout((prev) =>
                    prev ? { ...prev, title: nextTitle } : prev
                  )
                }
              />
            ) : (
              <GlassCard
                variant="gold-accent"
                padding="md"
                className="space-y-4"
              >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                  Modo Chão de Fábrica • {selectedAthleteRecord.name}
                </span>
                <h3 className="mt-0.5 text-lg font-bold text-zinc-100">
                  {activeWorkout?.title ?? "Execução no Ginásio"}
                </h3>
              </div>
              <LpsPulse size="sm" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                <Timer className="h-5 w-5 text-gold" />
                <div>
                  <p className="text-[11px] text-zinc-400">
                    Cronômetro Descanso
                  </p>
                  <p className="text-sm font-bold text-zinc-100">
                    01:30 PRONTO
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                <Flame className="h-5 w-5 text-gold" />
                <div>
                  <p className="text-[11px] text-zinc-400">
                    Séries Concluídas
                  </p>
                  <p className="text-sm font-bold text-gold">
                    {completedCount} de {exercises.length}
                  </p>
                </div>
              </div>
            </div>

            {hasExercises ? (
              <div className="space-y-3 pt-2">
                {mobileBlocks.map((block) => {
                  const isSuperset = block.items.length >= 2;

                  if (isSuperset) {
                    return (
                      <div
                        key={block.blockKey}
                        className="rounded-2xl border border-gold/55 bg-zinc-900/90 p-3.5 shadow-gold-sm space-y-3"
                      >
                        <div className="flex items-center justify-between border-b border-gold/20 pb-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-gold px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-950">
                            <Link2 className="h-3 w-3 stroke-[2.5]" />
                            Etapa #{block.blockNumber} • {block.kindLabel}
                          </span>
                          <span className="text-[11px] font-semibold text-gold">
                            Descanso final: {block.restSecondsAtEnd}s
                          </span>
                        </div>

                        <div className="ml-2 border-l-2 border-gold/60 pl-3 space-y-2.5">
                          {block.items.map((annotated) => {
                            const { exercise, displayCode, isLastInBlock } =
                              annotated;
                            return (
                              <SwipeActionRow
                                key={exercise.id}
                                completed={Boolean(exercise.completedInGym)}
                                onToggleComplete={() =>
                                  handleToggleCompleteInGym(exercise.id)
                                }
                              >
                                <div className="space-y-1.5 pr-2">
                                  <div className="flex items-center gap-2">
                                    <span className="rounded-md bg-gold/20 px-2 py-0.5 text-xs font-bold text-gold">
                                      {displayCode}
                                    </span>
                                    <h4
                                      className={cn(
                                        "truncate text-base font-bold",
                                        exercise.completedInGym
                                          ? "line-through text-zinc-500"
                                          : "text-zinc-100"
                                      )}
                                    >
                                      {exercise.name}
                                    </h4>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                                    <span className="font-semibold text-gold">
                                      {exercise.loadKg} kg
                                    </span>
                                    <span>
                                      {exercise.sets} séries x {exercise.reps}
                                    </span>
                                    {isLastInBlock ? (
                                      <span className="flex items-center gap-1 text-gold">
                                        <Clock className="h-3 w-3" />
                                        Descanso: {block.restSecondsAtEnd}s
                                      </span>
                                    ) : (
                                      <span className="flex items-center gap-1 text-zinc-400">
                                        <Zap className="h-3 w-3 text-gold" />
                                        0s (transição imediata)
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </SwipeActionRow>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  const singleItem = block.items[0];
                  const exercise = singleItem.exercise;

                  return (
                    <SwipeActionRow
                      key={exercise.id}
                      completed={Boolean(exercise.completedInGym)}
                      onToggleComplete={() =>
                        handleToggleCompleteInGym(exercise.id)
                      }
                    >
                      <div className="space-y-1.5 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-gold/15 px-2 py-0.5 text-xs font-bold text-gold">
                            {singleItem.displayCode}
                          </span>
                          <h4
                            className={cn(
                              "truncate text-base font-bold",
                              exercise.completedInGym
                                ? "line-through text-zinc-500"
                                : "text-zinc-100"
                            )}
                          >
                            {exercise.name}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                          <span className="font-semibold text-gold">
                            {exercise.loadKg} kg
                          </span>
                          <span>
                            {exercise.sets} séries x {exercise.reps}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3 text-zinc-500" />
                            {exercise.restSeconds}s
                          </span>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleAdjustLoadInGym(exercise.id, -loadStepKg)
                            }
                            className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 active:scale-95"
                          >
                            <Minus className="h-3.5 w-3.5 text-gold" />
                            {loadStepKg}kg
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleAdjustLoadInGym(exercise.id, loadStepKg)
                            }
                            className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 active:scale-95"
                          >
                            <Plus className="h-3.5 w-3.5 text-gold" />
                            {loadStepKg}kg
                          </button>
                        </div>
                      </div>
                    </SwipeActionRow>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center">
                <p className="text-xs text-zinc-400">
                  Nenhum exercício prescrito ainda para{" "}
                  <strong className="text-zinc-200">
                    {selectedAthleteRecord.name}
                  </strong>
                  . Toque abaixo para montar a ficha no Modo Edição.
                </p>
                <GoldButton
                  type="button"
                  variant="primary"
                  icon={<Pencil className="h-4 w-4" />}
                  onClick={() => setMobileWorkoutMode("edit")}
                  className="h-10 text-xs"
                >
                  Alternar para Modo Edição
                </GoldButton>
              </div>
            )}
              </GlassCard>
            )}
          </>
        )}
      </div>

      {/* Add Athlete Modal (Supabase Direct Insertion) */}
      <AddAthleteModal
        isOpen={isAddAthleteModalOpen}
        onClose={() => setIsAddAthleteModalOpen(false)}
        onAthleteCreated={handleAthleteCreated}
      />
    </div>
  );
}
