"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Award,
  CalendarCheck2,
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
  fetchAthletesFromSupabase,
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

    return () => {
      active = false;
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

      {/* Top Action & Context Bar */}
      <GlassCard
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-gold">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            {selectedAthleteRecord ? (
              <>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Atleta Selecionado: {selectedAthleteRecord.name}
                  </h2>
                  <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                    {selectedAthleteRecord.status}
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  E-mail:{" "}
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

      {/* DESKTOP SPLIT-SCREEN ("Sala de Comando") */}
      <div
        className={cn(
          "grid grid-cols-1 gap-6 lg:grid-cols-12",
          previewMobileMode ? "hidden" : "hidden lg:grid"
        )}
      >
        {/* Left Pane (5 cols): Athlete Roster */}
        <div className="lg:col-span-5 space-y-6">
          {athletes.length === 0 ? (
            <EmptyState
              icon={Users}
              badgeText="Sala de Comando • Base Sincronizada"
              title="Nenhum atleta sob a sua gestão"
              description="A sua conta profissional está autenticada no Supabase e protegida por Row Level Security. Cadastre o seu primeiro aluno para iniciar a gestão de atletas e prescrição de treinos."
              actionLabel="Cadastrar Primeiro Atleta"
              actionIcon={<UserPlus className="h-4 w-4" />}
              onAction={() => setIsAddAthleteModalOpen(true)}
              className="min-h-[420px]"
            />
          ) : (
            <GlassCard padding="lg" className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                    Gestão de Alunos • Supabase RLS
                  </span>
                  <h3 className="mt-1 text-lg font-bold text-zinc-100">
                    Carteira de Atletas ({activeAthletesCount} Ativos)
                  </h3>
                </div>

                <GoldButton
                  variant="secondary"
                  icon={<UserPlus className="h-4 w-4" />}
                  onClick={() => setIsAddAthleteModalOpen(true)}
                >
                  Adicionar
                </GoldButton>
              </div>

              <div className="space-y-3">
                <AnimatePresence initial={false}>
                  {athletes.map((athlete) => {
                    const isSelected =
                      selectedAthleteRecord?.id === athlete.id;
                    const isActive = athlete.status === "ativo";

                    return (
                      <motion.div
                        key={athlete.id}
                        layout
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        onClick={() => setSelectedAthleteId(athlete.id)}
                        className={cn(
                          "group flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-4 transition-all",
                          isSelected
                            ? "border-gold/60 bg-zinc-900/95 shadow-gold-sm"
                            : "border-zinc-800/80 bg-zinc-950/70 hover:border-zinc-700"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div
                            className={cn(
                              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-xs font-bold transition-colors",
                              isActive
                                ? "border-gold/50 bg-gold/10 text-gold"
                                : "border-zinc-800 bg-zinc-900 text-zinc-500"
                            )}
                          >
                            {athlete.name.slice(0, 2).toUpperCase()}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p
                                className={cn(
                                  "truncate text-sm font-bold",
                                  isActive
                                    ? "text-zinc-100"
                                    : "line-through text-zinc-500"
                                )}
                              >
                                {athlete.name}
                              </p>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                                  isActive
                                    ? "border border-gold/40 bg-gold/15 text-gold"
                                    : "border border-zinc-800 bg-zinc-900 text-zinc-500"
                                )}
                              >
                                {athlete.status}
                              </span>
                            </div>

                            <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-zinc-400">
                              <Mail className="h-3 w-3 shrink-0 text-zinc-500" />
                              <span className="truncate">{athlete.email}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={togglingAthleteId === athlete.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleToggleAthleteStatus(athlete);
                            }}
                            title={
                              isActive
                                ? "Inativar atleta (Soft Delete)"
                                : "Reativar atleta"
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                              isActive
                                ? "border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-red-900/60 hover:text-red-300"
                                : "border-gold/40 bg-gold/10 text-gold hover:bg-gold/20"
                            )}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>{isActive ? "Inativar" : "Reativar"}</span>
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            </GlassCard>
          )}
        </div>

        {/* Right Pane (7 cols): Visual Workout Prescription Builder + Variable Inspector */}
        <div className="lg:col-span-7 space-y-6">
          {!selectedAthleteRecord ? (
            <EmptyState
              icon={SlidersHorizontal}
              variant="default"
              badgeText="Construtor de Prescrição"
              title="Selecione ou Cadastre um Atleta"
              description="Assim que um atleta estiver selecionado na carteira à esquerda, este painel transformar-se-á no Construtor Visual de Treinos com Drag-and-Drop e Inspetor de Variáveis."
              actionLabel="Cadastrar Primeiro Atleta"
              actionIcon={<Sparkles className="h-4 w-4" />}
              onAction={() => setIsAddAthleteModalOpen(true)}
              className="min-h-[420px]"
            />
          ) : (
            <WorkoutPrescriptionBuilder
              athlete={selectedAthleteRecord}
              workout={activeWorkout}
              exercises={exercises}
              isLoadingWorkout={isLoadingWorkout}
              onExercisesChange={setExercises}
            />
          )}
        </div>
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
                  . Adicione exercícios no Construtor de Prescrição para os
                  executar aqui por Swipe.
                </p>
              </div>
            )}
          </GlassCard>
        )}
      </div>

      {/* Add Athlete Glassmorphism Modal */}
      <AddAthleteModal
        isOpen={isAddAthleteModalOpen}
        onClose={() => setIsAddAthleteModalOpen(false)}
        onAthleteCreated={handleAthleteCreated}
      />
    </div>
  );
}
