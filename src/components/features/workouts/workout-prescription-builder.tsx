"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, Reorder, motion, type PanInfo } from "framer-motion";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CornerDownRight,
  Dumbbell,
  GripVertical,
  Layers,
  Link2,
  Loader2,
  Minus,
  MoreVertical,
  Plus,
  Repeat,
  Save,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  Unlink,
  Zap,
} from "lucide-react";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { ExecutionMediaInspector } from "@/components/features/workouts/execution-media-inspector";
import {
  attachExerciseToBlock,
  buildBiomechanicalBlocks,
  detachExerciseFromBlock,
  flattenBlocksToExercises,
  generateIntervalBlockId,
  getNextBlockKindLabel,
  swapExercisesInsideBlock,
  toggleBlockIntervalMode,
  ungroupSupersetBlock,
  updateIntervalBlockVariables,
  type ExerciseBlock,
} from "@/lib/biomechanics";
import {
  BASE_EXERCISE_TEMPLATES,
  addExerciseToSupabaseWorkout,
  persistExercisesOrderInSupabase,
  removeExerciseFromSupabaseWorkout,
  updateExerciseVariablesInSupabase,
  type BaseExerciseTemplate,
} from "@/lib/supabase/workouts";
import type {
  AthleteRecord,
  ExercisePrescription,
  WorkoutRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface WorkoutPrescriptionBuilderProps {
  athlete: AthleteRecord;
  workout: WorkoutRecord | null;
  exercises: ExercisePrescription[];
  isLoadingWorkout: boolean;
  onExercisesChange: (nextExercises: ExercisePrescription[]) => void;
}

const REPS_PRESETS = ["4-6", "6-8", "8-10", "10-12", "12-15", "Falha"];
const REST_PRESETS = [60, 90, 120, 150];

function getViewportPoint(
  event: MouseEvent | TouchEvent | PointerEvent,
  point: { x: number; y: number }
): { x: number; y: number } {
  if ("clientX" in event && typeof event.clientX === "number") {
    return { x: event.clientX, y: event.clientY };
  }
  if ("touches" in event && event.touches && event.touches.length > 0) {
    return {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
    };
  }
  if (
    "changedTouches" in event &&
    event.changedTouches &&
    event.changedTouches.length > 0
  ) {
    return {
      x: event.changedTouches[0].clientX,
      y: event.changedTouches[0].clientY,
    };
  }
  return {
    x: point.x - (typeof window !== "undefined" ? window.scrollX : 0),
    y: point.y - (typeof window !== "undefined" ? window.scrollY : 0),
  };
}

export function WorkoutPrescriptionBuilder({
  athlete,
  workout,
  exercises,
  isLoadingWorkout,
  onExercisesChange,
}: WorkoutPrescriptionBuilderProps) {
  const athleteSelection = useAthleteSelection();
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>(
    exercises[0]?.id ?? ""
  );
  const [customExerciseName, setCustomExerciseName] = useState<string>("");
  const [customMuscleGroup, setCustomMuscleGroup] =
    useState<string>("Cadeia Principal");
  const [isSavingAsync, setIsSavingAsync] = useState<boolean>(false);
  const [isSavingPrescription, setIsSavingPrescription] =
    useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const feedbackTimeoutRef = useRef<number | null>(null);

  // Free Drag-and-Drop Attachment State (Loose Exercise -> Existing Block Container)
  const [draggingLooseExerciseId, setDraggingLooseExerciseId] = useState<
    string | null
  >(null);
  const [dropTargetBlockKey, setDropTargetBlockKey] = useState<string | null>(
    null
  );

  // Accessibility 3-Dots Menu State ("Mover para Bloco existente...")
  const [openMenuExerciseId, setOpenMenuExerciseId] = useState<string | null>(
    null
  );

  const draggingLooseExerciseIdRef = useRef<string | null>(null);
  const dropTargetBlockKeyRef = useRef<string | null>(null);
  const supersetContainerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const blockDropZoneRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const structureTimeoutRef = useRef<number | null>(null);
  const variableTimeoutRef = useRef<number | null>(null);

  const { blocks } = useMemo(
    () => buildBiomechanicalBlocks(exercises),
    [exercises]
  );

  // Close 3-dots menu on Escape or outside click
  useEffect(() => {
    if (!openMenuExerciseId) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenMenuExerciseId(null);
      }
    }

    function handleOutsideClick() {
      setOpenMenuExerciseId(null);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("click", handleOutsideClick);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("click", handleOutsideClick);
    };
  }, [openMenuExerciseId]);

  // Keep selectedExerciseId valid when athlete or exercises list changes
  useEffect(() => {
    if (exercises.length === 0) {
      setSelectedExerciseId("");
      return;
    }
    const stillExists = exercises.some(
      (item) => item.id === selectedExerciseId
    );
    if (!stillExists) {
      setSelectedExerciseId(exercises[0].id);
    }
  }, [exercises, selectedExerciseId]);

  const selectedAnnotated = useMemo(() => {
    for (const block of blocks) {
      for (const item of block.items) {
        if (item.exercise.id === selectedExerciseId) {
          return { item, block };
        }
      }
    }
    if (blocks[0]?.items[0]) {
      return { item: blocks[0].items[0], block: blocks[0] };
    }
    return null;
  }, [blocks, selectedExerciseId]);

  const selectedExercise = selectedAnnotated?.item.exercise ?? null;

  function scheduleStructureSync(nextExercises: ExercisePrescription[]) {
    if (!workout) return;

    if (structureTimeoutRef.current) {
      window.clearTimeout(structureTimeoutRef.current);
    }

    setIsSavingAsync(true);
    structureTimeoutRef.current = window.setTimeout(async () => {
      await persistExercisesOrderInSupabase({
        workout,
        orderedExercises: nextExercises,
      });
      setIsSavingAsync(false);
    }, 400);
  }

  async function handleAddTemplate(template: BaseExerciseTemplate) {
    if (!workout) return;
    setIsSavingAsync(true);

    const { exercise, updatedList } = await addExerciseToSupabaseWorkout({
      workout,
      currentExercises: exercises,
      template,
    });

    const { normalizedExercises } = buildBiomechanicalBlocks(updatedList);
    onExercisesChange(normalizedExercises);
    setSelectedExerciseId(exercise.id);
    setIsSavingAsync(false);
  }

  async function handleAddCustomExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = customExerciseName.trim();
    if (!trimmedName || !workout) return;

    const customTemplate: BaseExerciseTemplate = {
      name: trimmedName,
      muscleGroup: customMuscleGroup.trim() || "Cadeia Principal",
      sets: 4,
      reps: "8-10",
      loadKg: 40,
      restSeconds: 90,
      cadence: "3010",
      rpeTarget: 8.0,
    };

    setCustomExerciseName("");
    await handleAddTemplate(customTemplate);
  }

  async function handleCreateIntervalBlock() {
    if (!workout) return;
    setIsSavingAsync(true);

    const intervalSupersetId = generateIntervalBlockId();
    const initialExerciseName =
      customExerciseName.trim() || "Circuito Metabólico / Tabata";
    const initialMuscleGroup =
      customMuscleGroup.trim() || "Condicionamento / HIIT";

    const template: BaseExerciseTemplate = {
      name: initialExerciseName,
      muscleGroup: initialMuscleGroup,
      sets: 8,
      reps: "20s",
      loadKg: 0,
      restSeconds: 10,
      cadence: "MAX",
      rpeTarget: 9.0,
    };

    const { exercise, updatedList } = await addExerciseToSupabaseWorkout({
      workout,
      currentExercises: exercises,
      template,
    });

    const enrichedList = updatedList.map((item) =>
      item.id === exercise.id
        ? {
            ...item,
            supersetId: intervalSupersetId,
            blockType: "interval" as const,
            workTime: 20,
            restTime: 10,
            rounds: 8,
            sets: 8,
            reps: "20s",
            restSeconds: 10,
          }
        : item
    );

    const { normalizedExercises } = buildBiomechanicalBlocks(enrichedList);
    onExercisesChange(normalizedExercises);
    setSelectedExerciseId(exercise.id);
    if (customExerciseName.trim()) {
      setCustomExerciseName("");
    }
    scheduleStructureSync(normalizedExercises);
    setIsSavingAsync(false);
  }

  function handleUpdateIntervalBlock(
    supersetId: string | null,
    patch: { workTime?: number; restTime?: number; rounds?: number }
  ) {
    if (!supersetId) return;
    const updatedList = updateIntervalBlockVariables(
      exercises,
      supersetId,
      patch
    );
    onExercisesChange(updatedList);
    scheduleStructureSync(updatedList);
  }

  function handleToggleBlockInterval(blockKey: string) {
    const toggledList = toggleBlockIntervalMode(blocks, blockKey, {
      workTime: 20,
      restTime: 10,
      rounds: 8,
    });
    onExercisesChange(toggledList);
    scheduleStructureSync(toggledList);
  }

  function handleReorderBlocks(reorderedBlocks: ExerciseBlock[]) {
    // When a loose exercise is actively hovering inside a target block container,
    // lock the list order so the target block container stays stationary under the pointer.
    if (dropTargetBlockKeyRef.current) {
      return;
    }
    const flattened = flattenBlocksToExercises(reorderedBlocks);
    onExercisesChange(flattened);
    scheduleStructureSync(flattened);
  }

  function handleAttachExerciseToBlock(
    exerciseId: string,
    targetBlockKey: string
  ) {
    const attachedList = attachExerciseToBlock(
      blocks,
      exerciseId,
      targetBlockKey
    );
    onExercisesChange(attachedList);
    setSelectedExerciseId(exerciseId);
    setOpenMenuExerciseId(null);
    scheduleStructureSync(attachedList);
  }

  function handleDetachExercise(exerciseId: string) {
    const detachedList = detachExerciseFromBlock(exercises, exerciseId);
    onExercisesChange(detachedList);
    scheduleStructureSync(detachedList);
  }

  function handleUngroupBlock(supersetId: string | null) {
    if (!supersetId) return;
    const ungroupedList = ungroupSupersetBlock(exercises, supersetId);
    onExercisesChange(ungroupedList);
    scheduleStructureSync(ungroupedList);
  }

  function handleSwapInsideBlock(
    blockKey: string,
    subIndexA: number,
    subIndexB: number
  ) {
    const swappedList = swapExercisesInsideBlock(
      blocks,
      blockKey,
      subIndexA,
      subIndexB
    );
    onExercisesChange(swappedList);
    scheduleStructureSync(swappedList);
  }

  // Hit-test pointer against existing block containers & drop zones during loose exercise drag
  function handleLooseExerciseDragStart(
    exerciseId: string,
    sourceBlockKey: string
  ) {
    setOpenMenuExerciseId(null);
    draggingLooseExerciseIdRef.current = exerciseId;
    setDraggingLooseExerciseId(exerciseId);
    dropTargetBlockKeyRef.current = null;
    setDropTargetBlockKey(null);
    void sourceBlockKey;
  }

  function handleLooseExerciseDrag(
    sourceBlockKey: string,
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) {
    if (!draggingLooseExerciseIdRef.current) return;

    const pt = getViewportPoint(event, info.point);
    let matchedBlockKey: string | null = null;

    // 1. Check existing grouped block containers (entire GlassCard container is a drop target)
    supersetContainerRefs.current.forEach((el, blockKey) => {
      if (blockKey === sourceBlockKey || matchedBlockKey) return;
      const rect = el.getBoundingClientRect();
      if (
        pt.x >= rect.left - 16 &&
        pt.x <= rect.right + 16 &&
        pt.y >= rect.top &&
        pt.y <= rect.bottom
      ) {
        matchedBlockKey = blockKey;
      }
    });

    // 2. Check explicit drop-zone targets inside blocks (including single blocks to form BI-SET)
    if (!matchedBlockKey) {
      blockDropZoneRefs.current.forEach((el, blockKey) => {
        if (blockKey === sourceBlockKey || matchedBlockKey) return;
        const rect = el.getBoundingClientRect();
        if (
          pt.x >= rect.left - 12 &&
          pt.x <= rect.right + 12 &&
          pt.y >= rect.top - 6 &&
          pt.y <= rect.bottom + 6
        ) {
          matchedBlockKey = blockKey;
        }
      });
    }

    if (dropTargetBlockKeyRef.current !== matchedBlockKey) {
      dropTargetBlockKeyRef.current = matchedBlockKey;
      setDropTargetBlockKey(matchedBlockKey);
    }
  }

  function handleLooseExerciseDragEnd() {
    const draggedId = draggingLooseExerciseIdRef.current;
    const targetKey = dropTargetBlockKeyRef.current;

    draggingLooseExerciseIdRef.current = null;
    dropTargetBlockKeyRef.current = null;
    setDraggingLooseExerciseId(null);
    setDropTargetBlockKey(null);

    if (draggedId && targetKey) {
      handleAttachExerciseToBlock(draggedId, targetKey);
    }
  }

  function scheduleExerciseVariableSync(
    updatedExercise: ExercisePrescription,
    updatedAll: ExercisePrescription[]
  ) {
    if (!workout) return;

    if (variableTimeoutRef.current) {
      window.clearTimeout(variableTimeoutRef.current);
    }

    setIsSavingAsync(true);
    variableTimeoutRef.current = window.setTimeout(async () => {
      await updateExerciseVariablesInSupabase({
        workout,
        exercise: updatedExercise,
        allExercises: updatedAll,
      });
      setIsSavingAsync(false);
    }, 400);
  }

  function handleUpdateSelectedExercise(
    patch: Partial<ExercisePrescription>
  ) {
    if (!selectedExercise) return;

    const updatedExercise: ExercisePrescription = {
      ...selectedExercise,
      ...patch,
    };

    const updatedAll = exercises.map((item) =>
      item.id === selectedExercise.id ? updatedExercise : item
    );

    onExercisesChange(updatedAll);
    scheduleExerciseVariableSync(updatedExercise, updatedAll);
  }

  async function handleRemoveExercise(exerciseId: string) {
    if (!workout) return;

    const rawRemaining = exercises.filter((item) => item.id !== exerciseId);
    const { normalizedExercises } = buildBiomechanicalBlocks(rawRemaining);

    onExercisesChange(normalizedExercises);
    setIsSavingAsync(true);

    await removeExerciseFromSupabaseWorkout({
      workout,
      exerciseId,
      remainingExercises: normalizedExercises,
    });

    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: normalizedExercises,
    });

    setIsSavingAsync(false);
  }

  function showToastFeedback(type: "success" | "error", message: string) {
    if (feedbackTimeoutRef.current) {
      window.clearTimeout(feedbackTimeoutRef.current);
    }
    setSaveFeedback({ type, message });
    feedbackTimeoutRef.current = window.setTimeout(() => {
      setSaveFeedback(null);
    }, 4500);
  }

  async function handleSavePrescription() {
    const targetAthleteId = (
      athleteSelection?.selectedAthleteId ||
      athlete?.id ||
      ""
    ).trim();

    if (!targetAthleteId) {
      showToastFeedback(
        "error",
        "Selecione um atleta no Flyout Menu antes de salvar a prescrição."
      );
      return;
    }

    setIsSavingPrescription(true);
    setSaveFeedback(null);

    try {
      const workoutTitle =
        workout?.title ?? "Microciclo A • Hipertrofia & Força";

      const serializedBlocks = blocks.map((block) => ({
        blockKey: block.blockKey,
        blockNumber: block.blockNumber,
        blockType: block.blockType,
        kind: block.kind,
        kindLabel: block.kindLabel,
        supersetId: block.supersetId,
        workTime: block.workTime,
        restTime: block.restTime,
        rounds: block.rounds,
        restSecondsAtEnd: block.restSecondsAtEnd,
        items: block.items.map((item) => ({
          displayCode: item.displayCode,
          isLastInBlock: item.isLastInBlock,
          exercise: item.exercise,
        })),
      }));

      const response = await fetch("/api/workouts/save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workoutId: workout?.id,
          selectedAthleteId: targetAthleteId,
          name: workoutTitle,
          content: {
            workoutTitle,
            athleteId: targetAthleteId,
            athleteName:
              athleteSelection?.selectedAthlete?.name ?? athlete?.name ?? "",
            blocks: serializedBlocks,
            exercises,
            updatedAt: new Date().toISOString(),
          },
        }),
      });

      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };

      if (!response.ok || result.error) {
        showToastFeedback(
          "error",
          result.error ?? "Erro ao salvar a prescrição no Supabase."
        );
        return;
      }

      showToastFeedback(
        "success",
        result.message ?? "Treino salvo com sucesso!"
      );
    } catch (err) {
      showToastFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Falha de comunicação ao salvar o treino."
      );
    } finally {
      setIsSavingPrescription(false);
    }
  }

  if (isLoadingWorkout) {
    return (
      <GlassCard
        variant="gold-accent"
        padding="lg"
        className="flex min-h-[420px] flex-col items-center justify-center"
      >
        <LpsPulse size="md" label="A carregar ficha de treino do atleta" />
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      {/* Visual Toast Notification for Save Prescription */}
      <AnimatePresence>
        {saveFeedback ? (
          <motion.div
            key="workout-save-toast"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-6 right-6 z-[120] max-w-md"
          >
            <div
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-4 py-3.5 shadow-2xl backdrop-blur-2xl",
                saveFeedback.type === "success"
                  ? "border-gold/60 bg-zinc-950/95 text-zinc-100 shadow-gold-sm"
                  : "border-red-500/60 bg-zinc-950/95 text-red-200"
              )}
            >
              {saveFeedback.type === "success" ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-gold" />
              ) : (
                <AlertCircle className="h-5 w-5 shrink-0 text-red-400" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-gold">
                  {saveFeedback.type === "success"
                    ? "Engenharia de Treino"
                    : "Atenção"}
                </p>
                <p className="mt-0.5 text-sm font-semibold">
                  {saveFeedback.message}
                </p>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* 1. Builder Header & Base Exercise Catalog */}
      <GlassCard variant="default" padding="lg" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
              Engenharia de Treino • {athlete.name}
            </span>
            <h3 className="mt-1 text-lg font-bold text-zinc-100">
              {workout?.title ?? "Microciclo A • Hipertrofia & Força"}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs">
              {isSavingAsync ? (
                <>
                  <LpsPulse size="sm" />
                  <span className="font-medium text-gold">
                    A gravar no Supabase...
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-gold" />
                  <span className="font-medium text-zinc-300">
                    Sincronizado • RLS
                  </span>
                </>
              )}
            </div>

            <GoldButton
              type="button"
              variant="primary"
              disabled={isSavingPrescription}
              onClick={() => void handleSavePrescription()}
              icon={
                isSavingPrescription ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )
              }
            >
              {isSavingPrescription
                ? "Salvando Prescrição..."
                : "Salvar Prescrição"}
            </GoldButton>
          </div>
        </div>

        {/* Base Generic Exercise Quick-Add Pills */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Biblioteca Rápida (Adicionar Exercício Base)
            </span>
            <span className="text-[11px] text-zinc-500">
              Clique para inserir na sequência
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {BASE_EXERCISE_TEMPLATES.map((template) => (
              <button
                key={template.name}
                type="button"
                onClick={() => void handleAddTemplate(template)}
                className="group inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs font-medium text-zinc-300 transition-all hover:border-gold/50 hover:bg-gold/10 hover:text-gold active:scale-95"
              >
                <Plus className="h-3.5 w-3.5 text-gold transition-transform group-hover:rotate-90" />
                <span>{template.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Custom Exercise Inline Input */}
        <form
          onSubmit={handleAddCustomExercise}
          className="flex flex-col gap-2.5 pt-1 sm:flex-row"
        >
          <input
            type="text"
            value={customExerciseName}
            onChange={(e) => setCustomExerciseName(e.target.value)}
            placeholder="Ou digite um exercício personalizado (ex: Puxada Alta Articulada)..."
            className="h-10 flex-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold/30"
          />
          <input
            type="text"
            value={customMuscleGroup}
            onChange={(e) => setCustomMuscleGroup(e.target.value)}
            placeholder="Grupo muscular"
            className="h-10 w-full rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 text-xs text-zinc-300 placeholder:text-zinc-600 focus:border-gold focus:outline-none sm:w-40"
          />
          <GoldButton
            type="submit"
            variant="primary"
            disabled={!customExerciseName.trim()}
            icon={<Plus className="h-4 w-4" />}
            className="shrink-0"
          >
            Inserir
          </GoldButton>

          <GoldButton
            type="button"
            variant="secondary"
            onClick={() => void handleCreateIntervalBlock()}
            icon={<Timer className="h-4 w-4 text-gold" />}
            className="shrink-0"
          >
            Criar Bloco Intervalado
          </GoldButton>
        </form>

        {/* 2. Drag-and-Drop Biomechanical Sequence & Free Attachment */}
        <div className="space-y-3 border-t border-zinc-800/80 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-gold">
                Sequência & Agrupamentos Biomecânicos (Anexação Livre)
              </span>
              <p className="text-[11px] text-zinc-500">
                Arraste qualquer exercício solto para dentro de um bloco (ou use
                o menu de três pontos) para formar{" "}
                <strong className="text-zinc-300">BI-SET</strong>,{" "}
                <strong className="text-zinc-300">TRI-SET</strong>,{" "}
                <strong className="text-zinc-300">QUADRI-SET</strong>,{" "}
                <strong className="text-zinc-300">SÉRIE GIGANTE</strong> ou{" "}
                <strong className="text-gold">BLOCO INTERVALADO (TABATA)</strong>.
              </p>
            </div>
            <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-300">
              {blocks.length} bloco(s) • {exercises.length} exercício(s)
            </span>
          </div>

          {blocks.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold">
                <Dumbbell className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-zinc-200">
                Ficha de treino pronta para prescrição
              </p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Selecione dois ou mais exercícios base acima para estruturar e
                agrupar blocos biomecânicos de{" "}
                <strong className="text-zinc-300">{athlete.name}</strong>.
              </p>
            </div>
          ) : (
            <Reorder.Group
              axis="y"
              values={blocks}
              onReorder={handleReorderBlocks}
              className="space-y-3"
            >
              {blocks.map((block) => {
                const isIntervalBlock = block.blockType === "interval";
                const isSuperset = block.items.length >= 2 || isIntervalBlock;
                const isDropTarget = dropTargetBlockKey === block.blockKey;
                const nextKindLabelIfAttached = getNextBlockKindLabel(
                  block.items.length,
                  block.blockType
                );

                return (
                  <Reorder.Item
                    key={block.blockKey}
                    value={block}
                    whileDrag={{ scale: 1.015, zIndex: 40 }}
                    onDragStart={
                      !isSuperset
                        ? () =>
                            handleLooseExerciseDragStart(
                              block.items[0].exercise.id,
                              block.blockKey
                            )
                        : undefined
                    }
                    onDrag={
                      !isSuperset
                        ? (event, info) =>
                            handleLooseExerciseDrag(block.blockKey, event, info)
                        : undefined
                    }
                    onDragEnd={
                      !isSuperset ? handleLooseExerciseDragEnd : undefined
                    }
                    className="relative select-none"
                  >
                    {isSuperset ? (
                      /* GROUPED BIOMECHANICAL BLOCK OR INTERVAL BLOCK GLASSCARD */
                      <div
                        ref={(node) => {
                          if (node) {
                            supersetContainerRefs.current.set(
                              block.blockKey,
                              node
                            );
                          } else {
                            supersetContainerRefs.current.delete(
                              block.blockKey
                            );
                          }
                        }}
                      >
                        <GlassCard
                          variant="gold-accent"
                          padding="sm"
                          className={cn(
                            "space-y-3 transition-all duration-150",
                            isDropTarget
                              ? "border-gold bg-gold/10 ring-2 ring-gold/60 shadow-gold-md"
                              : "border-gold/55 bg-zinc-900/85 shadow-gold-sm"
                          )}
                        >
                          {/* Superset / Interval GlassCard Dynamic Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold/25 pb-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 cursor-grab items-center justify-center rounded-lg border border-gold/50 bg-gold/15 text-gold active:cursor-grabbing">
                                <GripVertical className="h-4 w-4" />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-md bg-gold px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-950 shadow-gold-sm">
                                  {isIntervalBlock ? (
                                    <Timer className="h-3.5 w-3.5 stroke-[2.5]" />
                                  ) : (
                                    <Link2 className="h-3.5 w-3.5 stroke-[2.5]" />
                                  )}
                                  {block.kindLabel}
                                </span>
                                <span className="rounded-md border border-gold/30 bg-zinc-950/90 px-2 py-0.5 text-[11px] font-bold text-gold">
                                  Bloco #{block.blockNumber} ({block.items.length}{" "}
                                  {block.items.length === 1
                                    ? "exercício"
                                    : "exercícios"}
                                  )
                                </span>
                                {isIntervalBlock ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-bold text-gold">
                                    <Repeat className="h-3 w-3" />
                                    {block.workTime}s Ação / {block.restTime}s Pausa
                                    • {block.rounds} Ciclos
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium text-zinc-400">
                                    Descanso final: {block.restSecondsAtEnd}s
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleBlockInterval(block.blockKey)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-gold/40 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                              >
                                <Timer className="h-3 w-3" />
                                <span>
                                  {isIntervalBlock
                                    ? "Voltar p/ Bloco de Força"
                                    : "Converter em Intervalado"}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  handleUngroupBlock(block.supersetId)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-gold/50 hover:text-gold"
                              >
                                <Unlink className="h-3 w-3 text-gold" />
                                <span>Desagrupar Bloco</span>
                              </button>
                            </div>
                          </div>

                          {/* INTERVAL ENGINE CONFIGURATION BAR (Work / Rest / Rounds) */}
                          {isIntervalBlock ? (
                            <div className="grid grid-cols-1 gap-3 rounded-xl border border-gold/35 bg-zinc-950/90 p-3 sm:grid-cols-3">
                              {/* Tempo de Ação (Work) */}
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-gold">
                                    Tempo de Ação (Work)
                                  </p>
                                  <p className="text-[11px] text-zinc-400">
                                    Em segundos (s)
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          workTime: Math.max(
                                            5,
                                            block.workTime - 5
                                          ),
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-300 hover:border-gold/40 hover:text-gold"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label="Tempo de Ação (Work) em segundos"
                                    value={block.workTime}
                                    onChange={(e) =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          workTime: Math.max(
                                            1,
                                            Number(e.target.value) || 1
                                          ),
                                        }
                                      )
                                    }
                                    className="h-8 w-16 rounded-lg border border-gold/40 bg-zinc-950 text-center text-xs font-bold text-gold focus:border-gold focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          workTime: block.workTime + 5,
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 text-xs font-bold text-gold hover:bg-gold hover:text-zinc-950"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>

                              {/* Tempo de Pausa (Rest) */}
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-gold">
                                    Tempo de Pausa (Rest)
                                  </p>
                                  <p className="text-[11px] text-zinc-400">
                                    Em segundos (s)
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          restTime: Math.max(
                                            0,
                                            block.restTime - 5
                                          ),
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-300 hover:border-gold/40 hover:text-gold"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    aria-label="Tempo de Pausa (Rest) em segundos"
                                    value={block.restTime}
                                    onChange={(e) =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          restTime: Math.max(
                                            0,
                                            Number(e.target.value) || 0
                                          ),
                                        }
                                      )
                                    }
                                    className="h-8 w-16 rounded-lg border border-gold/40 bg-zinc-950 text-center text-xs font-bold text-gold focus:border-gold focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          restTime: block.restTime + 5,
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 text-xs font-bold text-gold hover:bg-gold hover:text-zinc-950"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>

                              {/* Número de Ciclos (Rounds) */}
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-gold">
                                    Número de Ciclos (Rounds)
                                  </p>
                                  <p className="text-[11px] text-zinc-400">
                                    Repetições do circuito
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          rounds: Math.max(1, block.rounds - 1),
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-300 hover:border-gold/40 hover:text-gold"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label="Número de Ciclos (Rounds)"
                                    value={block.rounds}
                                    onChange={(e) =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          rounds: Math.max(
                                            1,
                                            Number(e.target.value) || 1
                                          ),
                                        }
                                      )
                                    }
                                    className="h-8 w-16 rounded-lg border border-gold/40 bg-zinc-950 text-center text-xs font-bold text-gold focus:border-gold focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateIntervalBlock(
                                        block.supersetId,
                                        {
                                          rounds: block.rounds + 1,
                                        }
                                      )
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 text-xs font-bold text-gold hover:bg-gold hover:text-zinc-950"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : null}

                          {/* Linked Exercises Spine inside the Superset Block */}
                          <div className="relative ml-3 border-l-2 border-gold/60 pl-4 space-y-2.5">
                            {block.items.map((annotated) => {
                              const {
                                exercise,
                                displayCode,
                                subIndex,
                                isLastInBlock,
                              } = annotated;
                              const isFocused =
                                selectedExercise?.id === exercise.id;

                              return (
                                <div
                                  key={exercise.id}
                                  onClick={() =>
                                    setSelectedExerciseId(exercise.id)
                                  }
                                  className={cn(
                                    "relative flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-all",
                                    isFocused
                                      ? "border-gold bg-zinc-950 shadow-gold-sm"
                                      : "border-zinc-800/90 bg-zinc-950/75 hover:border-zinc-700"
                                  )}
                                >
                                  {/* Horizontal Gold Node Connector to Spine */}
                                  <span
                                    aria-hidden="true"
                                    className="absolute -left-4 top-1/2 h-0.5 w-4 -translate-y-1/2 bg-gold/60"
                                  />

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="rounded-md border border-gold/50 bg-gold/20 px-2 py-0.5 text-xs font-bold text-gold">
                                        {displayCode}
                                      </span>
                                      <p className="truncate text-sm font-bold text-zinc-100">
                                        {exercise.name}
                                      </p>
                                    </div>

                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                                      <span>{exercise.muscleGroup}</span>
                                      <span>•</span>
                                      <span className="font-semibold text-zinc-200">
                                        {exercise.sets} séries x {exercise.reps}
                                      </span>
                                      <span>•</span>
                                      {isLastInBlock ? (
                                        <span className="font-semibold text-gold">
                                          Descanso do Bloco:{" "}
                                          {exercise.restSeconds}s
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 text-gold/90">
                                          <Zap className="h-3 w-3" />
                                          Transição imediata (0s)
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <div className="mr-1.5 text-right">
                                      <p className="text-sm font-bold text-gold">
                                        {exercise.loadKg} kg
                                      </p>
                                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                        RPE {exercise.rpeTarget}
                                      </p>
                                    </div>

                                    {/* Internal Swap Up / Down within the Superset */}
                                    <div className="flex flex-col gap-1">
                                      <button
                                        type="button"
                                        disabled={subIndex === 0}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          handleSwapInsideBlock(
                                            block.blockKey,
                                            subIndex,
                                            subIndex - 1
                                          );
                                        }}
                                        aria-label="Mover para cima no bloco"
                                        className="flex h-6 w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-gold/40 hover:text-gold disabled:opacity-30"
                                      >
                                        <ArrowUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isLastInBlock}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          handleSwapInsideBlock(
                                            block.blockKey,
                                            subIndex,
                                            subIndex + 1
                                          );
                                        }}
                                        aria-label="Mover para baixo no bloco"
                                        className="flex h-6 w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-gold/40 hover:text-gold disabled:opacity-30"
                                      >
                                        <ArrowDown className="h-3 w-3" />
                                      </button>
                                    </div>

                                    {/* Detach single exercise from block */}
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleDetachExercise(exercise.id);
                                      }}
                                      title="Soltar exercício deste bloco"
                                      aria-label="Soltar exercício deste bloco"
                                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition-colors hover:border-gold/50 hover:text-gold"
                                    >
                                      <Unlink className="h-3.5 w-3.5" />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void handleRemoveExercise(exercise.id);
                                      }}
                                      title="Remover exercício"
                                      aria-label="Remover exercício"
                                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-500 transition-colors hover:border-red-900/60 hover:text-red-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Drop Zone Footer inside existing Superset Block */}
                          <div
                            ref={(node) => {
                              if (node) {
                                blockDropZoneRefs.current.set(
                                  block.blockKey,
                                  node
                                );
                              } else {
                                blockDropZoneRefs.current.delete(
                                  block.blockKey
                                );
                              }
                            }}
                            className={cn(
                              "flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2 text-xs font-semibold transition-all",
                              isDropTarget
                                ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                                : draggingLooseExerciseId
                                  ? "border-gold/60 bg-gold/10 text-gold"
                                  : "border-zinc-800/80 bg-zinc-950/50 text-zinc-500"
                            )}
                          >
                            <Layers className="h-3.5 w-3.5" />
                            <span>
                              {isDropTarget
                                ? `Solte agora para injetar no Bloco #${block.blockNumber} -> ${nextKindLabelIfAttached}`
                                : `Arraste qualquer exercício solto para este bloco para expandir para ${nextKindLabelIfAttached}`}
                            </span>
                          </div>
                        </GlassCard>
                      </div>
                    ) : (
                      /* SINGLE LOOSE EXERCISE BLOCK (#1, #2...) */
                      (() => {
                        const singleItem = block.items[0];
                        const exercise = singleItem.exercise;
                        const isFocused = selectedExercise?.id === exercise.id;
                        const isDraggingSelf =
                          draggingLooseExerciseId === exercise.id;
                        const isMenuOpen = openMenuExerciseId === exercise.id;
                        const otherBlocks = blocks.filter(
                          (b) => b.blockKey !== block.blockKey
                        );

                        return (
                          <div
                            onClick={() => setSelectedExerciseId(exercise.id)}
                            className={cn(
                              "group relative rounded-2xl border p-3.5 transition-all",
                              isDropTarget
                                ? "border-gold bg-gold/10 ring-2 ring-gold/60 shadow-gold-md"
                                : isFocused
                                  ? "border-gold/70 bg-zinc-900/95 shadow-gold-sm"
                                  : "border-zinc-800/80 bg-zinc-950/75 hover:border-zinc-700"
                            )}
                          >
                            <div className="flex cursor-grab items-center justify-between gap-3 active:cursor-grabbing">
                              <div className="flex min-w-0 items-center gap-3">
                                <div
                                  className={cn(
                                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors",
                                    isFocused
                                      ? "border-gold/50 bg-gold/15 text-gold"
                                      : "border-zinc-800 bg-zinc-900 text-zinc-500 group-hover:border-gold/40 group-hover:text-gold"
                                  )}
                                >
                                  <GripVertical className="h-4 w-4" />
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="rounded-md bg-gold/15 px-2 py-0.5 text-xs font-bold text-gold">
                                      {singleItem.displayCode}
                                    </span>
                                    <p className="truncate text-sm font-bold text-zinc-100">
                                      {exercise.name}
                                    </p>
                                  </div>

                                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                                    <span>{exercise.muscleGroup}</span>
                                    <span>•</span>
                                    <span className="font-medium text-zinc-200">
                                      {exercise.sets} séries x {exercise.reps}
                                    </span>
                                    <span>•</span>
                                    <span>Descanso {exercise.restSeconds}s</span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                <div className="text-right">
                                  <p className="text-sm font-bold text-gold">
                                    {exercise.loadKg} kg
                                  </p>
                                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                    RPE {exercise.rpeTarget}
                                  </p>
                                </div>

                                {/* Convert Single Exercise into Interval Block (Tabata / Circuito) */}
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleToggleBlockInterval(block.blockKey);
                                  }}
                                  title="Converter em Bloco Intervalado (Tabata / Circuito)"
                                  aria-label="Converter em Bloco Intervalado"
                                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition-colors hover:border-gold/50 hover:text-gold"
                                >
                                  <Timer className="h-3.5 w-3.5" />
                                </button>

                                {/* Accessibility Fallback: 3-Dots Quick Menu ("Mover para Bloco existente...") */}
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setOpenMenuExerciseId((prev) =>
                                        prev === exercise.id
                                          ? null
                                          : exercise.id
                                      );
                                    }}
                                    title="Opções de agrupamento (Mover para Bloco existente...)"
                                    aria-label="Opções de agrupamento"
                                    aria-expanded={isMenuOpen}
                                    className={cn(
                                      "flex h-8 w-8 items-center justify-center rounded-xl border transition-colors",
                                      isMenuOpen
                                        ? "border-gold bg-gold text-zinc-950"
                                        : "border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-gold/50 hover:text-gold"
                                    )}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </button>

                                  <AnimatePresence>
                                    {isMenuOpen ? (
                                      <motion.div
                                        initial={{
                                          opacity: 0,
                                          y: 4,
                                          scale: 0.97,
                                        }}
                                        animate={{
                                          opacity: 1,
                                          y: 0,
                                          scale: 1,
                                        }}
                                        exit={{
                                          opacity: 0,
                                          y: 4,
                                          scale: 0.97,
                                        }}
                                        transition={{ duration: 0.14 }}
                                        onClick={(event) =>
                                          event.stopPropagation()
                                        }
                                        className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-gold/40 bg-zinc-950/95 p-2.5 shadow-2xl backdrop-blur-xl"
                                      >
                                        <div className="flex items-center gap-2 border-b border-zinc-800/90 px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-gold">
                                          <Link2 className="h-3.5 w-3.5" />
                                          <span>
                                            Mover para Bloco existente...
                                          </span>
                                        </div>

                                        {otherBlocks.length === 0 ? (
                                          <p className="px-2 py-3 text-xs text-zinc-500">
                                            Adicione mais exercícios à ficha
                                            para criar ou anexar a um bloco.
                                          </p>
                                        ) : (
                                          <div className="mt-1.5 max-h-56 space-y-1 overflow-y-auto">
                                            {otherBlocks.map((targetBlock) => {
                                              const resultingKindLabel =
                                                getNextBlockKindLabel(
                                                  targetBlock.items.length
                                                );
                                              const previewNames =
                                                targetBlock.items
                                                  .map((i) => i.exercise.name)
                                                  .join(" + ");

                                              return (
                                                <button
                                                  key={targetBlock.blockKey}
                                                  type="button"
                                                  onClick={() =>
                                                    handleAttachExerciseToBlock(
                                                      exercise.id,
                                                      targetBlock.blockKey
                                                    )
                                                  }
                                                  className="flex w-full items-start justify-between gap-2 rounded-xl border border-transparent bg-zinc-900/70 px-2.5 py-2 text-left transition-all hover:border-gold/50 hover:bg-gold/10"
                                                >
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-gold" />
                                                      <span className="text-xs font-bold text-zinc-100">
                                                        Bloco #
                                                        {
                                                          targetBlock.blockNumber
                                                        }
                                                      </span>
                                                      <span className="rounded bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gold">
                                                        {resultingKindLabel}
                                                      </span>
                                                    </div>
                                                    <p className="mt-0.5 truncate pl-5 text-[11px] text-zinc-400">
                                                      {previewNames}
                                                    </p>
                                                  </div>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </motion.div>
                                    ) : null}
                                  </AnimatePresence>
                                </div>

                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleRemoveExercise(exercise.id);
                                  }}
                                  title="Remover exercício da ficha"
                                  aria-label="Remover exercício da ficha"
                                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-500 transition-colors hover:border-red-900/60 hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Active Drop Target Zone on Single Blocks when dragging another loose exercise */}
                            {draggingLooseExerciseId && !isDraggingSelf ? (
                              <div
                                ref={(node) => {
                                  if (node) {
                                    blockDropZoneRefs.current.set(
                                      block.blockKey,
                                      node
                                    );
                                  } else {
                                    blockDropZoneRefs.current.delete(
                                      block.blockKey
                                    );
                                  }
                                }}
                                className={cn(
                                  "mt-2.5 flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2 text-xs font-semibold transition-all",
                                  isDropTarget
                                    ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                                    : "border-gold/50 bg-gold/10 text-gold"
                                )}
                              >
                                <Link2 className="h-3.5 w-3.5" />
                                <span>
                                  {isDropTarget
                                    ? `Solte agora para agrupar no Bloco #${block.blockNumber} (BI-SET)`
                                    : `Solte aqui para agrupar com Bloco #${block.blockNumber} em BI-SET`}
                                </span>
                              </div>
                            ) : null}
                          </div>
                        );
                      })()
                    )}
                  </Reorder.Item>
                );
              })}
            </Reorder.Group>
          )}
        </div>
      </GlassCard>

      {/* 3. Integrated "Inspetor de Variáveis" (Onyx/Gold GlassCard) */}
      <AnimatePresence mode="wait">
        {selectedExercise && selectedAnnotated ? (
          <motion.div
            key={selectedExercise.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.18 }}
          >
            <GlassCard
              variant="gold-accent"
              padding="lg"
              className="space-y-5"
            >
              <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-gold">
                    <Sparkles className="h-3.5 w-3.5" />
                    Inspetor de Variáveis • {selectedAnnotated.item.displayCode}{" "}
                    ({selectedAnnotated.block.kindLabel})
                  </span>
                  <h4 className="mt-1 text-lg font-bold text-zinc-100">
                    {selectedExercise.name}
                  </h4>
                  <p className="text-xs text-zinc-400">
                    {selectedExercise.muscleGroup} •{" "}
                    {selectedAnnotated.item.isLastInBlock
                      ? `Define o descanso final do Bloco #${selectedAnnotated.block.blockNumber} (${selectedExercise.restSeconds}s)`
                      : "Exercício intermediário do bloco (transição sem descanso)"}
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
                  <SlidersHorizontal className="h-5 w-5" />
                </div>
              </div>

              {/* Load (kg) & Sets Adjustment Row */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Load (kg) Control */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Carga Prescrita (kg)
                    </span>
                    <span className="text-lg font-bold text-gold">
                      {selectedExercise.loadKg} kg
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          loadKg: Math.max(0, selectedExercise.loadKg - 5),
                        })
                      }
                      className="flex h-9 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      -5
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          loadKg: Math.max(0, selectedExercise.loadKg - 2.5),
                        })
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Minus className="h-3 w-3 text-gold" />
                      2.5
                    </button>

                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      aria-label="Carga em quilogramas"
                      value={selectedExercise.loadKg}
                      onChange={(e) =>
                        handleUpdateSelectedExercise({
                          loadKg: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-9 w-20 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          loadKg: selectedExercise.loadKg + 2.5,
                        })
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      <Plus className="h-3 w-3" />
                      2.5
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          loadKg: selectedExercise.loadKg + 5,
                        })
                      }
                      className="flex h-9 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      +5
                    </button>
                  </div>
                </div>

                {/* Sets Control */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Volume de Séries
                    </span>
                    <span className="text-lg font-bold text-zinc-100">
                      {selectedExercise.sets} séries
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <GoldButton
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          sets: Math.max(1, selectedExercise.sets - 1),
                        })
                      }
                      icon={<Minus className="h-3.5 w-3.5" />}
                      className="flex-1"
                    >
                      1 Série
                    </GoldButton>

                    <div className="flex h-10 w-14 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-base font-bold text-gold">
                      {selectedExercise.sets}
                    </div>

                    <GoldButton
                      type="button"
                      variant="primary"
                      onClick={() =>
                        handleUpdateSelectedExercise({
                          sets: Math.min(12, selectedExercise.sets + 1),
                        })
                      }
                      icon={<Plus className="h-3.5 w-3.5" />}
                      className="flex-1"
                    >
                      1 Série
                    </GoldButton>
                  </div>
                </div>
              </div>

              {/* Reps & Rest Presets Row */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Reps Range Selector */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Faixa de Repetições
                    </span>
                    <input
                      type="text"
                      aria-label="Faixa de repetições"
                      value={selectedExercise.reps}
                      onChange={(e) =>
                        handleUpdateSelectedExercise({ reps: e.target.value })
                      }
                      className="h-7 w-20 rounded-lg border border-gold/40 bg-zinc-900 px-2 text-center text-xs font-bold text-gold focus:border-gold focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {REPS_PRESETS.map((preset) => {
                      const active = selectedExercise.reps === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            handleUpdateSelectedExercise({ reps: preset })
                          }
                          className={cn(
                            "h-8 rounded-lg border text-xs font-semibold transition-all",
                            active
                              ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                              : "border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-gold/40 hover:text-zinc-200"
                          )}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Rest Interval Control */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      {selectedAnnotated.item.isLastInBlock
                        ? "Descanso Final do Bloco"
                        : "Descanso de Referência"}
                    </span>
                    <span className="text-xs font-bold text-gold">
                      {selectedExercise.restSeconds} segundos
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {REST_PRESETS.map((seconds) => {
                      const active = selectedExercise.restSeconds === seconds;
                      return (
                        <button
                          key={seconds}
                          type="button"
                          onClick={() =>
                            handleUpdateSelectedExercise({
                              restSeconds: seconds,
                            })
                          }
                          className={cn(
                            "h-8 rounded-lg border text-xs font-semibold transition-all",
                            active
                              ? "border-gold bg-gold text-zinc-950 shadow-gold-sm"
                              : "border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-gold/40 hover:text-zinc-200"
                          )}
                        >
                          {seconds}s
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Execution Media Module (YouTube Data API v3 + Offline-First Static Image) */}
              <ExecutionMediaInspector
                exercise={selectedExercise}
                onUpdateMedia={(patch) => handleUpdateSelectedExercise(patch)}
              />
            </GlassCard>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Footer Save Prescription Bar */}
      <GlassCard
        variant="default"
        padding="md"
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold">
            Motor de Persistência • Supabase JSONB
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">
            Atleta vinculado:{" "}
            <strong className="text-zinc-200">{athlete.name}</strong> •{" "}
            {exercises.length} exercício(s) configurado(s) no microciclo.
          </p>
        </div>

        <GoldButton
          type="button"
          variant="primary"
          disabled={isSavingPrescription}
          onClick={() => void handleSavePrescription()}
          icon={
            isSavingPrescription ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )
          }
        >
          {isSavingPrescription
            ? "Salvando Prescrição..."
            : "Salvar Prescrição"}
        </GoldButton>
      </GlassCard>
    </div>
  );
}
