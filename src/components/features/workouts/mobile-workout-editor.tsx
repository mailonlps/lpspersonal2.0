"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CornerDownRight,
  Dumbbell,
  Link2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  Unlink,
  Video,
  X,
  Zap,
} from "lucide-react";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { ExecutionMediaInspector } from "@/components/features/workouts/execution-media-inspector";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import {
  attachExerciseToBlock,
  buildBiomechanicalBlocks,
  detachExerciseFromBlock,
  flattenBlocksToExercises,
  formatDurationMmSs,
  generateIntervalBlockId,
  getNextBlockKindLabel,
  swapExercisesInsideBlock,
  toggleBlockIntervalMode,
  ungroupSupersetBlock,
  updateIntervalBlockVariables,
} from "@/lib/biomechanics";
import {
  BASE_EXERCISE_TEMPLATES,
  addExerciseToSupabaseWorkout,
  persistExercisesOrderInSupabase,
  removeExerciseFromSupabaseWorkout,
  updateExerciseVariablesInSupabase,
  type BaseExerciseTemplate,
} from "@/lib/supabase/workouts";
import { enqueueOfflineWorkoutPrescriptionMutation } from "@/lib/dexie";
import type {
  AthleteRecord,
  ExercisePrescription,
  IntervalBlockConfig,
  WorkoutRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface MobileWorkoutEditorProps {
  athlete: AthleteRecord;
  allAthletes: AthleteRecord[];
  workout: WorkoutRecord | null;
  exercises: ExercisePrescription[];
  isLoadingWorkout: boolean;
  onExercisesChange: (nextExercises: ExercisePrescription[]) => void;
  onWorkoutTitleChange: (nextTitle: string) => void;
}

const REPS_PRESETS = ["4-6", "6-8", "8-10", "10-12", "12-15", "Falha"];
const REST_PRESETS = [60, 90, 120, 150];

type FullscreenModalState =
  | { type: "add"; targetSupersetId?: string | null }
  | { type: "edit-exercise"; exerciseId: string }
  | { type: "edit-interval-block"; blockKey: string }
  | { type: "group-picker"; sourceExerciseId: string }
  | { type: "clone-workout" }
  | null;

export function MobileWorkoutEditor({
  athlete,
  allAthletes,
  workout,
  exercises,
  isLoadingWorkout,
  onExercisesChange,
  onWorkoutTitleChange,
}: MobileWorkoutEditorProps) {
  const athleteSelection = useAthleteSelection();

  const [intervalContainers, setIntervalContainers] = useState<
    IntervalBlockConfig[]
  >([]);
  const [collapsedBlocks, setCollapsedBlocks] = useState<
    Record<string, boolean>
  >({});
  const [intervalBlockDrafts, setIntervalBlockDrafts] = useState<
    Record<string, string>
  >({});

  // Microcycle title editor
  const [isEditingTitle, setIsEditingTitle] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>(
    workout?.title ?? "Microciclo A • Hipertrofia & Força"
  );

  // Fullscreen modal state
  const [activeModal, setActiveModal] = useState<FullscreenModalState>(null);

  // Add Exercise form state (inside Fullscreen Modal)
  const [newName, setNewName] = useState<string>("");
  const [newMuscleGroup, setNewMuscleGroup] = useState<string>("Geral");
  const [newSets, setNewSets] = useState<number>(3);
  const [newReps, setNewReps] = useState<string>("10-12");
  const [newLoadKg, setNewLoadKg] = useState<number>(20);
  const [newRestSeconds, setNewRestSeconds] = useState<number>(90);
  const [newCadence, setNewCadence] = useState<string>("2010");
  const [newRpeTarget, setNewRpeTarget] = useState<number>(8);
  const [newAttachBlockKey, setNewAttachBlockKey] = useState<string>("");

  // Clone workout modal state
  const [cloneTargetAthleteId, setCloneTargetAthleteId] = useState<string>(
    athlete.id
  );
  const [cloneWorkoutName, setCloneWorkoutName] = useState<string>(
    `${workout?.title ?? "Microciclo A"} (Cópia)`
  );
  const [isCloning, setIsCloning] = useState<boolean>(false);

  // Sync & Save feedback
  const [isSavingAsync, setIsSavingAsync] = useState<boolean>(false);
  const [isSavingPrescription, setIsSavingPrescription] =
    useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const variableTimeoutRef = useRef<number | null>(null);
  const feedbackTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setTitleDraft(workout?.title ?? "Microciclo A • Hipertrofia & Força");
    setCloneWorkoutName(`${workout?.title ?? "Microciclo A"} (Cópia)`);
  }, [workout?.title]);

  useEffect(() => {
    setCloneTargetAthleteId(athlete.id);
    setIntervalContainers([]);
  }, [athlete.id]);

  useEffect(() => {
    return () => {
      if (variableTimeoutRef.current) {
        window.clearTimeout(variableTimeoutRef.current);
      }
      if (feedbackTimeoutRef.current) {
        window.clearTimeout(feedbackTimeoutRef.current);
      }
    };
  }, []);

  // Lock background scroll when fullscreen modal is open
  useEffect(() => {
    if (!activeModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleEsc(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActiveModal(null);
      }
    }
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleEsc);
    };
  }, [activeModal]);

  const { blocks } = useMemo(
    () => buildBiomechanicalBlocks(exercises, intervalContainers),
    [exercises, intervalContainers]
  );

  const annotatedById = useMemo(() => {
    const map = new Map<
      string,
      {
        block: (typeof blocks)[number];
        item: (typeof blocks)[number]["items"][number];
      }
    >();
    for (const block of blocks) {
      for (const item of block.items) {
        map.set(item.exercise.id, { block, item });
      }
    }
    return map;
  }, [blocks]);

  function showToastFeedback(type: "success" | "error", message: string) {
    if (feedbackTimeoutRef.current) {
      window.clearTimeout(feedbackTimeoutRef.current);
    }
    setSaveFeedback({ type, message });
    feedbackTimeoutRef.current = window.setTimeout(() => {
      setSaveFeedback(null);
    }, 4500);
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
    }, 350);
  }

  async function persistBlockOrder(nextBlocks: typeof blocks) {
    const flattened = flattenBlocksToExercises(nextBlocks);
    onExercisesChange(flattened);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: flattened,
    });
    setIsSavingAsync(false);
  }

  // 1. Touch-Based Block Reordering (Up / Down Arrows — Zero Drag & Drop)
  function handleMoveBlock(blockIndex: number, direction: -1 | 1) {
    const targetIndex = blockIndex + direction;
    if (targetIndex < 0 || targetIndex >= blocks.length) return;

    const reordered = [...blocks];
    const [moved] = reordered.splice(blockIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    void persistBlockOrder(reordered);
  }

  // 2. Touch-Based Internal Exercise Reordering inside a Block (Up / Down Arrows)
  async function handleSwapInsideBlock(
    blockKey: string,
    fromSubIndex: number,
    toSubIndex: number
  ) {
    const nextList = swapExercisesInsideBlock(
      blocks,
      blockKey,
      fromSubIndex,
      toSubIndex
    );
    onExercisesChange(nextList);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
  }

  // 3. Toggle Accordion Collapse (Containers only)
  function handleToggleBlockCollapse(blockKey: string) {
    setCollapsedBlocks((prev) => ({
      ...prev,
      [blockKey]: !prev[blockKey],
    }));
  }

  // 4. Add Template Exercise (1-Tap inside Fullscreen Add Modal)
  async function handleAddTemplate(
    template: BaseExerciseTemplate,
    openEditorAfter = false
  ) {
    if (!workout) return;

    setIsSavingAsync(true);
    const { exercise: createdExercise, updatedList } =
      await addExerciseToSupabaseWorkout({
        workout,
        currentExercises: exercises,
        template,
      });
    setIsSavingAsync(false);

    if (createdExercise) {
      let nextList = updatedList;
      if (newAttachBlockKey) {
        const { blocks: updatedBlocks } = buildBiomechanicalBlocks(
          updatedList,
          intervalContainers
        );
        nextList = attachExerciseToBlock(
          updatedBlocks,
          createdExercise.id,
          newAttachBlockKey
        );
      }
      const { normalizedExercises } = buildBiomechanicalBlocks(
        nextList,
        intervalContainers
      );
      onExercisesChange(normalizedExercises);
      await persistExercisesOrderInSupabase({
        workout,
        orderedExercises: normalizedExercises,
      });

      if (openEditorAfter) {
        setActiveModal({
          type: "edit-exercise",
          exerciseId: createdExercise.id,
        });
      } else {
        setActiveModal(null);
        showToastFeedback("success", `${template.name} adicionado à ficha.`);
      }
    }
  }

  // 5. Add Custom Exercise (from Fullscreen Add Modal)
  async function handleSubmitNewExercise(
    event: FormEvent<HTMLFormElement>,
    openMediaEditorAfter = false
  ) {
    event.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || !workout) return;

    setIsSavingAsync(true);
    const { exercise: createdExercise, updatedList } =
      await addExerciseToSupabaseWorkout({
        workout,
        currentExercises: exercises,
        template: {
          name: cleanName,
          muscleGroup: newMuscleGroup.trim() || "Geral",
          sets: Math.max(1, newSets),
          reps: newReps.trim() || "10-12",
          loadKg: Math.max(0, newLoadKg),
          restSeconds: Math.max(0, newRestSeconds),
          cadence: newCadence.trim() || "2010",
          rpeTarget: Math.min(10, Math.max(1, newRpeTarget)),
        },
      });
    setIsSavingAsync(false);

    if (createdExercise) {
      let nextList = updatedList;
      if (newAttachBlockKey) {
        const { blocks: updatedBlocks } = buildBiomechanicalBlocks(
          updatedList,
          intervalContainers
        );
        nextList = attachExerciseToBlock(
          updatedBlocks,
          createdExercise.id,
          newAttachBlockKey
        );
      }
      const { normalizedExercises } = buildBiomechanicalBlocks(
        nextList,
        intervalContainers
      );
      onExercisesChange(normalizedExercises);
      await persistExercisesOrderInSupabase({
        workout,
        orderedExercises: normalizedExercises,
      });

      setNewName("");
      setNewMuscleGroup("Geral");
      setNewAttachBlockKey("");

      if (openMediaEditorAfter) {
        setActiveModal({
          type: "edit-exercise",
          exerciseId: createdExercise.id,
        });
      } else {
        setActiveModal(null);
        showToastFeedback("success", `${cleanName} adicionado à ficha.`);
      }
    }
  }

  // 6. Add Exercise directly inside an Interval Block (Inline Quick-Add)
  async function handleAddExerciseToIntervalBlock(
    blockKey: string,
    supersetId: string | null,
    workTime: number,
    restTime: number,
    cycleRestTime: number,
    rounds: number
  ) {
    const cleanName = (intervalBlockDrafts[blockKey] ?? "").trim();
    if (!cleanName || !workout || !supersetId) return;

    setIntervalBlockDrafts((prev) => ({ ...prev, [blockKey]: "" }));
    setIsSavingAsync(true);

    const { exercise: createdExercise } = await addExerciseToSupabaseWorkout({
      workout,
      currentExercises: exercises,
      template: {
        name: cleanName,
        muscleGroup: "Circuito Intervalado",
        sets: rounds,
        reps: `${workTime}s`,
        loadKg: 0,
        restSeconds: restTime,
        cadence: "DIN",
        rpeTarget: 8.5,
      },
    });

    if (createdExercise) {
      const configured: ExercisePrescription = {
        ...createdExercise,
        supersetId,
        blockType: "interval",
        workTime,
        restTime,
        cycleRestTime,
        rounds,
      };
      const nextList = [...exercises, configured];
      const { normalizedExercises } = buildBiomechanicalBlocks(
        nextList,
        intervalContainers
      );
      onExercisesChange(normalizedExercises);
      await persistExercisesOrderInSupabase({
        workout,
        orderedExercises: normalizedExercises,
      });
    }

    setIsSavingAsync(false);
  }

  // 7. Create Empty Interval Block (Tabata)
  function handleCreateIntervalBlock() {
    const newId = generateIntervalBlockId();
    const newContainer: IntervalBlockConfig = {
      id: newId,
      workTime: 40,
      restTime: 20,
      cycleRestTime: 60,
      rounds: 4,
    };
    setIntervalContainers((prev) => [...prev, newContainer]);
    setActiveModal({
      type: "edit-interval-block",
      blockKey: newId,
    });
  }

  // 8. Update Exercise Variables
  function handleUpdateExerciseById(
    exerciseId: string,
    patch: Partial<ExercisePrescription>
  ) {
    const target = exercises.find((e) => e.id === exerciseId);
    if (!target) return;
    const updated: ExercisePrescription = { ...target, ...patch };
    const updatedAll = exercises.map((item) =>
      item.id === exerciseId ? updated : item
    );
    onExercisesChange(updatedAll);
    scheduleExerciseVariableSync(updated, updatedAll);
  }

  // 9. Duplicate Exercise
  async function handleDuplicateExercise(source: ExercisePrescription) {
    if (!workout) return;
    setIsSavingAsync(true);
    const { exercise: createdExercise, updatedList } =
      await addExerciseToSupabaseWorkout({
        workout,
        currentExercises: exercises,
        template: {
          name: `${source.name} (Cópia)`,
          muscleGroup: source.muscleGroup,
          sets: source.sets,
          reps: source.reps,
          loadKg: source.loadKg,
          restSeconds: source.restSeconds,
          cadence: source.cadence,
          rpeTarget: source.rpeTarget,
          videoId: source.videoId,
          imageUrl: source.imageUrl,
        },
      });

    if (createdExercise) {
      const { normalizedExercises } = buildBiomechanicalBlocks(
        updatedList,
        intervalContainers
      );
      onExercisesChange(normalizedExercises);
      await persistExercisesOrderInSupabase({
        workout,
        orderedExercises: normalizedExercises,
      });
      showToastFeedback("success", `${source.name} duplicado.`);
    }
    setIsSavingAsync(false);
  }

  // 10. Remove Exercise (Trash Button)
  async function handleRemoveExercise(exerciseId: string) {
    if (!workout) return;

    const rawRemaining = exercises.filter((item) => item.id !== exerciseId);
    const { normalizedExercises } = buildBiomechanicalBlocks(
      rawRemaining,
      intervalContainers
    );

    if (
      activeModal?.type === "edit-exercise" &&
      activeModal.exerciseId === exerciseId
    ) {
      setActiveModal(null);
    }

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
    showToastFeedback("success", "Exercício removido da prescrição.");
  }

  // 11. Attach Exercise to another Block (Create Bi-set / Tri-set / Join Tabata)
  async function handleAttachExerciseToBlock(
    sourceExerciseId: string,
    targetBlockKey: string
  ) {
    const nextList = attachExerciseToBlock(
      blocks,
      sourceExerciseId,
      targetBlockKey
    );
    onExercisesChange(nextList);
    setActiveModal(null);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
    showToastFeedback("success", "Agrupamento biomecânico atualizado.");
  }

  // 12. Detach Single Exercise from Block
  async function handleDetachExercise(exerciseId: string) {
    const nextList = detachExerciseFromBlock(exercises, exerciseId);
    onExercisesChange(nextList);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
  }

  // 13. Ungroup Whole Block or Remove Empty Interval Container
  async function handleUngroupBlock(supersetId: string | null) {
    if (!supersetId) return;
    setIntervalContainers((prev) => prev.filter((c) => c.id !== supersetId));
    const nextList = ungroupSupersetBlock(exercises, supersetId);
    onExercisesChange(nextList);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
  }

  // 14. Toggle Block between Force and Interval (Tabata)
  async function handleToggleBlockInterval(blockKey: string) {
    const nextList = toggleBlockIntervalMode(blocks, blockKey);
    onExercisesChange(nextList);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
  }

  // 15. Update Interval Block Variables (Work / Rest / CycleRest / Rounds)
  async function handleUpdateIntervalBlock(
    supersetId: string | null,
    patch: {
      workTime?: number;
      restTime?: number;
      cycleRestTime?: number;
      rounds?: number;
    }
  ) {
    if (!supersetId) return;

    setIntervalContainers((prev) =>
      prev.map((container) =>
        container.id === supersetId ? { ...container, ...patch } : container
      )
    );

    const nextList = updateIntervalBlockVariables(
      exercises,
      supersetId,
      patch
    );
    onExercisesChange(nextList);

    if (!workout) return;
    setIsSavingAsync(true);
    await persistExercisesOrderInSupabase({
      workout,
      orderedExercises: nextList,
    });
    setIsSavingAsync(false);
  }

  // 16. Save Full JSONB Prescription to Supabase
  async function handleSavePrescription(override?: {
    targetAthleteId?: string;
    targetName?: string;
    createNewCopy?: boolean;
  }) {
    const targetAthleteId = (
      override?.targetAthleteId ||
      athleteSelection?.selectedAthleteId ||
      athlete?.id ||
      ""
    ).trim();

    if (!targetAthleteId) {
      showToastFeedback("error", "Selecione um atleta antes de salvar.");
      return false;
    }

    const workoutTitle = (
      override?.targetName ||
      titleDraft ||
      workout?.title ||
      "Microciclo A • Hipertrofia & Força"
    ).trim();

    if (!override?.createNewCopy) {
      setIsSavingPrescription(true);
      onWorkoutTitleChange(workoutTitle);
    }

    try {
      const serializedBlocks = blocks.map((block) => ({
        blockKey: block.blockKey,
        blockNumber: block.blockNumber,
        blockType: block.blockType,
        kind: block.kind,
        kindLabel: block.kindLabel,
        supersetId: block.supersetId,
        workTime: block.workTime,
        restTime: block.restTime,
        cycleRestTime: block.cycleRestTime,
        rounds: block.rounds,
        estimatedTotalSeconds: block.estimatedTotalSeconds,
        restSecondsAtEnd: block.restSecondsAtEnd,
        exercises: block.items.map((item) => ({
          displayCode: item.displayCode,
          isLastInBlock: item.isLastInBlock,
          ...item.exercise,
        })),
        items: block.items.map((item) => ({
          displayCode: item.displayCode,
          isLastInBlock: item.isLastInBlock,
          exercise: item.exercise,
        })),
      }));

      const targetAthleteObj =
        allAthletes.find((a) => a.id === targetAthleteId) ?? athlete;

      const syncPayload = {
        workoutId: override?.createNewCopy ? undefined : workout?.id,
        selectedAthleteId: targetAthleteId,
        name: workoutTitle,
        createNewCopy: Boolean(override?.createNewCopy),
        content: {
          workoutTitle,
          athleteId: targetAthleteId,
          athleteName: targetAthleteObj?.name ?? "",
          blocks: serializedBlocks,
          exercises,
          updatedAt: new Date().toISOString(),
        },
      };

      const targetWorkoutRecord: WorkoutRecord =
        !override?.createNewCopy && workout
          ? workout
          : {
              id:
                typeof crypto !== "undefined" && "randomUUID" in crypto
                  ? crypto.randomUUID()
                  : `wrk-${Date.now()}`,
              athlete_id: targetAthleteId,
              trainer_id: "",
              title: workoutTitle,
              status: "ativo",
              created_at: new Date().toISOString(),
            };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueOfflineWorkoutPrescriptionMutation({
          workout: targetWorkoutRecord,
          payload: syncPayload,
        });
        showToastFeedback(
          "success",
          override?.createNewCopy
            ? `Treino clonado localmente para ${targetAthleteObj?.name ?? "o atleta"} (Modo Offline).`
            : "Treino salvo localmente (Modo Offline). Sincronizará ao reconectar."
        );
        return true;
      }

      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const response = await fetch("/api/workouts/save", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(syncPayload),
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timer));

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
          return false;
        }

        showToastFeedback(
          "success",
          override?.createNewCopy
            ? `Treino clonado como "${workoutTitle}" para ${targetAthleteObj?.name ?? "o atleta"}.`
            : (result.message ?? "Treino salvo com sucesso!")
        );
        return true;
      } catch {
        await enqueueOfflineWorkoutPrescriptionMutation({
          workout: targetWorkoutRecord,
          payload: syncPayload,
        });
        showToastFeedback(
          "success",
          "Sem conexão estável: treino salvo localmente e enfileirado para sincronização."
        );
        return true;
      }
    } catch (err) {
      showToastFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Falha de comunicação ao salvar o treino."
      );
      return false;
    } finally {
      if (!override?.createNewCopy) {
        setIsSavingPrescription(false);
      }
    }
  }

  async function handleConfirmCloneWorkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCloning) return;
    setIsCloning(true);
    const ok = await handleSavePrescription({
      targetAthleteId: cloneTargetAthleteId,
      targetName: cloneWorkoutName.trim() || `${titleDraft} (Cópia)`,
      createNewCopy: true,
    });
    setIsCloning(false);
    if (ok) {
      setActiveModal(null);
    }
  }

  // Modal derived objects
  const editingExercise =
    activeModal?.type === "edit-exercise"
      ? (exercises.find((e) => e.id === activeModal.exerciseId) ?? null)
      : null;

  const editingAnnotated = editingExercise
    ? (annotatedById.get(editingExercise.id) ?? null)
    : null;

  const editingIntervalBlock =
    activeModal?.type === "edit-interval-block"
      ? (blocks.find(
          (b) =>
            b.blockKey === activeModal.blockKey && b.blockType === "interval"
        ) ?? null)
      : null;

  const groupingSourceExercise =
    activeModal?.type === "group-picker"
      ? (exercises.find((e) => e.id === activeModal.sourceExerciseId) ?? null)
      : null;

  if (isLoadingWorkout) {
    return (
      <GlassCard
        variant="gold-accent"
        padding="lg"
        className="flex min-h-[260px] flex-col items-center justify-center"
      >
        <LpsPulse size="md" label="A carregar ficha de treino para edição" />
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toast Feedback */}
      <AnimatePresence>
        {saveFeedback ? (
          <motion.div
            key="mobile-editor-toast"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-24 inset-x-4 z-[120] mx-auto max-w-md"
          >
            <div
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-2xl",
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
              <p className="text-xs font-semibold">{saveFeedback.message}</p>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* 1. Header de Edição: Microciclo Editável + Salvar + Clonar */}
      <GlassCard variant="gold-accent" padding="md" className="space-y-4">
        <div className="space-y-2.5 border-b border-zinc-800/80 pb-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
              Modo Edição • {athlete.name}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
              {isSavingAsync ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-gold" />
                  <span className="text-gold">Gravando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3 text-gold" />
                  <span>RLS Sincronizado</span>
                </>
              )}
            </span>
          </div>

          {isEditingTitle ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                aria-label="Nome do microciclo"
                autoFocus
                className="h-10 flex-1 rounded-xl border border-gold/50 bg-zinc-950 px-3 text-sm font-bold text-zinc-100 focus:border-gold focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const clean =
                    titleDraft.trim() || "Microciclo A • Hipertrofia & Força";
                  setTitleDraft(clean);
                  onWorkoutTitleChange(clean);
                  setIsEditingTitle(false);
                }}
                className="flex h-10 items-center justify-center rounded-xl bg-gold px-3 text-xs font-bold text-zinc-950"
              >
                OK
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 flex-1 truncate text-base font-bold text-zinc-100">
                {titleDraft}
              </h3>
              <button
                type="button"
                onClick={() => setIsEditingTitle(true)}
                aria-label="Alterar nome do microciclo"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-300 hover:border-gold/40 hover:text-gold"
              >
                <Pencil className="h-3 w-3 text-gold" />
                <span>Microciclo</span>
              </button>
            </div>
          )}
        </div>

        {/* Barra de Ações Principais (Paridade Total: Adicionar, Bloco Intervalado, Clonar, Salvar) */}
        <div className="grid grid-cols-2 gap-2">
          <GoldButton
            type="button"
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setNewAttachBlockKey("");
              setActiveModal({ type: "add" });
            }}
            className="h-11 w-full text-xs"
          >
            Adicionar Exercício
          </GoldButton>

          <GoldButton
            type="button"
            variant="secondary"
            icon={<Timer className="h-4 w-4 text-gold" />}
            onClick={handleCreateIntervalBlock}
            className="h-11 w-full text-xs"
          >
            Bloco Intervalado
          </GoldButton>

          <button
            type="button"
            onClick={() => {
              setCloneWorkoutName(`${titleDraft} (Cópia)`);
              setCloneTargetAthleteId(athlete.id);
              setActiveModal({ type: "clone-workout" });
            }}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
          >
            <Copy className="h-3.5 w-3.5 text-gold" />
            <span>Clonar Treino</span>
          </button>

          <button
            type="button"
            disabled={isSavingPrescription}
            onClick={() => void handleSavePrescription()}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-gold/50 bg-gold/15 px-3 text-xs font-bold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95 disabled:opacity-50"
          >
            {isSavingPrescription ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{isSavingPrescription ? "Salvando..." : "Salvar Treino"}</span>
          </button>
        </div>
      </GlassCard>

      {/* 2. Sequência & Agrupamentos Biomecânicos (Reordenação Tátil ↑/↓, Zero Drag & Drop) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gold">
            Sequência ({blocks.length} bloco(s) • {exercises.length} exercício(s))
          </span>
          <span className="text-[11px] text-zinc-500">
            Use ↑ / ↓ para reordenar
          </span>
        </div>

        {blocks.length === 0 ? (
          <GlassCard
            variant="default"
            padding="lg"
            className="flex flex-col items-center justify-center text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
              <Dumbbell className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-bold text-zinc-100">
              Nenhum exercício nesta ficha
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Toque em &quot;Adicionar Exercício&quot; ou &quot;Bloco
              Intervalado&quot; acima para montar o treino de {athlete.name}.
            </p>
          </GlassCard>
        ) : (
          blocks.map((block, blockIndex) => {
            const isIntervalBlock = block.blockType === "interval";
            const isSuperset = block.items.length >= 2 || isIntervalBlock;
            const isCollapsed =
              isSuperset && Boolean(collapsedBlocks[block.blockKey]);
            const isFirstBlock = blockIndex === 0;
            const isLastBlock = blockIndex === blocks.length - 1;

            if (isSuperset) {
              return (
                <div
                  key={block.blockKey}
                  className="rounded-2xl border border-gold/55 bg-zinc-900/85 p-3.5 shadow-gold-sm space-y-3"
                >
                  {/* Container Header + Touch Reorder Arrows */}
                  <div className="flex items-start justify-between gap-2 border-b border-gold/20 pb-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleBlockCollapse(block.blockKey)}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-gold">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 rounded-md bg-gold px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-950">
                          {isIntervalBlock ? (
                            <Timer className="h-3 w-3" />
                          ) : (
                            <Link2 className="h-3 w-3" />
                          )}
                          Bloco #{block.blockNumber} • {block.kindLabel}
                        </span>
                        {isIntervalBlock ? (
                          <p className="mt-1 text-[11px] font-semibold text-zinc-200">
                            {block.workTime}s Ação / {block.restTime}s Pausa •{" "}
                            {block.rounds} Rounds •{" "}
                            <span className="text-gold">
                              Total:{" "}
                              {formatDurationMmSs(block.estimatedTotalSeconds)}
                            </span>
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-zinc-400">
                            Descanso final: {block.restSecondsAtEnd}s
                          </p>
                        )}
                      </div>
                    </button>

                    {/* Touch Reorder Arrows (Block Level) */}
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={isFirstBlock}
                        onClick={() => handleMoveBlock(blockIndex, -1)}
                        aria-label={`Mover Bloco ${block.blockNumber} para cima`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200 active:scale-95 disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4 text-gold" />
                      </button>
                      <button
                        type="button"
                        disabled={isLastBlock}
                        onClick={() => handleMoveBlock(blockIndex, 1)}
                        aria-label={`Mover Bloco ${block.blockNumber} para baixo`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200 active:scale-95 disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4 text-gold" />
                      </button>
                    </div>
                  </div>

                  {/* Block Actions Bar (100% Desktop Parity) */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isIntervalBlock ? (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveModal({
                            type: "edit-interval-block",
                            blockKey: block.blockKey,
                          })
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-2.5 text-[11px] font-bold text-gold active:scale-95"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Configurar Tempos</span>
                      </button>
                    ) : null}

                    {block.items.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleBlockInterval(block.blockKey)
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-200 hover:border-gold/40 hover:text-gold active:scale-95"
                      >
                        <Timer className="h-3.5 w-3.5 text-gold" />
                        <span>
                          {isIntervalBlock
                            ? "Voltar p/ Força"
                            : "Converter p/ Intervalado"}
                        </span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => void handleUngroupBlock(block.supersetId)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-300 hover:border-red-500/40 hover:text-red-300 active:scale-95"
                    >
                      {block.items.length === 0 ? (
                        <Trash2 className="h-3.5 w-3.5 text-red-400" />
                      ) : (
                        <Unlink className="h-3.5 w-3.5 text-gold" />
                      )}
                      <span>
                        {block.items.length === 0
                          ? "Remover Container"
                          : "Desagrupar Bloco"}
                      </span>
                    </button>
                  </div>

                  {/* Collapsible Internal Exercises */}
                  {!isCollapsed ? (
                    <div className="space-y-2.5">
                      {block.items.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-gold/35 bg-zinc-950/60 p-3.5 text-center text-xs text-zinc-400">
                          Container vazio. Adicione exercícios abaixo ou anexe
                          exercícios da lista.
                        </div>
                      ) : (
                        <div className="ml-2 space-y-2 border-l-2 border-gold/60 pl-3">
                          {block.items.map((annotated) => {
                            const {
                              exercise,
                              displayCode,
                              subIndex,
                              isLastInBlock,
                            } = annotated;
                            const isFirstInBlock = subIndex === 0;
                            const isLastItem =
                              subIndex === block.items.length - 1;

                            return (
                              <div
                                key={exercise.id}
                                className="rounded-xl border border-zinc-800 bg-zinc-950/85 p-3 space-y-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveModal({
                                        type: "edit-exercise",
                                        exerciseId: exercise.id,
                                      })
                                    }
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="rounded-md bg-gold/20 px-1.5 py-0.5 text-[11px] font-bold text-gold">
                                        {displayCode}
                                      </span>
                                      <span className="truncate text-sm font-bold text-zinc-100">
                                        {exercise.name}
                                      </span>
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                                      <span className="font-semibold text-gold">
                                        {exercise.loadKg} kg
                                      </span>
                                      {!isIntervalBlock ? (
                                        <>
                                          <span>
                                            {exercise.sets}x{exercise.reps}
                                          </span>
                                          <span>
                                            {isLastInBlock
                                              ? `Descanso ${block.restSecondsAtEnd}s`
                                              : "0s transição"}
                                          </span>
                                        </>
                                      ) : (
                                        <span>
                                          {block.workTime}s ação /{" "}
                                          {block.restTime}s pausa
                                        </span>
                                      )}
                                      {exercise.videoId ? (
                                        <span className="inline-flex items-center gap-0.5 text-gold">
                                          <Video className="h-3 w-3" />
                                          Vídeo
                                        </span>
                                      ) : null}
                                    </div>
                                  </button>

                                  {/* Internal Touch Reorder Arrows */}
                                  {block.items.length > 1 ? (
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isFirstInBlock}
                                        onClick={() =>
                                          void handleSwapInsideBlock(
                                            block.blockKey,
                                            subIndex,
                                            subIndex - 1
                                          )
                                        }
                                        aria-label={`Subir ${exercise.name} no bloco`}
                                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 disabled:opacity-30"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5 text-gold" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isLastItem}
                                        onClick={() =>
                                          void handleSwapInsideBlock(
                                            block.blockKey,
                                            subIndex,
                                            subIndex + 1
                                          )
                                        }
                                        aria-label={`Descer ${exercise.name} no bloco`}
                                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 disabled:opacity-30"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5 text-gold" />
                                      </button>
                                    </div>
                                  ) : null}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/70 pt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveModal({
                                        type: "edit-exercise",
                                        exerciseId: exercise.id,
                                      })
                                    }
                                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2 text-[11px] font-bold text-gold"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    <span>Editar / YouTube</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDetachExercise(exercise.id)
                                    }
                                    title="Soltar exercício do bloco"
                                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-300"
                                  >
                                    <Unlink className="h-3 w-3 text-gold" />
                                    <span>Soltar</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRemoveExercise(exercise.id)
                                    }
                                    aria-label={`Remover ${exercise.name}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-900/50 bg-red-950/30 text-red-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Quick-Add inside Interval Block */}
                      {isIntervalBlock ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleAddExerciseToIntervalBlock(
                              block.blockKey,
                              block.supersetId,
                              block.workTime,
                              block.restTime,
                              block.cycleRestTime,
                              block.rounds
                            );
                          }}
                          className="flex items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={intervalBlockDrafts[block.blockKey] ?? ""}
                            onChange={(e) =>
                              setIntervalBlockDrafts((prev) => ({
                                ...prev,
                                [block.blockKey]: e.target.value,
                              }))
                            }
                            placeholder="Adicionar movimento neste bloco..."
                            className="h-10 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-gold focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={
                              !(
                                intervalBlockDrafts[block.blockKey] ?? ""
                              ).trim()
                            }
                            className="flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl bg-gold px-3 text-xs font-bold text-zinc-950 disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Add</span>
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            }

            // Single Loose Exercise Card (Fixed, Non-Collapsible, Touch ↑/↓ Reorder)
            const singleItem = block.items[0];
            const exercise = singleItem.exercise;

            return (
              <div
                key={block.blockKey}
                className="rounded-2xl border border-zinc-800/90 bg-zinc-900/75 p-3.5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveModal({
                        type: "edit-exercise",
                        exerciseId: exercise.id,
                      })
                    }
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 min-w-[24px] items-center justify-center rounded-md border border-gold/40 bg-gold/10 px-1.5 text-[11px] font-bold text-gold">
                        {singleItem.displayCode}
                      </span>
                      <h4 className="truncate text-sm font-bold text-zinc-100">
                        {exercise.name}
                      </h4>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {exercise.muscleGroup} • Cadência {exercise.cadence} • RPE{" "}
                      {exercise.rpeTarget}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 font-bold text-gold">
                        {exercise.loadKg} kg
                      </span>
                      <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-semibold text-zinc-200">
                        {exercise.sets} x {exercise.reps}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                        <Clock className="h-3 w-3 text-gold" />
                        {exercise.restSeconds}s
                      </span>
                      {exercise.videoId ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-gold/30 bg-zinc-950 px-2 py-0.5 text-[11px] font-semibold text-gold">
                          <Video className="h-3 w-3" />
                          YouTube
                        </span>
                      ) : null}
                    </div>
                  </button>

                  {/* Touch Reorder Arrows (↑ / ↓) */}
                  <div className="flex shrink-0 flex-col gap-1">
                    <button
                      type="button"
                      disabled={isFirstBlock}
                      onClick={() => handleMoveBlock(blockIndex, -1)}
                      aria-label={`Subir ${exercise.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200 active:scale-95 disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4 text-gold" />
                    </button>
                    <button
                      type="button"
                      disabled={isLastBlock}
                      onClick={() => handleMoveBlock(blockIndex, 1)}
                      aria-label={`Descer ${exercise.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200 active:scale-95 disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4 text-gold" />
                    </button>
                  </div>
                </div>

                {/* Card Action Bar (100% Desktop Feature Parity) */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveModal({
                        type: "edit-exercise",
                        exerciseId: exercise.id,
                      })
                    }
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-gold/45 bg-gold/15 px-3 text-xs font-bold text-gold active:scale-95"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Editar & Mídia</span>
                  </button>

                  {blocks.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveModal({
                          type: "group-picker",
                          sourceExerciseId: exercise.id,
                        })
                      }
                      className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-semibold text-zinc-200 hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Link2 className="h-3.5 w-3.5 text-gold" />
                      <span>Bi-set</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void handleDuplicateExercise(exercise)}
                    title="Duplicar exercício"
                    aria-label={`Duplicar ${exercise.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-gold/40 hover:text-gold active:scale-95"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRemoveExercise(exercise.id)}
                    title="Remover exercício"
                    aria-label={`Remover ${exercise.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-red-900/50 bg-red-950/35 text-red-400 hover:bg-red-950/70 active:scale-95"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Save Bar */}
      <GlassCard variant="default" padding="md" className="space-y-3">
        <p className="text-xs text-zinc-400">
          Prescrição vinculada a{" "}
          <strong className="text-zinc-100">{athlete.name}</strong> •{" "}
          {exercises.length} exercício(s).
        </p>
        <GoldButton
          type="button"
          variant="primary"
          size="fat-finger"
          disabled={isSavingPrescription}
          onClick={() => void handleSavePrescription()}
          icon={
            isSavingPrescription ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )
          }
          className="w-full"
        >
          {isSavingPrescription ? "Salvando Prescrição..." : "Salvar Prescrição"}
        </GoldButton>
      </GlassCard>

      {/* =====================================================================
       * FULL-SCREEN MODALS (100% VIEWPORT — ZERO SIDEBARS)
       * ===================================================================== */}
      <AnimatePresence>
        {activeModal ? (
          <motion.div
            key={`mobile-fullscreen-modal-${activeModal.type}`}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.2 }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[95] flex h-[100dvh] w-screen flex-col bg-zinc-950"
          >
            {/* Full-screen Modal Sticky Top Bar */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/95 px-4 py-3.5 backdrop-blur-xl">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                  {activeModal.type === "add" && "Novo Exercício"}
                  {activeModal.type === "edit-exercise" &&
                    "Editor Completo & Mídia YouTube"}
                  {activeModal.type === "edit-interval-block" &&
                    "Engrenagem de Tempo • Tabata"}
                  {activeModal.type === "group-picker" &&
                    "Agrupamento Biomecânico"}
                  {activeModal.type === "clone-workout" && "Clonar Prescrição"}
                </span>
                <h2 className="truncate text-base font-bold text-zinc-100">
                  {activeModal.type === "add" && "Adicionar à Ficha"}
                  {activeModal.type === "edit-exercise" &&
                    (editingExercise?.name ?? "Editar Exercício")}
                  {activeModal.type === "edit-interval-block" &&
                    (editingIntervalBlock
                      ? `Bloco #${editingIntervalBlock.blockNumber} (${editingIntervalBlock.kindLabel})`
                      : "Bloco Intervalado")}
                  {activeModal.type === "group-picker" &&
                    (groupingSourceExercise?.name ?? "Criar Bi-set / Bloco")}
                  {activeModal.type === "clone-workout" &&
                    "Duplicar Treino Completo"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Fechar modal"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-gold/40 hover:text-gold"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Full-screen Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 py-5 pb-10">
              <div className="mx-auto max-w-2xl space-y-6">
                {/* MODAL 1: ADD EXERCISE */}
                {activeModal.type === "add" ? (
                  <>
                    {/* Quick Base Templates */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-gold">
                          Biblioteca Rápida (1 Toque)
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          Toque para inserir
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {BASE_EXERCISE_TEMPLATES.map((template) => (
                          <div
                            key={template.name}
                            className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-zinc-100">
                                {template.name}
                              </p>
                              <p className="text-[11px] text-zinc-400">
                                {template.muscleGroup} • {template.sets}x
                                {template.reps} • {template.loadKg}kg
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleAddTemplate(template, false)
                                }
                                className="flex h-9 items-center gap-1 rounded-lg bg-gold px-2.5 text-xs font-bold text-zinc-950 active:scale-95"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleAddTemplate(template, true)
                                }
                                title="Adicionar e abrir YouTube"
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-gold/40 bg-zinc-950 text-gold active:scale-95"
                              >
                                <Video className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Custom Exercise Form */}
                    <form
                      onSubmit={(e) => void handleSubmitNewExercise(e, false)}
                      className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold">
                        <Sparkles className="h-3.5 w-3.5" />
                        Exercício Personalizado
                      </span>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="mob-new-ex-name"
                          className="text-xs font-semibold text-zinc-400"
                        >
                          Nome do Exercício
                        </label>
                        <input
                          id="mob-new-ex-name"
                          type="text"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Ex: Puxada Alta Articulada"
                          required
                          className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-gold focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-muscle"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Grupo Muscular
                          </label>
                          <input
                            id="mob-new-ex-muscle"
                            type="text"
                            value={newMuscleGroup}
                            onChange={(e) => setNewMuscleGroup(e.target.value)}
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-reps"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Repetições
                          </label>
                          <input
                            id="mob-new-ex-reps"
                            type="text"
                            value={newReps}
                            onChange={(e) => setNewReps(e.target.value)}
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-sets"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Séries
                          </label>
                          <input
                            id="mob-new-ex-sets"
                            type="number"
                            min={1}
                            max={12}
                            value={newSets}
                            onChange={(e) =>
                              setNewSets(Math.max(1, Number(e.target.value) || 1))
                            }
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-load"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Carga (kg)
                          </label>
                          <input
                            id="mob-new-ex-load"
                            type="number"
                            min={0}
                            step={0.5}
                            value={newLoadKg}
                            onChange={(e) =>
                              setNewLoadKg(
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-rest"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Descanso (s)
                          </label>
                          <input
                            id="mob-new-ex-rest"
                            type="number"
                            min={0}
                            step={5}
                            value={newRestSeconds}
                            onChange={(e) =>
                              setNewRestSeconds(
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-cadence"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Cadência
                          </label>
                          <input
                            id="mob-new-ex-cadence"
                            type="text"
                            value={newCadence}
                            onChange={(e) => setNewCadence(e.target.value)}
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-rpe"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            RPE Alvo
                          </label>
                          <input
                            id="mob-new-ex-rpe"
                            type="number"
                            min={1}
                            max={10}
                            step={0.5}
                            value={newRpeTarget}
                            onChange={(e) =>
                              setNewRpeTarget(
                                Math.min(
                                  10,
                                  Math.max(1, Number(e.target.value) || 8)
                                )
                              )
                            }
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-bold text-zinc-100 focus:border-gold focus:outline-none"
                          />
                        </div>
                      </div>

                      {blocks.length > 0 ? (
                        <div className="space-y-1.5">
                          <label
                            htmlFor="mob-new-ex-attach"
                            className="text-xs font-semibold text-zinc-400"
                          >
                            Agrupar com Bloco Existente (Opcional — Bi-set /
                            Tabata)
                          </label>
                          <select
                            id="mob-new-ex-attach"
                            value={newAttachBlockKey}
                            onChange={(e) =>
                              setNewAttachBlockKey(e.target.value)
                            }
                            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-200 focus:border-gold focus:outline-none"
                          >
                            <option value="">
                              Adicionar como exercício isolado
                            </option>
                            {blocks.map((b) => (
                              <option key={b.blockKey} value={b.blockKey}>
                                Bloco #{b.blockNumber} ({b.kindLabel}) —{" "}
                                {b.items
                                  .map((i) => i.exercise.name)
                                  .join(" + ") || "Container Vazio"}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-2 pt-2">
                        <GoldButton
                          type="submit"
                          variant="primary"
                          size="fat-finger"
                          disabled={!newName.trim()}
                          icon={<Plus className="h-4 w-4" />}
                          className="w-full"
                        >
                          Adicionar Exercício à Ficha
                        </GoldButton>

                        <button
                          type="button"
                          disabled={!newName.trim()}
                          onClick={(e) => {
                            const form = e.currentTarget.form;
                            if (form) {
                              void handleSubmitNewExercise(
                                {
                                  preventDefault: () => {},
                                } as FormEvent<HTMLFormElement>,
                                true
                              );
                            }
                          }}
                          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-gold/40 bg-gold/10 text-xs font-bold text-gold disabled:opacity-40"
                        >
                          <Video className="h-4 w-4" />
                          <span>Adicionar e Abrir Inspetor do YouTube</span>
                        </button>
                      </div>
                    </form>
                  </>
                ) : null}

                {/* MODAL 2: EDIT EXERCISE + YOUTUBE MEDIA INSPECTOR (FULL-SCREEN 100%) */}
                {activeModal.type === "edit-exercise" &&
                editingExercise &&
                editingAnnotated ? (
                  <>
                    {/* Identity Fields (Name & Muscle Group) */}
                    <div className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor="mob-edit-name"
                          className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                        >
                          Nome do Exercício
                        </label>
                        <input
                          id="mob-edit-name"
                          type="text"
                          value={editingExercise.name}
                          onChange={(e) =>
                            handleUpdateExerciseById(editingExercise.id, {
                              name: e.target.value,
                            })
                          }
                          className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="mob-edit-muscle"
                          className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                        >
                          Grupo Muscular
                        </label>
                        <input
                          id="mob-edit-muscle"
                          type="text"
                          value={editingExercise.muscleGroup}
                          onChange={(e) =>
                            handleUpdateExerciseById(editingExercise.id, {
                              muscleGroup: e.target.value,
                            })
                          }
                          className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-200 focus:border-gold focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Context-Aware Variables */}
                    {editingAnnotated.block.blockType === "interval" ? (
                      <div className="space-y-3 rounded-2xl border border-gold/40 bg-zinc-900/70 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-gold">
                            Movimento de Bloco Intervalado
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveModal({
                                type: "edit-interval-block",
                                blockKey: editingAnnotated.block.blockKey,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-gold/40 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-bold text-gold"
                          >
                            <Timer className="h-3.5 w-3.5" />
                            <span>Editar Tempos</span>
                          </button>
                        </div>

                        {/* Load Control */}
                        <div className="space-y-2.5 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase text-zinc-400">
                              Carga Prescrita (kg)
                            </span>
                            <span className="text-base font-bold text-gold">
                              {editingExercise.loadKg} kg
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    editingExercise.loadKg - 5
                                  ),
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-200"
                            >
                              -5
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    editingExercise.loadKg - 2.5
                                  ),
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-200"
                            >
                              -2.5
                            </button>
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              value={editingExercise.loadKg}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    Number(e.target.value) || 0
                                  ),
                                })
                              }
                              className="h-10 w-20 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: editingExercise.loadKg + 2.5,
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                            >
                              +2.5
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: editingExercise.loadKg + 5,
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                            >
                              +5
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Load (kg) */}
                        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Carga Prescrita (kg)
                            </span>
                            <span className="text-base font-bold text-gold">
                              {editingExercise.loadKg} kg
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    editingExercise.loadKg - 5
                                  ),
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-200"
                            >
                              -5
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    editingExercise.loadKg - 2.5
                                  ),
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-200"
                            >
                              -2.5
                            </button>
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              value={editingExercise.loadKg}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: Math.max(
                                    0,
                                    Number(e.target.value) || 0
                                  ),
                                })
                              }
                              className="h-10 w-20 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: editingExercise.loadKg + 2.5,
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                            >
                              +2.5
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  loadKg: editingExercise.loadKg + 5,
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                            >
                              +5
                            </button>
                          </div>
                        </div>

                        {/* Sets */}
                        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Volume de Séries
                            </span>
                            <span className="text-base font-bold text-zinc-100">
                              {editingExercise.sets} séries
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <GoldButton
                              type="button"
                              variant="secondary"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  sets: Math.max(1, editingExercise.sets - 1),
                                })
                              }
                              icon={<Minus className="h-4 w-4" />}
                              className="h-11 flex-1"
                            >
                              1 Série
                            </GoldButton>
                            <div className="flex h-11 w-14 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-base font-bold text-gold">
                              {editingExercise.sets}
                            </div>
                            <GoldButton
                              type="button"
                              variant="primary"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  sets: Math.min(12, editingExercise.sets + 1),
                                })
                              }
                              icon={<Plus className="h-4 w-4" />}
                              className="h-11 flex-1"
                            >
                              1 Série
                            </GoldButton>
                          </div>
                        </div>

                        {/* Reps */}
                        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Faixa de Repetições
                            </span>
                            <input
                              type="text"
                              value={editingExercise.reps}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  reps: e.target.value,
                                })
                              }
                              className="h-9 w-24 rounded-lg border border-gold/40 bg-zinc-950 px-2 text-center text-xs font-bold text-gold focus:outline-none"
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {REPS_PRESETS.map((preset) => {
                              const active = editingExercise.reps === preset;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateExerciseById(
                                      editingExercise.id,
                                      { reps: preset }
                                    )
                                  }
                                  className={cn(
                                    "h-10 rounded-xl border text-xs font-bold transition-all",
                                    active
                                      ? "border-gold bg-gold text-zinc-950"
                                      : "border-zinc-800 bg-zinc-950 text-zinc-300"
                                  )}
                                >
                                  {preset}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Rest Time */}
                        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Tempo de Descanso (s)
                            </span>
                            <span className="text-sm font-bold text-gold">
                              {editingExercise.restSeconds} segundos
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-2">
                            {REST_PRESETS.map((seconds) => {
                              const active =
                                editingExercise.restSeconds === seconds;
                              return (
                                <button
                                  key={seconds}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateExerciseById(
                                      editingExercise.id,
                                      { restSeconds: seconds }
                                    )
                                  }
                                  className={cn(
                                    "h-10 rounded-xl border text-xs font-bold",
                                    active
                                      ? "border-gold bg-gold text-zinc-950"
                                      : "border-zinc-800 bg-zinc-950 text-zinc-300"
                                  )}
                                >
                                  {seconds}s
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  restSeconds: Math.max(
                                    0,
                                    editingExercise.restSeconds - 15
                                  ),
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-300"
                            >
                              -15s
                            </button>
                            <input
                              type="number"
                              min={0}
                              step={5}
                              value={editingExercise.restSeconds}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  restSeconds: Math.max(
                                    0,
                                    Number(e.target.value) || 0
                                  ),
                                })
                              }
                              className="h-10 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  restSeconds: editingExercise.restSeconds + 15,
                                })
                              }
                              className="flex h-10 flex-1 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                            >
                              +15s
                            </button>
                          </div>
                        </div>

                        {/* Cadence & RPE */}
                        <div className="grid grid-cols-2 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                          <div className="space-y-1">
                            <label
                              htmlFor="mob-edit-cadence"
                              className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                            >
                              Cadência
                            </label>
                            <input
                              id="mob-edit-cadence"
                              type="text"
                              value={editingExercise.cadence}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  cadence: e.target.value,
                                })
                              }
                              className="h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-semibold text-zinc-100 focus:border-gold focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor="mob-edit-rpe"
                              className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                            >
                              RPE Alvo
                            </label>
                            <input
                              id="mob-edit-rpe"
                              type="number"
                              min={1}
                              max={10}
                              step={0.5}
                              value={editingExercise.rpeTarget}
                              onChange={(e) =>
                                handleUpdateExerciseById(editingExercise.id, {
                                  rpeTarget: Math.min(
                                    10,
                                    Math.max(1, Number(e.target.value) || 8)
                                  ),
                                })
                              }
                              className="h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* YouTube & Offline Media Inspector INSIDE Fullscreen Modal */}
                    <ExecutionMediaInspector
                      exercise={editingExercise}
                      onUpdateMedia={(patch) =>
                        handleUpdateExerciseById(editingExercise.id, patch)
                      }
                    />

                    {/* Danger Action + Done */}
                    <div className="flex flex-col gap-2.5 border-t border-zinc-800 pt-4 sm:flex-row">
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveExercise(editingExercise.id)
                        }
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 text-xs font-bold text-red-300"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Excluir Exercício</span>
                      </button>

                      <GoldButton
                        type="button"
                        variant="primary"
                        onClick={() => setActiveModal(null)}
                        icon={<CheckCircle2 className="h-4 w-4" />}
                        className="h-11 flex-1"
                      >
                        Concluir Edição
                      </GoldButton>
                    </div>
                  </>
                ) : null}

                {/* MODAL 3: EDIT INTERVAL BLOCK (TABATA) TIMING */}
                {activeModal.type === "edit-interval-block" &&
                editingIntervalBlock ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between rounded-2xl border border-gold/40 bg-gold/10 p-4">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gold">
                          Tempo Total Estimado
                        </p>
                        <p className="text-xs text-zinc-300">
                          {editingIntervalBlock.workTime}s Ação /{" "}
                          {editingIntervalBlock.restTime}s Pausa •{" "}
                          {editingIntervalBlock.rounds} Rounds
                        </p>
                      </div>
                      <span className="text-2xl font-extrabold text-gold">
                        {formatDurationMmSs(
                          editingIntervalBlock.estimatedTotalSeconds
                        )}
                      </span>
                    </div>

                    {/* Work Time */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="uppercase text-zinc-400">
                          Tempo de Ação (Work)
                        </span>
                        <span className="text-gold">
                          {editingIntervalBlock.workTime}s
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                workTime: Math.max(
                                  5,
                                  editingIntervalBlock.workTime - 5
                                ),
                              }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-200"
                        >
                          -5s
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={editingIntervalBlock.workTime}
                          onChange={(e) =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                workTime: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              }
                            )
                          }
                          className="h-11 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              { workTime: editingIntervalBlock.workTime + 5 }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                        >
                          +5s
                        </button>
                      </div>
                    </div>

                    {/* Rest Time */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="uppercase text-zinc-400">
                          Tempo de Pausa (Rest)
                        </span>
                        <span className="text-gold">
                          {editingIntervalBlock.restTime}s
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                restTime: Math.max(
                                  0,
                                  editingIntervalBlock.restTime - 5
                                ),
                              }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-200"
                        >
                          -5s
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={editingIntervalBlock.restTime}
                          onChange={(e) =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                restTime: Math.max(
                                  0,
                                  Number(e.target.value) || 0
                                ),
                              }
                            )
                          }
                          className="h-11 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              { restTime: editingIntervalBlock.restTime + 5 }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                        >
                          +5s
                        </button>
                      </div>
                    </div>

                    {/* Cycle Rest Time */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="uppercase text-zinc-400">
                          Descanso entre Ciclos
                        </span>
                        <span className="text-gold">
                          {editingIntervalBlock.cycleRestTime}s
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                cycleRestTime: Math.max(
                                  0,
                                  editingIntervalBlock.cycleRestTime - 10
                                ),
                              }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-200"
                        >
                          -10s
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={editingIntervalBlock.cycleRestTime}
                          onChange={(e) =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                cycleRestTime: Math.max(
                                  0,
                                  Number(e.target.value) || 0
                                ),
                              }
                            )
                          }
                          className="h-11 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                cycleRestTime:
                                  editingIntervalBlock.cycleRestTime + 10,
                              }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                        >
                          +10s
                        </button>
                      </div>
                    </div>

                    {/* Rounds */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="uppercase text-zinc-400">
                          Número de Ciclos (Rounds)
                        </span>
                        <span className="text-gold">
                          {editingIntervalBlock.rounds} Rounds
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                rounds: Math.max(
                                  1,
                                  editingIntervalBlock.rounds - 1
                                ),
                              }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-200"
                        >
                          -1 Round
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={editingIntervalBlock.rounds}
                          onChange={(e) =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              {
                                rounds: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              }
                            )
                          }
                          className="h-11 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateIntervalBlock(
                              editingIntervalBlock.supersetId,
                              { rounds: editingIntervalBlock.rounds + 1 }
                            )
                          }
                          className="h-11 flex-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-bold text-gold"
                        >
                          +1 Round
                        </button>
                      </div>
                    </div>

                    <GoldButton
                      type="button"
                      variant="primary"
                      size="fat-finger"
                      onClick={() => setActiveModal(null)}
                      icon={<CheckCircle2 className="h-4 w-4" />}
                      className="w-full"
                    >
                      Aplicar Tempos do Bloco
                    </GoldButton>
                  </div>
                ) : null}

                {/* MODAL 4: GROUP PICKER (CREATE BI-SET / TRI-SET / ATTACH TO TABATA) */}
                {activeModal.type === "group-picker" &&
                groupingSourceExercise ? (
                  <div className="space-y-3">
                    <p className="text-xs text-zinc-400">
                      Escolha o bloco de destino para anexar{" "}
                      <strong className="text-zinc-100">
                        {groupingSourceExercise.name}
                      </strong>
                      :
                    </p>

                    <div className="space-y-2">
                      {blocks
                        .filter(
                          (targetBlock) =>
                            !targetBlock.items.some(
                              (i) => i.exercise.id === groupingSourceExercise.id
                            )
                        )
                        .map((targetBlock) => {
                          const nextKind = getNextBlockKindLabel(
                            targetBlock.items.length,
                            targetBlock.blockType
                          );
                          const preview =
                            targetBlock.items.length > 0
                              ? targetBlock.items
                                  .map((i) => i.exercise.name)
                                  .join(" + ")
                              : "Container Intervalado Vazio";

                          return (
                            <button
                              key={targetBlock.blockKey}
                              type="button"
                              onClick={() =>
                                void handleAttachExerciseToBlock(
                                  groupingSourceExercise.id,
                                  targetBlock.blockKey
                                )
                              }
                              className="flex w-full items-start justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-left transition-colors hover:border-gold/50 hover:bg-gold/10 active:scale-[0.99]"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <CornerDownRight className="h-4 w-4 text-gold" />
                                  <span className="text-sm font-bold text-zinc-100">
                                    Bloco #{targetBlock.blockNumber}
                                  </span>
                                  <span className="rounded-md bg-gold/20 px-2 py-0.5 text-[10px] font-bold uppercase text-gold">
                                    Formar {nextKind}
                                  </span>
                                </div>
                                <p className="mt-1 pl-6 text-xs text-zinc-400">
                                  {preview}
                                </p>
                              </div>
                              <Zap className="h-4 w-4 shrink-0 text-gold" />
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ) : null}

                {/* MODAL 5: CLONE WORKOUT */}
                {activeModal.type === "clone-workout" ? (
                  <form
                    onSubmit={(e) => void handleConfirmCloneWorkout(e)}
                    className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
                  >
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Clona todos os {exercises.length} exercício(s), blocos e
                      tempos intervalados deste treino como uma nova prescrição
                      no Supabase.
                    </p>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="mob-clone-name"
                        className="text-xs font-semibold text-zinc-400"
                      >
                        Nome do Treino Clonado
                      </label>
                      <input
                        id="mob-clone-name"
                        type="text"
                        value={cloneWorkoutName}
                        onChange={(e) => setCloneWorkoutName(e.target.value)}
                        required
                        className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="mob-clone-athlete"
                        className="text-xs font-semibold text-zinc-400"
                      >
                        Atleta de Destino
                      </label>
                      <select
                        id="mob-clone-athlete"
                        value={cloneTargetAthleteId}
                        onChange={(e) =>
                          setCloneTargetAthleteId(e.target.value)
                        }
                        className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-gold focus:outline-none"
                      >
                        {(allAthletes.length > 0 ? allAthletes : [athlete]).map(
                          (item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                              {item.id === athlete.id ? " (Atual)" : ""}
                            </option>
                          )
                        )}
                      </select>
                    </div>

                    <GoldButton
                      type="submit"
                      variant="primary"
                      size="fat-finger"
                      isLoading={isCloning}
                      loadingLabel="Clonando prescrição..."
                      icon={<Copy className="h-4 w-4" />}
                      className="w-full"
                    >
                      Confirmar Clonagem do Treino
                    </GoldButton>
                  </form>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
