"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Award,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Dumbbell,
  Flame,
  Layers,
  Link2,
  Mail,
  Minus,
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
  updateAthleteStatusInSupabase,
} from "@/lib/supabase/athletes";
import { cleanupLegacyUserMetadataIfNeeded } from "@/lib/supabase/client";
import { setLastSelectedAthleteOffline } from "@/lib/dexie";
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
  const [athletes, setAthletes] = useState<AthleteRecord[]>(initialAthletes);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    initialAthletes.find((a) => a.status === "ativo")?.id ??
      student?.id ??
      ""
  );
  const [activeWorkout, setActiveWorkout] = useState<WorkoutRecord | null>(
    null
  );
  const [exercises, setExercises] =
    useState<ExercisePrescription[]>(initialExercises);
  const [workoutsCount, setWorkoutsCount] =
    useState<number>(initialWorkoutsCount);
  const [isLoadingWorkout, setIsLoadingWorkout] = useState<boolean>(false);
  const [previewMobileMode, setPreviewMobileMode] = useState<boolean>(false);
  const [isAddAthleteModalOpen, setIsAddAthleteModalOpen] =
    useState<boolean>(false);
  const [isAthleteFlyoutOpen, setIsAthleteFlyoutOpen] =
    useState<boolean>(false);
  const [togglingAthleteId, setTogglingAthleteId] = useState<string | null>(
    null
  );

  // Hydrate latest athletes from Supabase browser client on mount
  useEffect(() => {
    const cleanupTimer = window.setTimeout(() => {
      void cleanupLegacyUserMetadataIfNeeded();
    }, 1500);
    return () => window.clearTimeout(cleanupTimer);
  }, []);

  useEffect(() => {
    let active = true;

    fetchAthletesFromSupabase().then((remoteAthletes) => {
      if (!active || remoteAthletes.length === 0) return;
      setAthletes(remoteAthletes);
      const firstActive = remoteAthletes.find(
        (item) => item.status === "ativo"
      );
      if (firstActive) {
        setSelectedAthleteId((prev) => prev || firstActive.id);
      }
      const activeTotal = remoteAthletes.filter(
        (item) => item.status === "ativo"
      ).length;
      notifyAthletesUpdated(activeTotal);
    });

    function handleExternalAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{ athleteId: string }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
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

  function handleSelectAthleteFromFlyout(athleteId: string) {
    setSelectedAthleteId(athleteId);
    notifyAthleteSelected(athleteId);
    setIsAthleteFlyoutOpen(false);
  }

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
    notifyAthleteSelected(newAthlete.id);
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
    <div className="space-y-8">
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

      {/* Top Action & Athlete Flyout Context Bar */}
      <GlassCard
        padding="sm"
        className="relative z-30 flex flex-wrap items-center justify-between gap-4"
      >
        {/* Interactive Flyout / Hover Menu Selector for Athletes */}
        <div
          className="relative"
          onMouseEnter={() => setIsAthleteFlyoutOpen(true)}
          onMouseLeave={() => setIsAthleteFlyoutOpen(false)}
        >
          <button
            type="button"
            onClick={() => setIsAthleteFlyoutOpen((prev) => !prev)}
            aria-expanded={isAthleteFlyoutOpen}
            className="group flex items-center gap-3 rounded-2xl border border-transparent px-2 py-1.5 text-left transition-all hover:border-gold/40 hover:bg-zinc-900/70"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-gold transition-transform group-hover:scale-105">
              <Layers className="h-5 w-5" />
            </div>

            <div>
              {selectedAthleteRecord ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-100 group-hover:text-gold">
                      Atleta Selecionado: {selectedAthleteRecord.name}
                    </span>
                    <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                      {selectedAthleteRecord.status}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 group-hover:border-gold/40 group-hover:text-gold">
                      <Users className="h-3 w-3 text-gold" />
                      <span>Trocar Atleta ({activeAthletesCount})</span>
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 transition-transform duration-150",
                          isAthleteFlyoutOpen && "rotate-180 text-gold"
                        )}
                      />
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    E-mail:{" "}
                    <strong className="text-zinc-200">
                      {selectedAthleteRecord.email}
                    </strong>{" "}
                    • {exercises.length} exercício(s) prescrito(s) na ficha
                    ativa
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-100">
                      Nenhum atleta sob a sua gestão
                    </span>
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
          </button>

          {/* FLOATING FLYOUT MENU (Opens on Hover or Click) */}
          <AnimatePresence>
            {isAthleteFlyoutOpen ? (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="absolute left-0 top-full z-50 pt-2"
              >
                <div className="w-[340px] sm:w-[400px] rounded-2xl border border-gold/45 bg-zinc-950/95 p-4 shadow-2xl backdrop-blur-2xl space-y-3">
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                        Seletor Rápido • Flyout
                      </span>
                      <h3 className="text-xs font-bold text-zinc-100">
                        Atletas Ativos ({activeAthletesCount})
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsAthleteFlyoutOpen(false);
                        setIsAddAthleteModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-gold/40 bg-gold/15 px-2.5 py-1 text-[11px] font-bold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                    >
                      <UserPlus className="h-3 w-3" />
                      <span>Novo Atleta</span>
                    </button>
                  </div>

                  {athletes.length === 0 ? (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-xs text-zinc-400">
                        Nenhum atleta registado na carteira.
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {athletes.map((athlete) => {
                        const isSelected =
                          selectedAthleteRecord?.id === athlete.id;
                        const isActive = athlete.status === "ativo";

                        return (
                          <div
                            key={athlete.id}
                            onClick={() =>
                              handleSelectAthleteFromFlyout(athlete.id)
                            }
                            className={cn(
                              "group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-2.5 transition-all",
                              isSelected
                                ? "border-gold bg-gold/15 shadow-gold-sm"
                                : "border-zinc-800/80 bg-zinc-900/70 hover:border-gold/40 hover:bg-zinc-900"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div
                                className={cn(
                                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold",
                                  isActive
                                    ? "border-gold/50 bg-gold/10 text-gold"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-500"
                                )}
                              >
                                {athlete.name.slice(0, 2).toUpperCase()}
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p
                                    className={cn(
                                      "truncate text-xs font-bold",
                                      isActive
                                        ? "text-zinc-100"
                                        : "line-through text-zinc-500"
                                    )}
                                  >
                                    {athlete.name}
                                  </p>
                                  {isSelected ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-gold" />
                                  ) : null}
                                </div>
                                <p className="flex items-center gap-1 truncate text-[11px] text-zinc-400">
                                  <Mail className="h-2.5 w-2.5 shrink-0 text-zinc-500" />
                                  <span className="truncate">
                                    {athlete.email}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={togglingAthleteId === athlete.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleToggleAthleteStatus(athlete);
                              }}
                              title={
                                isActive ? "Inativar atleta" : "Reativar atleta"
                              }
                              className={cn(
                                "inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors",
                                isActive
                                  ? "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-red-900/60 hover:text-red-300"
                                  : "border-gold/40 bg-gold/10 text-gold hover:bg-gold/20"
                              )}
                            >
                              <Power className="h-3 w-3" />
                              <span>{isActive ? "Inativar" : "Reativar"}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <GoldButton
            variant={previewMobileMode ? "primary" : "secondary"}
            onClick={() => setPreviewMobileMode((prev) => !prev)}
            icon={<Smartphone className="h-4 w-4" />}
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

      {/* FULL-WIDTH WORKOUT ENGINEERING ("Sala de Comando" 100% Width) */}
      <div
        className={cn(
          "w-full",
          previewMobileMode ? "hidden" : "hidden lg:block"
        )}
      >
        {!selectedAthleteRecord ? (
          <EmptyState
            icon={SlidersHorizontal}
            variant="default"
            badgeText="Engenharia de Treino • 100% Full-Width"
            title="Selecione ou Cadastre um Atleta"
            description="Utilize o Menu Flutuante (Flyout) no topo ou na barra lateral para selecionar um atleta ativo, ou cadastre o seu primeiro aluno para abrir a Engenharia de Treino em tela cheia."
            actionLabel="Cadastrar Primeiro Atleta"
            actionIcon={<Sparkles className="h-4 w-4" />}
            onAction={() => setIsAddAthleteModalOpen(true)}
            className="min-h-[420px] w-full"
          />
        ) : (
          <div className="w-full">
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

      {/* MOBILE GYM FLOOR ("Chão de Fábrica") */}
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
            badgeText="Modo Chão de Fábrica • Mobile"
            title="Nenhum atleta sob a sua gestão"
            description="Ainda não existem alunos registados para operação no ginásio. Toque abaixo para cadastrar o seu primeiro atleta."
            actionLabel="Cadastrar Primeiro Atleta"
            actionIcon={<UserPlus className="h-5 w-5" />}
            onAction={() => setIsAddAthleteModalOpen(true)}
          />
        ) : (
          <GlassCard variant="gold-accent" padding="md" className="space-y-4">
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
                              handleAdjustLoadInGym(exercise.id, -2.5)
                            }
                            className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 active:scale-95"
                          >
                            <Minus className="h-3.5 w-3.5 text-gold" />
                            2.5kg
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleAdjustLoadInGym(exercise.id, 2.5)
                            }
                            className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 active:scale-95"
                          >
                            <Plus className="h-3.5 w-3.5 text-gold" />
                            2.5kg
                          </button>
                        </div>
                      </div>
                    </SwipeActionRow>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center">
                <p className="text-xs text-zinc-400">
                  Nenhum exercício prescrito ainda para{" "}
                  <strong className="text-zinc-200">
                    {selectedAthleteRecord.name}
                  </strong>
                  . Adicione exercícios no Construtor Desktop.
                </p>
              </div>
            )}
          </GlassCard>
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
