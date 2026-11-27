"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AnimatePresence,
  DragControls,
  Reorder,
  motion,
  motionValue,
  type MotionValue,
  type PanInfo,
} from "framer-motion";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
  formatDurationMmSs,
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
import { enqueueOfflineWorkoutPrescriptionMutation } from "@/lib/dexie";
import type {
  AthleteRecord,
  ExercisePrescription,
  IntervalBlockConfig,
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

// Auto-Scroll Sensor Parameters for Drag & Drop near Viewport / Container Edges
const AUTO_SCROLL_EDGE_THRESHOLD_PX = 110;
const AUTO_SCROLL_MIN_SPEED_PX = 2.5;
const AUTO_SCROLL_MAX_SPEED_PX = 18;

function calculateEdgeAutoScrollDelta(
  clientY: number,
  topBoundary: number,
  bottomBoundary: number
): number {
  const topThreshold = topBoundary + AUTO_SCROLL_EDGE_THRESHOLD_PX;
  const bottomThreshold = bottomBoundary - AUTO_SCROLL_EDGE_THRESHOLD_PX;

  if (clientY < topThreshold) {
    const distanceInsideZone = Math.max(0, clientY - topBoundary);
    const intensity = Math.min(
      1,
      Math.max(
        0,
        (AUTO_SCROLL_EDGE_THRESHOLD_PX - distanceInsideZone) /
          AUTO_SCROLL_EDGE_THRESHOLD_PX
      )
    );
    const speed =
      AUTO_SCROLL_MIN_SPEED_PX +
      (AUTO_SCROLL_MAX_SPEED_PX - AUTO_SCROLL_MIN_SPEED_PX) *
        (intensity * intensity);
    return -speed;
  }

  if (clientY > bottomThreshold) {
    const distanceInsideZone = Math.max(0, bottomBoundary - clientY);
    const intensity = Math.min(
      1,
      Math.max(
        0,
        (AUTO_SCROLL_EDGE_THRESHOLD_PX - distanceInsideZone) /
          AUTO_SCROLL_EDGE_THRESHOLD_PX
      )
    );
    const speed =
      AUTO_SCROLL_MIN_SPEED_PX +
      (AUTO_SCROLL_MAX_SPEED_PX - AUTO_SCROLL_MIN_SPEED_PX) *
        (intensity * intensity);
    return speed;
  }

  return 0;
}

function findScrollableContainer(
  startElement: HTMLElement | null
): HTMLElement | null {
  if (typeof window === "undefined" || !startElement) return null;
  let current: HTMLElement | null = startElement.parentElement;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      current.scrollHeight > current.clientHeight + 2
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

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
  const [selectedBlockKey, setSelectedBlockKey] = useState<string | null>(null);
  const [intervalContainers, setIntervalContainers] = useState<
    IntervalBlockConfig[]
  >([]);
  const [inlineExerciseInputs, setInlineExerciseInputs] = useState<
    Record<string, string>
  >({});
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

  // Collapsible / Accordion State for Containers (Strength Blocks, Bi-sets, Tabata/Circuits)
  const [collapsedBlocks, setCollapsedBlocks] = useState<
    Record<string, boolean>
  >({});

  // Free Drag-and-Drop Attachment & Sortable State
  const [isDraggingAnyBlock, setIsDraggingAnyBlock] = useState<boolean>(false);
  const [draggingBlockKey, setDraggingBlockKey] = useState<string | null>(null);
  const [draggingLooseExerciseId, setDraggingLooseExerciseId] = useState<
    string | null
  >(null);
  const [draggingInternalExerciseId, setDraggingInternalExerciseId] = useState<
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
  const draggingSourceBlockKeyRef = useRef<string | null>(null);
  const dropTargetBlockKeyRef = useRef<string | null>(null);
  const isDraggingBlockRef = useRef<boolean>(false);
  const dragPointerViewportPointRef = useRef<{ x: number; y: number } | null>(
    null
  );
  const dragGrabAnchorRef = useRef<{
    blockKey: string;
    grabOffsetTop: number;
    grabOffsetBottom: number;
    itemHeight: number;
    startPageX: number;
  } | null>(null);
  const blockMotionValuesRef = useRef<
    Map<string, { x: MotionValue<number>; y: MotionValue<number> }>
  >(new Map());
  const blockDragControlsRef = useRef<Map<string, DragControls>>(new Map());
  const blockItemElementRefs = useRef<Map<string, HTMLElement>>(new Map());
  const blockSortableWrapperRefs = useRef<Map<string, HTMLDivElement>>(
    new Map()
  );
  const pendingBlockFlipTopsRef = useRef<Map<string, number>>(new Map());
  const lastBlockReorderAtRef = useRef<number>(0);

  // Internal Exercise Sortable Refs (for reordering exercises inside a Block)
  const draggingInternalExerciseRef = useRef<{
    blockKey: string;
    exerciseId: string;
    grabOffsetTop: number;
    grabOffsetBottom: number;
    itemHeight: number;
    startPageX: number;
  } | null>(null);
  const internalExerciseMotionValuesRef = useRef<
    Map<string, { x: MotionValue<number>; y: MotionValue<number> }>
  >(new Map());
  const internalExerciseDragControlsRef = useRef<Map<string, DragControls>>(
    new Map()
  );
  const internalExerciseElementRefs = useRef<Map<string, HTMLElement>>(
    new Map()
  );
  const internalSortableWrapperRefs = useRef<Map<string, HTMLDivElement>>(
    new Map()
  );
  const pendingInternalFlipTopsRef = useRef<Map<string, number>>(new Map());
  const blockInternalSpineRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastInternalReorderAtRef = useRef<number>(0);

  const autoScrollRafRef = useRef<number | null>(null);
  const scrollAnchorElementRef = useRef<HTMLElement | null>(null);
  const sequenceBoundaryRef = useRef<HTMLDivElement | null>(null);
  const supersetContainerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const blockDropZoneRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastWorkoutIdRef = useRef<string | undefined>(workout?.id);

  const structureTimeoutRef = useRef<number | null>(null);
  const variableTimeoutRef = useRef<number | null>(null);

  function toggleBlockCollapsed(blockKey: string) {
    setCollapsedBlocks((prev) => ({
      ...prev,
      [blockKey]: !prev[blockKey],
    }));
  }

  // Hydrate intervalContainers when workout changes or exercises with interval supersetId exist
  useEffect(() => {
    if (lastWorkoutIdRef.current !== workout?.id) {
      lastWorkoutIdRef.current = workout?.id;
      const hydrated: IntervalBlockConfig[] = [];
      const seen = new Set<string>();
      for (const ex of exercises) {
        if (
          ex.supersetId &&
          (ex.blockType === "interval" ||
            ex.supersetId.startsWith("interval-")) &&
          !seen.has(ex.supersetId)
        ) {
          seen.add(ex.supersetId);
          hydrated.push({
            id: ex.supersetId,
            workTime: ex.workTime ?? 45,
            restTime: ex.restTime ?? 10,
            cycleRestTime: ex.cycleRestTime ?? 30,
            rounds: ex.rounds ?? 3,
          });
        }
      }
      setIntervalContainers(hydrated);
      setSelectedBlockKey(null);
      setCollapsedBlocks({});
      return;
    }

    setIntervalContainers((prev) => {
      const nextMap = new Map<string, IntervalBlockConfig>();
      for (const cfg of prev) {
        nextMap.set(cfg.id, cfg);
      }
      for (const ex of exercises) {
        if (
          ex.supersetId &&
          (ex.blockType === "interval" || ex.supersetId.startsWith("interval-"))
        ) {
          if (!nextMap.has(ex.supersetId)) {
            nextMap.set(ex.supersetId, {
              id: ex.supersetId,
              workTime: ex.workTime ?? 45,
              restTime: ex.restTime ?? 10,
              cycleRestTime: ex.cycleRestTime ?? 30,
              rounds: ex.rounds ?? 3,
            });
          }
        }
      }
      return Array.from(nextMap.values());
    });
  }, [workout?.id, exercises]);

  const { blocks } = useMemo(
    () => buildBiomechanicalBlocks(exercises, intervalContainers),
    [exercises, intervalContainers]
  );
  const blocksRef = useRef<ExerciseBlock[]>(blocks);
  blocksRef.current = blocks;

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

  const selectedIntervalBlock = useMemo(() => {
    if (!selectedBlockKey) return null;
    return (
      blocks.find(
        (b) => b.blockKey === selectedBlockKey && b.blockType === "interval"
      ) ?? null
    );
  }, [blocks, selectedBlockKey]);

  const selectedAnnotated = useMemo(() => {
    for (const block of blocks) {
      for (const item of block.items) {
        if (item.exercise.id === selectedExerciseId) {
          return { item, block };
        }
      }
    }
    for (const block of blocks) {
      if (block.items[0]) {
        return { item: block.items[0], block };
      }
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

    const { normalizedExercises } = buildBiomechanicalBlocks(
      updatedList,
      intervalContainers
    );
    onExercisesChange(normalizedExercises);
    setSelectedBlockKey(null);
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

  function handleCreateIntervalBlock() {
    const newIntervalId = generateIntervalBlockId();
    const newContainer: IntervalBlockConfig = {
      id: newIntervalId,
      workTime: 45,
      restTime: 10,
      cycleRestTime: 30,
      rounds: 3,
    };
    setIntervalContainers((prev) => [...prev, newContainer]);
    setSelectedBlockKey(newIntervalId);
  }

  async function handleInlineAddExerciseToIntervalBlock(
    block: ExerciseBlock,
    rawName: string
  ) {
    const trimmedName = rawName.trim();
    if (!trimmedName || !workout) return;

    const targetSupersetId = block.supersetId ?? block.blockKey;
    setInlineExerciseInputs((prev) => ({
      ...prev,
      [block.blockKey]: "",
    }));
    setIsSavingAsync(true);

    const template: BaseExerciseTemplate = {
      name: trimmedName,
      muscleGroup: "Circuito Intervalado",
      sets: block.rounds,
      reps: `${block.workTime}s`,
      loadKg: 0,
      restSeconds: block.restTime,
      cadence: "MAX",
      rpeTarget: 8.5,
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
            supersetId: targetSupersetId,
            blockType: "interval" as const,
            workTime: block.workTime,
            restTime: block.restTime,
            cycleRestTime: block.cycleRestTime,
            rounds: block.rounds,
            sets: block.rounds,
            reps: `${block.workTime}s`,
            restSeconds: block.restTime,
          }
        : item
    );

    const { normalizedExercises } = buildBiomechanicalBlocks(
      enrichedList,
      intervalContainers
    );
    onExercisesChange(normalizedExercises);
    setSelectedBlockKey(null);
    setSelectedExerciseId(exercise.id);
    scheduleStructureSync(normalizedExercises);
    setIsSavingAsync(false);
  }

  function handleUpdateIntervalBlock(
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
      prev.map((cfg) =>
        cfg.id === supersetId
          ? {
              ...cfg,
              workTime: patch.workTime ?? cfg.workTime,
              restTime: patch.restTime ?? cfg.restTime,
              cycleRestTime: patch.cycleRestTime ?? cfg.cycleRestTime,
              rounds: patch.rounds ?? cfg.rounds,
            }
          : cfg
      )
    );

    const hasExercisesInBlock = exercises.some(
      (ex) => ex.supersetId === supersetId
    );
    if (hasExercisesInBlock) {
      const updatedList = updateIntervalBlockVariables(
        exercises,
        supersetId,
        patch
      );
      onExercisesChange(updatedList);
      scheduleStructureSync(updatedList);
    }
  }

  function handleToggleBlockInterval(blockKey: string) {
    const targetBlock = blocks.find((b) => b.blockKey === blockKey);
    if (!targetBlock) return;

    if (targetBlock.blockType === "interval" && targetBlock.supersetId) {
      const removedId = targetBlock.supersetId;
      setIntervalContainers((prev) =>
        prev.filter((cfg) => cfg.id !== removedId)
      );
      if (selectedBlockKey === blockKey) {
        setSelectedBlockKey(null);
      }
    }

    const toggledList = toggleBlockIntervalMode(blocks, blockKey, {
      workTime: 45,
      restTime: 10,
      cycleRestTime: 30,
      rounds: 3,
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
    setSelectedBlockKey(null);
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
    setIntervalContainers((prev) =>
      prev.filter((cfg) => cfg.id !== supersetId)
    );
    if (selectedBlockKey === supersetId) {
      setSelectedBlockKey(null);
    }
    const ungroupedList = ungroupSupersetBlock(exercises, supersetId);
    onExercisesChange(ungroupedList);
    scheduleStructureSync(ungroupedList);
  }

  function handleSwapInsideBlock(
    blockKey: string,
    subIndexA: number,
    subIndexB: number
  ) {
    captureInternalFlipPositions();
    const swappedList = swapExercisesInsideBlock(
      blocks,
      blockKey,
      subIndexA,
      subIndexB
    );
    onExercisesChange(swappedList);
    scheduleStructureSync(swappedList);
  }

  function evaluateDropTargetAtViewportPoint(
    sourceBlockKey: string,
    rawPt: { x: number; y: number }
  ) {
    // Strictly clamp hit-test coordinates within the physical bounding box of "Sequência e Agrupamentos Biomecânicos"
    const boundaryEl =
      sequenceBoundaryRef.current ?? scrollAnchorElementRef.current;
    const boundaryRect = boundaryEl?.getBoundingClientRect();
    const pt = boundaryRect
      ? {
          x: Math.min(boundaryRect.right, Math.max(boundaryRect.left, rawPt.x)),
          y: Math.min(boundaryRect.bottom, Math.max(boundaryRect.top, rawPt.y)),
        }
      : rawPt;

    let matchedBlockKey: string | null = null;

    // Only explicit dashed Drop-Zone targets trigger fusion/attachment,
    // allowing dragging over block headers/bodies to perform Sortable Reordering with visual displacement.
    blockDropZoneRefs.current.forEach((el, blockKey) => {
      if (blockKey === sourceBlockKey || matchedBlockKey) return;
      const rect = el.getBoundingClientRect();
      if (
        pt.x >= rect.left - 8 &&
        pt.x <= rect.right + 8 &&
        pt.y >= rect.top - 4 &&
        pt.y <= rect.bottom + 4
      ) {
        matchedBlockKey = blockKey;
      }
    });

    if (dropTargetBlockKeyRef.current !== matchedBlockKey) {
      dropTargetBlockKeyRef.current = matchedBlockKey;
      setDropTargetBlockKey(matchedBlockKey);
    }
  }

  function captureBlockFlipPositions() {
    const map = new Map<string, number>();
    blockSortableWrapperRefs.current.forEach((el, key) => {
      map.set(key, el.getBoundingClientRect().top);
    });
    pendingBlockFlipTopsRef.current = map;
  }

  function captureInternalFlipPositions() {
    const map = new Map<string, number>();
    internalSortableWrapperRefs.current.forEach((el, key) => {
      map.set(key, el.getBoundingClientRect().top);
    });
    pendingInternalFlipTopsRef.current = map;
  }

  function checkLiveBlockReorder(pt: { x: number; y: number }) {
    const activeBlockKey = draggingSourceBlockKeyRef.current;
    if (!activeBlockKey || dropTargetBlockKeyRef.current) return;

    const now = Date.now();
    if (now - lastBlockReorderAtRef.current < 160) return;

    const currentBlocks = blocksRef.current;
    const currentIndex = currentBlocks.findIndex(
      (b) => b.blockKey === activeBlockKey
    );
    if (currentIndex === -1) return;

    // Check upward displacement against previous block
    if (currentIndex > 0) {
      const prevBlock = currentBlocks[currentIndex - 1];
      const prevEl = blockItemElementRefs.current.get(prevBlock.blockKey);
      if (prevEl) {
        const prevRect = prevEl.getBoundingClientRect();
        const prevMidY = prevRect.top + prevRect.height * 0.55;
        if (pt.y < prevMidY) {
          captureBlockFlipPositions();
          const nextOrder = [...currentBlocks];
          const [moved] = nextOrder.splice(currentIndex, 1);
          nextOrder.splice(currentIndex - 1, 0, moved);
          lastBlockReorderAtRef.current = now;
          handleReorderBlocks(nextOrder);
          return;
        }
      }
    }

    // Check downward displacement against next block
    if (currentIndex < currentBlocks.length - 1) {
      const nextBlock = currentBlocks[currentIndex + 1];
      const nextEl = blockItemElementRefs.current.get(nextBlock.blockKey);
      if (nextEl) {
        const nextRect = nextEl.getBoundingClientRect();
        const nextMidY = nextRect.top + nextRect.height * 0.45;
        if (pt.y > nextMidY) {
          captureBlockFlipPositions();
          const nextOrder = [...currentBlocks];
          const [moved] = nextOrder.splice(currentIndex, 1);
          nextOrder.splice(currentIndex + 1, 0, moved);
          lastBlockReorderAtRef.current = now;
          handleReorderBlocks(nextOrder);
        }
      }
    }
  }

  function getOrCreateBlockMotionValues(blockKey: string): {
    x: MotionValue<number>;
    y: MotionValue<number>;
  } {
    let existing = blockMotionValuesRef.current.get(blockKey);
    if (!existing) {
      existing = {
        x: motionValue(0),
        y: motionValue(0),
      };
      blockMotionValuesRef.current.set(blockKey, existing);
    }
    return existing;
  }

  function getOrCreateBlockDragControls(blockKey: string): DragControls {
    let existing = blockDragControlsRef.current.get(blockKey);
    if (!existing) {
      existing = new DragControls();
      blockDragControlsRef.current.set(blockKey, existing);
    }
    return existing;
  }

  function getOrCreateInternalExerciseMotionValues(exerciseId: string): {
    x: MotionValue<number>;
    y: MotionValue<number>;
  } {
    let existing = internalExerciseMotionValuesRef.current.get(exerciseId);
    if (!existing) {
      existing = {
        x: motionValue(0),
        y: motionValue(0),
      };
      internalExerciseMotionValuesRef.current.set(exerciseId, existing);
    }
    return existing;
  }

  function getOrCreateInternalExerciseDragControls(
    exerciseId: string
  ): DragControls {
    let existing = internalExerciseDragControlsRef.current.get(exerciseId);
    if (!existing) {
      existing = new DragControls();
      internalExerciseDragControlsRef.current.set(exerciseId, existing);
    }
    return existing;
  }

  // Starts block drag EXCLUSIVELY from the GripVertical (6-dots) Drag Handle
  function handleStartBlockDragFromHandle(
    blockKey: string,
    event: ReactPointerEvent<HTMLElement>
  ) {
    event.stopPropagation();
    const itemEl = blockItemElementRefs.current.get(blockKey);
    const itemRect =
      itemEl?.getBoundingClientRect() ??
      event.currentTarget.getBoundingClientRect();
    const scrollX =
      typeof window !== "undefined"
        ? window.scrollX || document.documentElement.scrollLeft || 0
        : 0;
    const grabOffsetTop = Math.max(
      0,
      Math.min(itemRect.height, event.clientY - itemRect.top)
    );
    const grabOffsetBottom = Math.max(0, itemRect.height - grabOffsetTop);

    dragGrabAnchorRef.current = {
      blockKey,
      grabOffsetTop,
      grabOffsetBottom,
      itemHeight: itemRect.height,
      startPageX: event.clientX + scrollX,
    };
    dragPointerViewportPointRef.current = {
      x: event.clientX,
      y: event.clientY,
    };

    const controls = getOrCreateBlockDragControls(blockKey);
    controls.start(event);
  }

  // Starts internal exercise drag EXCLUSIVELY from its GripVertical (6-dots) Drag Handle
  function handleStartInternalExerciseDragFromHandle(
    blockKey: string,
    exerciseId: string,
    event: ReactPointerEvent<HTMLElement>
  ) {
    event.stopPropagation();
    const itemEl = internalExerciseElementRefs.current.get(exerciseId);
    const itemRect =
      itemEl?.getBoundingClientRect() ??
      event.currentTarget.getBoundingClientRect();
    const scrollX =
      typeof window !== "undefined"
        ? window.scrollX || document.documentElement.scrollLeft || 0
        : 0;
    const grabOffsetTop = Math.max(
      0,
      Math.min(itemRect.height, event.clientY - itemRect.top)
    );
    const grabOffsetBottom = Math.max(0, itemRect.height - grabOffsetTop);

    draggingInternalExerciseRef.current = {
      blockKey,
      exerciseId,
      grabOffsetTop,
      grabOffsetBottom,
      itemHeight: itemRect.height,
      startPageX: event.clientX + scrollX,
    };
    dragPointerViewportPointRef.current = {
      x: event.clientX,
      y: event.clientY,
    };

    const controls = getOrCreateInternalExerciseDragControls(exerciseId);
    controls.start(event);
  }

  // Transform page point for Framer Motion's PanSession so the dragged item
  // always incorporates the real-time scroll offset and stays clamped inside the sequence bounding box.
  function transformDragPagePoint(point: { x: number; y: number }): {
    x: number;
    y: number;
  } {
    if (typeof window === "undefined") return point;

    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    const internalAnchor = draggingInternalExerciseRef.current;
    const anchor = internalAnchor ?? dragGrabAnchorRef.current;
    const liveClientY =
      (isDraggingBlockRef.current || Boolean(internalAnchor)) &&
      dragPointerViewportPointRef.current
        ? dragPointerViewportPointRef.current.y
        : point.y - scrollY;

    const boundaryEl = internalAnchor
      ? blockInternalSpineRefs.current.get(internalAnchor.blockKey) ??
        sequenceBoundaryRef.current
      : sequenceBoundaryRef.current ?? scrollAnchorElementRef.current;
    const boundaryRect = boundaryEl?.getBoundingClientRect();

    let clampedClientY = liveClientY;
    if (boundaryRect) {
      const grabTop = anchor?.grabOffsetTop ?? 24;
      const grabBottom = anchor?.grabOffsetBottom ?? 24;
      const minClientY = boundaryRect.top + grabTop;
      const maxClientY = Math.max(
        minClientY,
        boundaryRect.bottom - grabBottom
      );
      clampedClientY = Math.min(
        maxClientY,
        Math.max(minClientY, liveClientY)
      );
    }

    return {
      x: anchor ? anchor.startPageX : point.x,
      y: clampedClientY + scrollY,
    };
  }

  // Dispatches a synthetic pointermove on window during auto-scroll frames so Framer Motion's
  // internal PanSession updates its pageY history, velocity, and Reorder.Group order in real time.
  function dispatchSyntheticPointerMoveForScroll(pt: { x: number; y: number }) {
    if (typeof window === "undefined") return;
    try {
      const scrollX = window.scrollX || document.documentElement.scrollLeft || 0;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const syntheticEvt = new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        clientX: pt.x,
        clientY: pt.y,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
        buttons: 1,
      });
      Object.defineProperty(syntheticEvt, "pageX", {
        value: pt.x + scrollX,
        configurable: true,
      });
      Object.defineProperty(syntheticEvt, "pageY", {
        value: pt.y + scrollY,
        configurable: true,
      });
      window.dispatchEvent(syntheticEvt);
    } catch {
      // Ignore if synthetic PointerEvent creation is restricted
    }
  }

  // Closed-loop visual servo lock: guarantees the dragged card's visual top on screen
  // stays 100% glued to the mouse cursor (accounting for scroll offset) and strictly inside the bounding box.
  function syncDraggedCardToCursorAndScroll(pt: { x: number; y: number }) {
    const activeBlockKey = draggingSourceBlockKeyRef.current;
    if (!activeBlockKey) return;

    const itemEl = blockItemElementRefs.current.get(activeBlockKey);
    const mv = blockMotionValuesRef.current.get(activeBlockKey);
    const anchor = dragGrabAnchorRef.current;
    if (!itemEl || !mv) return;

    const itemRect = itemEl.getBoundingClientRect();
    const grabOffsetTop =
      anchor && anchor.blockKey === activeBlockKey
        ? anchor.grabOffsetTop
        : Math.min(32, itemRect.height * 0.5);

    let desiredViewportTop = pt.y - grabOffsetTop;

    const boundaryEl =
      sequenceBoundaryRef.current ?? scrollAnchorElementRef.current;
    const boundaryRect = boundaryEl?.getBoundingClientRect();
    if (boundaryRect) {
      const minTop = boundaryRect.top;
      const maxTop = Math.max(minTop, boundaryRect.bottom - itemRect.height);
      desiredViewportTop = Math.min(
        maxTop,
        Math.max(minTop, desiredViewportTop)
      );
    }

    const driftY = desiredViewportTop - itemRect.top;
    if (Math.abs(driftY) > 0.25) {
      mv.y.set(mv.y.get() + driftY);
    }
    if (mv.x.get() !== 0) {
      mv.x.set(0);
    }
  }

  function syncDraggedInternalExerciseToCursor(pt: { x: number; y: number }) {
    const internalDrag = draggingInternalExerciseRef.current;
    if (!internalDrag) return;

    const itemEl = internalExerciseElementRefs.current.get(
      internalDrag.exerciseId
    );
    const mv = internalExerciseMotionValuesRef.current.get(
      internalDrag.exerciseId
    );
    if (!itemEl || !mv) return;

    const itemRect = itemEl.getBoundingClientRect();
    let desiredViewportTop = pt.y - internalDrag.grabOffsetTop;

    const spineEl =
      blockInternalSpineRefs.current.get(internalDrag.blockKey) ??
      sequenceBoundaryRef.current;
    const spineRect = spineEl?.getBoundingClientRect();
    if (spineRect) {
      const minTop = spineRect.top;
      const maxTop = Math.max(minTop, spineRect.bottom - itemRect.height);
      desiredViewportTop = Math.min(
        maxTop,
        Math.max(minTop, desiredViewportTop)
      );
    }

    const driftY = desiredViewportTop - itemRect.top;
    if (Math.abs(driftY) > 0.25) {
      mv.y.set(mv.y.get() + driftY);
    }
    if (mv.x.get() !== 0) {
      mv.x.set(0);
    }
  }

  function checkLiveInternalExerciseReorder(
    blockKey: string,
    exerciseId: string,
    pt: { x: number; y: number }
  ) {
    const now = Date.now();
    if (now - lastInternalReorderAtRef.current < 150) return;

    const targetBlock = blocksRef.current.find((b) => b.blockKey === blockKey);
    if (!targetBlock || targetBlock.items.length < 2) return;

    const currentSubIndex = targetBlock.items.findIndex(
      (i) => i.exercise.id === exerciseId
    );
    if (currentSubIndex === -1) return;

    // Check upward swap inside the block
    if (currentSubIndex > 0) {
      const prevExId = targetBlock.items[currentSubIndex - 1].exercise.id;
      const prevEl = internalExerciseElementRefs.current.get(prevExId);
      if (prevEl) {
        const prevRect = prevEl.getBoundingClientRect();
        if (pt.y < prevRect.top + prevRect.height * 0.55) {
          captureInternalFlipPositions();
          lastInternalReorderAtRef.current = now;
          handleSwapInsideBlock(blockKey, currentSubIndex, currentSubIndex - 1);
          return;
        }
      }
    }

    // Check downward swap inside the block
    if (currentSubIndex < targetBlock.items.length - 1) {
      const nextExId = targetBlock.items[currentSubIndex + 1].exercise.id;
      const nextEl = internalExerciseElementRefs.current.get(nextExId);
      if (nextEl) {
        const nextRect = nextEl.getBoundingClientRect();
        if (pt.y > nextRect.top + nextRect.height * 0.45) {
          captureInternalFlipPositions();
          lastInternalReorderAtRef.current = now;
          handleSwapInsideBlock(blockKey, currentSubIndex, currentSubIndex + 1);
        }
      }
    }
  }

  // Smooth Sortable FLIP Transitions (transform 250ms ease) for displaced neighbors + cursor lock for dragged item
  useLayoutEffect(() => {
    const activeBlockKey = draggingSourceBlockKeyRef.current;
    if (pendingBlockFlipTopsRef.current.size > 0) {
      const prevTops = pendingBlockFlipTopsRef.current;
      blockSortableWrapperRefs.current.forEach((wrapperEl, blockKey) => {
        if (blockKey === activeBlockKey) {
          wrapperEl.style.transition = "none";
          wrapperEl.style.transform = "translate3d(0px, 0px, 0px)";
          return;
        }
        const prevTop = prevTops.get(blockKey);
        if (typeof prevTop !== "number") return;
        const newTop = wrapperEl.getBoundingClientRect().top;
        const deltaY = prevTop - newTop;
        if (Math.abs(deltaY) > 1) {
          wrapperEl.style.transition = "none";
          wrapperEl.style.transform = `translate3d(0px, ${deltaY}px, 0px)`;
          void wrapperEl.offsetHeight;
          wrapperEl.style.transition = "transform 250ms ease";
          wrapperEl.style.transform = "translate3d(0px, 0px, 0px)";
        }
      });
      pendingBlockFlipTopsRef.current = new Map();
    }

    const activeInternalId =
      draggingInternalExerciseRef.current?.exerciseId ?? null;
    if (pendingInternalFlipTopsRef.current.size > 0) {
      const prevInternalTops = pendingInternalFlipTopsRef.current;
      internalSortableWrapperRefs.current.forEach((wrapperEl, exId) => {
        if (exId === activeInternalId) {
          wrapperEl.style.transition = "none";
          wrapperEl.style.transform = "translate3d(0px, 0px, 0px)";
          return;
        }
        const prevTop = prevInternalTops.get(exId);
        if (typeof prevTop !== "number") return;
        const newTop = wrapperEl.getBoundingClientRect().top;
        const deltaY = prevTop - newTop;
        if (Math.abs(deltaY) > 1) {
          wrapperEl.style.transition = "none";
          wrapperEl.style.transform = `translate3d(0px, ${deltaY}px, 0px)`;
          void wrapperEl.offsetHeight;
          wrapperEl.style.transition = "transform 250ms ease";
          wrapperEl.style.transform = "translate3d(0px, 0px, 0px)";
        }
      });
      pendingInternalFlipTopsRef.current = new Map();
    }

    const pt = dragPointerViewportPointRef.current;
    if (!pt) return;
    if (isDraggingBlockRef.current && draggingSourceBlockKeyRef.current) {
      syncDraggedCardToCursorAndScroll(pt);
    }
    if (draggingInternalExerciseRef.current) {
      syncDraggedInternalExerciseToCursor(pt);
    }
  }, [blocks]);

  function stopAutoScrollLoop() {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }

  function startAutoScrollLoop() {
    if (typeof window === "undefined" || autoScrollRafRef.current !== null) {
      return;
    }

    const step = () => {
      if (
        !isDraggingBlockRef.current &&
        !draggingInternalExerciseRef.current
      ) {
        autoScrollRafRef.current = null;
        return;
      }

      const pt = dragPointerViewportPointRef.current;
      if (pt) {
        let scrolled = false;
        const boundaryEl =
          sequenceBoundaryRef.current ?? scrollAnchorElementRef.current;
        const boundaryRect = boundaryEl?.getBoundingClientRect();

        // Visible top and bottom boundaries of the "Sequência e Agrupamentos Biomecânicos" container
        const visibleTop = boundaryRect
          ? Math.max(0, boundaryRect.top)
          : 0;
        const visibleBottom = boundaryRect
          ? Math.min(window.innerHeight, boundaryRect.bottom)
          : window.innerHeight;
        const clampedY = Math.min(visibleBottom, Math.max(visibleTop, pt.y));

        // 1. Scroll any vertically scrollable container ancestor if present
        const scrollContainer = findScrollableContainer(
          scrollAnchorElementRef.current
        );
        if (scrollContainer) {
          const containerRect = scrollContainer.getBoundingClientRect();
          const containerDelta = calculateEdgeAutoScrollDelta(
            clampedY,
            Math.max(visibleTop, containerRect.top),
            Math.min(visibleBottom, containerRect.bottom)
          );
          if (containerDelta !== 0) {
            const prevTop = scrollContainer.scrollTop;
            scrollContainer.scrollTop += containerDelta;
            if (scrollContainer.scrollTop !== prevTop) {
              scrolled = true;
            }
          }
        }

        // 2. Scroll the main window / document viewport when item hits top or bottom edges of the visible sequence container
        const rawWindowDelta = calculateEdgeAutoScrollDelta(
          clampedY,
          visibleTop,
          visibleBottom
        );
        const canScrollUpToRevealSequence =
          !boundaryRect || boundaryRect.top < 24;
        const canScrollDownToRevealSequence =
          !boundaryRect || boundaryRect.bottom > window.innerHeight - 24;

        const windowDelta =
          (rawWindowDelta < 0 && canScrollUpToRevealSequence) ||
          (rawWindowDelta > 0 && canScrollDownToRevealSequence)
            ? rawWindowDelta
            : 0;

        if (windowDelta !== 0) {
          const prevWindowY = window.scrollY;
          window.scrollBy(0, windowDelta);
          if (window.scrollY !== prevWindowY) {
            scrolled = true;
          }
        }

        // 3. Synchronize Framer Motion's PanSession and visual DragOverlay anchor with the scroll offset
        if (scrolled) {
          dispatchSyntheticPointerMoveForScroll(pt);
        }

        if (draggingInternalExerciseRef.current) {
          syncDraggedInternalExerciseToCursor(pt);
          checkLiveInternalExerciseReorder(
            draggingInternalExerciseRef.current.blockKey,
            draggingInternalExerciseRef.current.exerciseId,
            pt
          );
        } else {
          syncDraggedCardToCursorAndScroll(pt);
          if (
            draggingLooseExerciseIdRef.current &&
            draggingSourceBlockKeyRef.current
          ) {
            evaluateDropTargetAtViewportPoint(
              draggingSourceBlockKeyRef.current,
              pt
            );
          }
          checkLiveBlockReorder(pt);
        }
      }

      autoScrollRafRef.current = window.requestAnimationFrame(step);
    };

    autoScrollRafRef.current = window.requestAnimationFrame(step);
  }

  // Cleanup auto-scroll animation frame on unmount
  useEffect(() => {
    return () => {
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current);
        autoScrollRafRef.current = null;
      }
    };
  }, []);

  // Keep pointer coordinates updated globally while dragging so holding near the edge continues scrolling smoothly
  useEffect(() => {
    function handleGlobalPointerMove(e: PointerEvent | MouseEvent) {
      if (
        !isDraggingBlockRef.current &&
        !draggingInternalExerciseRef.current
      ) {
        return;
      }
      dragPointerViewportPointRef.current = {
        x: e.clientX,
        y: e.clientY,
      };
    }

    function handleGlobalTouchMove(e: TouchEvent) {
      if (
        (!isDraggingBlockRef.current &&
          !draggingInternalExerciseRef.current) ||
        e.touches.length === 0
      ) {
        return;
      }
      dragPointerViewportPointRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    }

    window.addEventListener("pointermove", handleGlobalPointerMove, {
      passive: true,
    });
    window.addEventListener("touchmove", handleGlobalTouchMove, {
      passive: true,
    });
    return () => {
      window.removeEventListener("pointermove", handleGlobalPointerMove);
      window.removeEventListener("touchmove", handleGlobalTouchMove);
    };
  }, []);

  // Hit-test pointer against existing block containers & drop zones + start Auto-Scroll sensor
  function handleBlockDragStart(
    block: ExerciseBlock,
    isSuperset: boolean,
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) {
    if (draggingInternalExerciseRef.current) return;
    setOpenMenuExerciseId(null);
    isDraggingBlockRef.current = true;
    setIsDraggingAnyBlock(true);
    setDraggingBlockKey(block.blockKey);
    draggingSourceBlockKeyRef.current = block.blockKey;
    const pt = getViewportPoint(event, info.point);
    dragPointerViewportPointRef.current = pt;

    const itemEl = blockItemElementRefs.current.get(block.blockKey);
    if (
      itemEl &&
      (!dragGrabAnchorRef.current ||
        dragGrabAnchorRef.current.blockKey !== block.blockKey)
    ) {
      const itemRect = itemEl.getBoundingClientRect();
      const scrollX =
        typeof window !== "undefined"
          ? window.scrollX || document.documentElement.scrollLeft || 0
          : 0;
      const grabOffsetTop = Math.max(
        0,
        Math.min(itemRect.height, pt.y - itemRect.top)
      );
      dragGrabAnchorRef.current = {
        blockKey: block.blockKey,
        grabOffsetTop,
        grabOffsetBottom: Math.max(0, itemRect.height - grabOffsetTop),
        itemHeight: itemRect.height,
        startPageX: pt.x + scrollX,
      };
    }

    if (!isSuperset && block.items[0]) {
      const exerciseId = block.items[0].exercise.id;
      draggingLooseExerciseIdRef.current = exerciseId;
      setDraggingLooseExerciseId(exerciseId);
      dropTargetBlockKeyRef.current = null;
      setDropTargetBlockKey(null);
    } else {
      draggingLooseExerciseIdRef.current = null;
      setDraggingLooseExerciseId(null);
      dropTargetBlockKeyRef.current = null;
      setDropTargetBlockKey(null);
    }

    syncDraggedCardToCursorAndScroll(pt);
    startAutoScrollLoop();
  }

  function handleBlockDrag(
    sourceBlockKey: string,
    isSuperset: boolean,
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) {
    if (draggingInternalExerciseRef.current) return;
    const pt = getViewportPoint(event, info.point);
    dragPointerViewportPointRef.current = pt;

    if (!isDraggingBlockRef.current) {
      isDraggingBlockRef.current = true;
      setIsDraggingAnyBlock(true);
      setDraggingBlockKey(sourceBlockKey);
      startAutoScrollLoop();
    }

    syncDraggedCardToCursorAndScroll(pt);

    if (!isSuperset && draggingLooseExerciseIdRef.current) {
      evaluateDropTargetAtViewportPoint(sourceBlockKey, pt);
    }

    checkLiveBlockReorder(pt);
  }

  function handleBlockDragEnd() {
    const activeBlockKey = draggingSourceBlockKeyRef.current;
    if (activeBlockKey) {
      const mv = blockMotionValuesRef.current.get(activeBlockKey);
      if (mv) {
        mv.x.set(0);
        mv.y.set(0);
      }
    }

    isDraggingBlockRef.current = false;
    setIsDraggingAnyBlock(false);
    setDraggingBlockKey(null);
    draggingSourceBlockKeyRef.current = null;
    dragPointerViewportPointRef.current = null;
    dragGrabAnchorRef.current = null;
    stopAutoScrollLoop();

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

  function handleInternalExerciseDragStart(
    blockKey: string,
    exerciseId: string,
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) {
    setOpenMenuExerciseId(null);
    setDraggingInternalExerciseId(exerciseId);
    const pt = getViewportPoint(event, info.point);
    dragPointerViewportPointRef.current = pt;

    const itemEl = internalExerciseElementRefs.current.get(exerciseId);
    if (
      itemEl &&
      (!draggingInternalExerciseRef.current ||
        draggingInternalExerciseRef.current.exerciseId !== exerciseId)
    ) {
      const itemRect = itemEl.getBoundingClientRect();
      const scrollX =
        typeof window !== "undefined"
          ? window.scrollX || document.documentElement.scrollLeft || 0
          : 0;
      const grabOffsetTop = Math.max(
        0,
        Math.min(itemRect.height, pt.y - itemRect.top)
      );
      draggingInternalExerciseRef.current = {
        blockKey,
        exerciseId,
        grabOffsetTop,
        grabOffsetBottom: Math.max(0, itemRect.height - grabOffsetTop),
        itemHeight: itemRect.height,
        startPageX: pt.x + scrollX,
      };
    }

    syncDraggedInternalExerciseToCursor(pt);
    startAutoScrollLoop();
  }

  function handleInternalExerciseDrag(
    blockKey: string,
    exerciseId: string,
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) {
    const pt = getViewportPoint(event, info.point);
    dragPointerViewportPointRef.current = pt;
    syncDraggedInternalExerciseToCursor(pt);
    checkLiveInternalExerciseReorder(blockKey, exerciseId, pt);
  }

  function handleInternalExerciseDragEnd(exerciseId: string) {
    const mv = internalExerciseMotionValuesRef.current.get(exerciseId);
    if (mv) {
      mv.x.set(0);
      mv.y.set(0);
    }
    draggingInternalExerciseRef.current = null;
    setDraggingInternalExerciseId(null);
    if (!isDraggingBlockRef.current) {
      dragPointerViewportPointRef.current = null;
      stopAutoScrollLoop();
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
    const { normalizedExercises } = buildBiomechanicalBlocks(
      rawRemaining,
      intervalContainers
    );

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

      const syncPayload = {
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
      };

      const fallbackWorkoutRecord: WorkoutRecord = workout ?? {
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
          workout: fallbackWorkoutRecord,
          payload: syncPayload,
        });
        showToastFeedback(
          "success",
          "Prescrição salva localmente (Modo Offline). Sincronizará automaticamente ao reconectar."
        );
        return;
      }

      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const response = await fetch("/api/workouts/save", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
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
          return;
        }

        showToastFeedback(
          "success",
          result.message ?? "Treino salvo com sucesso!"
        );
      } catch {
        await enqueueOfflineWorkoutPrescriptionMutation({
          workout: fallbackWorkoutRecord,
          payload: syncPayload,
        });
        showToastFeedback(
          "success",
          "Sem conexão estável: prescrição enfileirada no Dexie e sincronizará automaticamente."
        );
      }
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
        <div
          ref={(node) => {
            scrollAnchorElementRef.current = node;
          }}
          className="space-y-3 border-t border-zinc-800/80 pt-4"
        >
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
            <div
              ref={sequenceBoundaryRef}
              className={cn(
                "relative",
                isDraggingAnyBlock && "overflow-hidden"
              )}
            >
              <Reorder.Group
                axis="y"
                values={blocks}
                onReorder={handleReorderBlocks}
                className="space-y-3"
              >
                {blocks.map((block) => {
                  const isIntervalBlock = block.blockType === "interval";
                  const isSuperset =
                    block.items.length >= 2 || isIntervalBlock;
                  const isCollapsed =
                    isSuperset && Boolean(collapsedBlocks[block.blockKey]);
                  const isDropTarget = dropTargetBlockKey === block.blockKey;
                  const isBeingDragged = draggingBlockKey === block.blockKey;
                  const nextKindLabelIfAttached = getNextBlockKindLabel(
                    block.items.length,
                    block.blockType
                  );
                  const blockMotionValues = getOrCreateBlockMotionValues(
                    block.blockKey
                  );
                  const blockDragControls = getOrCreateBlockDragControls(
                    block.blockKey
                  );

                  return (
                    <Reorder.Item
                      key={block.blockKey}
                      value={block}
                      layout="position"
                      ref={(node: HTMLElement | null) => {
                        if (node) {
                          blockItemElementRefs.current.set(
                            block.blockKey,
                            node
                          );
                        } else {
                          blockItemElementRefs.current.delete(block.blockKey);
                        }
                      }}
                      style={{
                        x: blockMotionValues.x,
                        y: blockMotionValues.y,
                      }}
                      transformPagePoint={transformDragPagePoint}
                      drag="y"
                      dragListener={false}
                      dragControls={blockDragControls}
                      dragDirectionLock
                      dragElastic={0}
                      dragMomentum={false}
                      whileDrag={{ scale: 1.01, zIndex: 40 }}
                      onDragStart={(event, info) =>
                        handleBlockDragStart(block, isSuperset, event, info)
                      }
                      onDrag={(event, info) =>
                        handleBlockDrag(
                          block.blockKey,
                          isSuperset,
                          event,
                          info
                        )
                      }
                      onDragEnd={handleBlockDragEnd}
                      className={cn(
                        "relative select-none rounded-2xl",
                        isBeingDragged &&
                          "ring-2 ring-gold/70 shadow-2xl z-40"
                      )}
                    >
                      <div
                        ref={(node) => {
                          if (node) {
                            blockSortableWrapperRefs.current.set(
                              block.blockKey,
                              node
                            );
                          } else {
                            blockSortableWrapperRefs.current.delete(
                              block.blockKey
                            );
                          }
                        }}
                        style={{
                          transition: isBeingDragged
                            ? "none"
                            : "transform 250ms ease",
                          willChange: "transform",
                        }}
                      >
                        {isSuperset ? (
                          /* GROUPED BIOMECHANICAL BLOCK OR INTERVAL BLOCK GLASSCARD (Retractable Container) */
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
                                  : selectedBlockKey === block.blockKey
                                    ? "border-gold bg-zinc-900/95 ring-1 ring-gold/50 shadow-gold-sm"
                                    : "border-gold/55 bg-zinc-900/85 shadow-gold-sm"
                              )}
                            >
                              {/* Superset / Interval GlassCard Collapsible Container Header */}
                              <div
                                onClick={() => {
                                  toggleBlockCollapsed(block.blockKey);
                                  if (isIntervalBlock) {
                                    setSelectedBlockKey(block.blockKey);
                                  }
                                }}
                                className={cn(
                                  "flex cursor-pointer flex-wrap items-center justify-between gap-2",
                                  (!isCollapsed ||
                                    Boolean(draggingLooseExerciseId)) &&
                                    "border-b border-gold/25 pb-2.5"
                                )}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  {/* EXCLUSIVE DRAG HANDLE (6-dots) for Block Container */}
                                  <div
                                    onPointerDown={(event) =>
                                      handleStartBlockDragFromHandle(
                                        block.blockKey,
                                        event
                                      )
                                    }
                                    onClick={(event) => event.stopPropagation()}
                                    title="Arrastar bloco"
                                    aria-label="Arrastar bloco"
                                    className="flex h-8 w-8 shrink-0 touch-none cursor-grab items-center justify-center rounded-lg border border-gold/50 bg-gold/15 text-gold active:cursor-grabbing"
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </div>
                                  <span
                                    aria-hidden="true"
                                    title={
                                      isCollapsed
                                        ? "Expandir bloco"
                                        : "Recolher bloco"
                                    }
                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-gold/35 bg-zinc-950/90 text-gold transition-colors hover:bg-gold/15"
                                  >
                                    {isCollapsed ? (
                                      <ChevronRight className="h-4 w-4" />
                                    ) : (
                                      <ChevronDown className="h-4 w-4" />
                                    )}
                                  </span>
                                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center gap-1.5 rounded-md bg-gold px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-950 shadow-gold-sm">
                                      {isIntervalBlock ? (
                                        <Timer className="h-3.5 w-3.5 stroke-[2.5]" />
                                      ) : (
                                        <Link2 className="h-3.5 w-3.5 stroke-[2.5]" />
                                      )}
                                      {block.kindLabel}
                                    </span>
                                    <span className="rounded-md border border-gold/30 bg-zinc-950/90 px-2 py-0.5 text-[11px] font-bold text-gold">
                                      Bloco #{block.blockNumber} (
                                      {block.items.length}{" "}
                                      {block.items.length === 1
                                        ? "exercício"
                                        : "exercícios"}
                                      )
                                    </span>
                                    {isIntervalBlock ? (
                                      <>
                                        <span className="inline-flex items-center gap-1 rounded-md border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-bold text-gold">
                                          <Repeat className="h-3 w-3" />
                                          {block.workTime}s Ação /{" "}
                                          {block.restTime}s Pausa •{" "}
                                          {block.rounds} Rounds
                                        </span>
                                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/90 bg-zinc-950/90 px-2 py-0.5 text-[11px] font-bold text-zinc-200">
                                          <Timer className="h-3 w-3 text-gold" />
                                          Tempo Total Estimado:{" "}
                                          <strong className="text-gold">
                                            {formatDurationMmSs(
                                              block.estimatedTotalSeconds
                                            )}
                                          </strong>
                                        </span>
                                      </>
                                    ) : (
                                      <span className="text-[11px] font-medium text-zinc-400">
                                        Descanso final: {block.restSecondsAtEnd}s
                                      </span>
                                    )}
                                    {isCollapsed && block.items.length > 0 ? (
                                      <span className="max-w-xs truncate rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[11px] text-zinc-300">
                                        {block.items
                                          .map((i) => i.exercise.name)
                                          .join(" + ")}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {isIntervalBlock ? (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setSelectedBlockKey(block.blockKey);
                                      }}
                                      className={cn(
                                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                                        selectedBlockKey === block.blockKey
                                          ? "border-gold bg-gold text-zinc-950"
                                          : "border-gold/40 bg-zinc-950/90 text-gold hover:bg-gold hover:text-zinc-950"
                                      )}
                                    >
                                      <SlidersHorizontal className="h-3 w-3" />
                                      <span>Configurar no Inspetor</span>
                                    </button>
                                  ) : null}

                                  {block.items.length > 0 ? (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleToggleBlockInterval(
                                          block.blockKey
                                        );
                                      }}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-gold/40 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                                    >
                                      <Timer className="h-3 w-3" />
                                      <span>
                                        {isIntervalBlock
                                          ? "Voltar p/ Bloco de Força"
                                          : "Converter em Intervalado"}
                                      </span>
                                    </button>
                                  ) : null}

                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handleUngroupBlock(block.supersetId);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-gold/50 hover:text-gold"
                                  >
                                    <Unlink className="h-3 w-3 text-gold" />
                                    <span>
                                      {block.items.length === 0
                                        ? "Remover Container"
                                        : "Desagrupar Bloco"}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {/* Collapsible Body: Linked Exercises Spine & Inline Quick-Add */}
                              {!isCollapsed ? (
                                <>
                                  {block.items.length === 0 ? (
                                    <div
                                      onClick={() =>
                                        setSelectedBlockKey(block.blockKey)
                                      }
                                      className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-gold/35 bg-zinc-950/60 px-4 py-4 text-center transition-colors hover:border-gold/60"
                                    >
                                      <p className="text-xs font-semibold text-zinc-200">
                                        Container de Bloco Intervalado Vazio
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-zinc-400">
                                        Adicione exercícios abaixo (digite e dê
                                        Enter) ou arraste exercícios da lista
                                        para calcular o tempo total
                                        automaticamente.
                                      </p>
                                    </div>
                                  ) : (
                                    <div
                                      ref={(node) => {
                                        if (node) {
                                          blockInternalSpineRefs.current.set(
                                            block.blockKey,
                                            node
                                          );
                                        } else {
                                          blockInternalSpineRefs.current.delete(
                                            block.blockKey
                                          );
                                        }
                                      }}
                                      className="relative ml-3 border-l-2 border-gold/60 pl-4 space-y-2.5"
                                    >
                                      {block.items.map((annotated) => {
                                        const {
                                          exercise,
                                          displayCode,
                                          subIndex,
                                          isLastInBlock,
                                        } = annotated;
                                        const isFocused =
                                          selectedBlockKey === null &&
                                          selectedExercise?.id === exercise.id;
                                        const isDraggingInternal =
                                          draggingInternalExerciseId ===
                                          exercise.id;
                                        const internalMv =
                                          getOrCreateInternalExerciseMotionValues(
                                            exercise.id
                                          );
                                        const internalDragControls =
                                          getOrCreateInternalExerciseDragControls(
                                            exercise.id
                                          );

                                        return (
                                          <motion.div
                                            key={exercise.id}
                                            layout={false}
                                            ref={(
                                              node: HTMLDivElement | null
                                            ) => {
                                              if (node) {
                                                internalExerciseElementRefs.current.set(
                                                  exercise.id,
                                                  node
                                                );
                                              } else {
                                                internalExerciseElementRefs.current.delete(
                                                  exercise.id
                                                );
                                              }
                                            }}
                                            style={{
                                              x: internalMv.x,
                                              y: internalMv.y,
                                              zIndex: isDraggingInternal
                                                ? 35
                                                : 1,
                                            }}
                                            drag={
                                              block.items.length > 1
                                                ? "y"
                                                : false
                                            }
                                            dragListener={false}
                                            dragControls={internalDragControls}
                                            dragDirectionLock
                                            dragElastic={0}
                                            dragMomentum={false}
                                            dragSnapToOrigin
                                            whileDrag={{
                                              scale: 1.01,
                                              zIndex: 35,
                                            }}
                                            onDragStart={(event, info) =>
                                              handleInternalExerciseDragStart(
                                                block.blockKey,
                                                exercise.id,
                                                event,
                                                info
                                              )
                                            }
                                            onDrag={(event, info) =>
                                              handleInternalExerciseDrag(
                                                block.blockKey,
                                                exercise.id,
                                                event,
                                                info
                                              )
                                            }
                                            onDragEnd={() =>
                                              handleInternalExerciseDragEnd(
                                                exercise.id
                                              )
                                            }
                                          >
                                            <div
                                              ref={(node) => {
                                                if (node) {
                                                  internalSortableWrapperRefs.current.set(
                                                    exercise.id,
                                                    node
                                                  );
                                                } else {
                                                  internalSortableWrapperRefs.current.delete(
                                                    exercise.id
                                                  );
                                                }
                                              }}
                                              style={{
                                                transition: isDraggingInternal
                                                  ? "none"
                                                  : "transform 250ms ease",
                                                willChange: "transform",
                                              }}
                                              onClick={() => {
                                                setSelectedBlockKey(null);
                                                setSelectedExerciseId(
                                                  exercise.id
                                                );
                                              }}
                                              className={cn(
                                                "relative flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors",
                                                isDraggingInternal
                                                  ? "border-gold bg-zinc-950 ring-1 ring-gold/60 shadow-gold-md"
                                                  : isFocused
                                                    ? "border-gold bg-zinc-950 shadow-gold-sm"
                                                    : "border-zinc-800/90 bg-zinc-950/75 hover:border-zinc-700"
                                              )}
                                            >
                                              {/* Horizontal Gold Node Connector to Spine */}
                                              <span
                                                aria-hidden="true"
                                                className="absolute -left-4 top-1/2 h-0.5 w-4 -translate-y-1/2 bg-gold/60"
                                              />

                                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                {/* EXCLUSIVE DRAG HANDLE (6-dots) for Internal Exercise */}
                                                <div
                                                  onPointerDown={(event) =>
                                                    handleStartInternalExerciseDragFromHandle(
                                                      block.blockKey,
                                                      exercise.id,
                                                      event
                                                    )
                                                  }
                                                  onClick={(event) =>
                                                    event.stopPropagation()
                                                  }
                                                  title="Arrastar exercício no bloco"
                                                  aria-label="Arrastar exercício no bloco"
                                                  className="flex h-7 w-7 shrink-0 touch-none cursor-grab items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-gold/80 transition-colors hover:border-gold/50 hover:text-gold active:cursor-grabbing"
                                                >
                                                  <GripVertical className="h-3.5 w-3.5" />
                                                </div>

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
                                                    <span>
                                                      {exercise.muscleGroup}
                                                    </span>
                                                    <span>•</span>
                                                    {isIntervalBlock ? (
                                                      <span className="font-semibold text-gold">
                                                        {block.workTime}s Ação /{" "}
                                                        {block.restTime}s Pausa
                                                        • {block.rounds} Rounds
                                                      </span>
                                                    ) : (
                                                      <>
                                                        <span className="font-semibold text-zinc-200">
                                                          {exercise.sets} séries
                                                          x {exercise.reps}
                                                        </span>
                                                        <span>•</span>
                                                        {isLastInBlock ? (
                                                          <span className="font-semibold text-gold">
                                                            Descanso do Bloco:{" "}
                                                            {
                                                              exercise.restSeconds
                                                            }
                                                            s
                                                          </span>
                                                        ) : (
                                                          <span className="inline-flex items-center gap-1 text-gold/90">
                                                            <Zap className="h-3 w-3" />
                                                            Transição imediata
                                                            (0s)
                                                          </span>
                                                        )}
                                                      </>
                                                    )}
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="flex shrink-0 items-center gap-1.5">
                                                <div className="mr-1.5 text-right">
                                                  <p className="text-sm font-bold text-gold">
                                                    {exercise.loadKg} kg
                                                  </p>
                                                  {!isIntervalBlock ? (
                                                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                                      RPE {exercise.rpeTarget}
                                                    </p>
                                                  ) : null}
                                                </div>

                                                {/* Internal Swap Up / Down within the Block */}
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
                                                    handleDetachExercise(
                                                      exercise.id
                                                    );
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
                                                    void handleRemoveExercise(
                                                      exercise.id
                                                    );
                                                  }}
                                                  title="Remover exercício"
                                                  aria-label="Remover exercício"
                                                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-500 transition-colors hover:border-red-900/60 hover:text-red-400"
                                                >
                                                  <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                              </div>
                                            </div>
                                          </motion.div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {/* Criação Inline (Adição Rápida) inside Interval Block */}
                                  {isIntervalBlock ? (
                                    <div
                                      onClick={(event) =>
                                        event.stopPropagation()
                                      }
                                      className="flex items-center gap-2 pt-1"
                                    >
                                      <input
                                        type="text"
                                        value={
                                          inlineExerciseInputs[
                                            block.blockKey
                                          ] ?? ""
                                        }
                                        onChange={(e) =>
                                          setInlineExerciseInputs((prev) => ({
                                            ...prev,
                                            [block.blockKey]: e.target.value,
                                          }))
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            void handleInlineAddExerciseToIntervalBlock(
                                              block,
                                              inlineExerciseInputs[
                                                block.blockKey
                                              ] ?? ""
                                            );
                                          }
                                        }}
                                        placeholder="Adição rápida: digite o exercício (ex: Flexão) e dê Enter..."
                                        className="h-9 flex-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold/30"
                                      />
                                      <GoldButton
                                        type="button"
                                        variant="secondary"
                                        disabled={
                                          !(
                                            inlineExerciseInputs[
                                              block.blockKey
                                            ] ?? ""
                                          ).trim()
                                        }
                                        onClick={() =>
                                          void handleInlineAddExerciseToIntervalBlock(
                                            block,
                                            inlineExerciseInputs[
                                              block.blockKey
                                            ] ?? ""
                                          )
                                        }
                                        icon={
                                          <Plus className="h-3.5 w-3.5 text-gold" />
                                        }
                                        className="h-9 shrink-0 px-3 text-xs"
                                      >
                                        Injetar
                                      </GoldButton>
                                    </div>
                                  ) : null}
                                </>
                              ) : null}

                              {/* Drop Zone Footer inside existing Superset / Interval Block */}
                              {!isCollapsed ||
                              Boolean(draggingLooseExerciseId) ? (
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
                                      : `Arraste qualquer exercício solto para esta zona tracejada para expandir para ${nextKindLabelIfAttached}`}
                                  </span>
                                </div>
                              ) : null}
                            </GlassCard>
                          </div>
                        ) : (
                          /* SINGLE LOOSE EXERCISE BLOCK (#1, #2...) - Fixed Card (No Accordion), Handle-Only Drag */
                          (() => {
                            const singleItem = block.items[0];
                            const exercise = singleItem.exercise;
                            const isFocused =
                              selectedBlockKey === null &&
                              selectedExercise?.id === exercise.id;
                            const isDraggingSelf =
                              draggingLooseExerciseId === exercise.id;
                            const isMenuOpen =
                              openMenuExerciseId === exercise.id;
                            const otherBlocks = blocks.filter(
                              (b) => b.blockKey !== block.blockKey
                            );

                            return (
                              <div
                                onClick={() => {
                                  setSelectedBlockKey(null);
                                  setSelectedExerciseId(exercise.id);
                                }}
                                className={cn(
                                  "group relative cursor-pointer rounded-2xl border p-3.5 transition-all",
                                  isDropTarget
                                    ? "border-gold bg-gold/10 ring-2 ring-gold/60 shadow-gold-md"
                                    : isFocused
                                      ? "border-gold/70 bg-zinc-900/95 shadow-gold-sm"
                                      : "border-zinc-800/80 bg-zinc-950/75 hover:border-zinc-700"
                                )}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex min-w-0 items-center gap-3">
                                    {/* EXCLUSIVE DRAG HANDLE (6-dots) for Single Exercise Card */}
                                    <div
                                      onPointerDown={(event) =>
                                        handleStartBlockDragFromHandle(
                                          block.blockKey,
                                          event
                                        )
                                      }
                                      onClick={(event) =>
                                        event.stopPropagation()
                                      }
                                      title="Arrastar exercício"
                                      aria-label="Arrastar exercício"
                                      className={cn(
                                        "flex h-9 w-9 shrink-0 touch-none cursor-grab items-center justify-center rounded-xl border transition-colors active:cursor-grabbing",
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
                                          {exercise.sets} séries x{" "}
                                          {exercise.reps}
                                        </span>
                                        <span>•</span>
                                        <span>
                                          Descanso {exercise.restSeconds}s
                                        </span>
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
                                        handleToggleBlockInterval(
                                          block.blockKey
                                        );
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
                                                {otherBlocks.map(
                                                  (targetBlock) => {
                                                    const resultingKindLabel =
                                                      getNextBlockKindLabel(
                                                        targetBlock.items
                                                          .length,
                                                        targetBlock.blockType
                                                      );
                                                    const previewNames =
                                                      targetBlock.items.length >
                                                      0
                                                        ? targetBlock.items
                                                            .map(
                                                              (i) =>
                                                                i.exercise.name
                                                            )
                                                            .join(" + ")
                                                        : "Container vazio • Pronto para receber exercícios";

                                                    return (
                                                      <button
                                                        key={
                                                          targetBlock.blockKey
                                                        }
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
                                                              {
                                                                resultingKindLabel
                                                              }
                                                            </span>
                                                          </div>
                                                          <p className="mt-0.5 truncate pl-5 text-[11px] text-zinc-400">
                                                            {previewNames}
                                                          </p>
                                                        </div>
                                                      </button>
                                                    );
                                                  }
                                                )}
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
                      </div>
                    </Reorder.Item>
                );
              })}
              </Reorder.Group>
            </div>
          )}
        </div>
      </GlassCard>

      {/* 3. Inspetor de Variáveis Mutante (Context-Aware: Bloco Intervalado vs Exercício no Intervalo vs Exercício de Força) */}
      <AnimatePresence mode="wait">
        {selectedIntervalBlock ? (
          <motion.div
            key={`interval-block-inspector-${selectedIntervalBlock.blockKey}`}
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
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-gold">
                    <Timer className="h-3.5 w-3.5" />
                    Inspetor de Variáveis • Bloco #
                    {selectedIntervalBlock.blockNumber} (
                    {selectedIntervalBlock.kindLabel})
                  </span>
                  <h4 className="mt-1 text-lg font-bold text-zinc-100">
                    Engrenagem de Tempo do Bloco Intervalado
                  </h4>
                  <p className="text-xs text-zinc-400">
                    {selectedIntervalBlock.workTime}s Ação /{" "}
                    {selectedIntervalBlock.restTime}s Pausa •{" "}
                    {selectedIntervalBlock.rounds} Rounds • Descanso entre
                    ciclos: {selectedIntervalBlock.cycleRestTime}s
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="rounded-xl border border-gold/40 bg-zinc-950 px-3.5 py-2 text-right shadow-gold-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Tempo Total Estimado
                    </p>
                    <p className="text-base font-extrabold text-gold">
                      {formatDurationMmSs(
                        selectedIntervalBlock.estimatedTotalSeconds
                      )}
                    </p>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
                    <SlidersHorizontal className="h-5 w-5" />
                  </div>
                </div>
              </div>

              {/* 4 Context-Aware Timing Inputs for Interval Block */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* 1. Tempo de Ação (Work) */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Tempo de Ação (Work)
                    </span>
                    <span className="text-lg font-bold text-gold">
                      {selectedIntervalBlock.workTime}s
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            workTime: Math.max(
                              5,
                              selectedIntervalBlock.workTime - 5
                            ),
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Minus className="h-3 w-3 text-gold" />
                      5s
                    </button>

                    <input
                      type="number"
                      min={1}
                      step={1}
                      aria-label="Tempo de Ação (Work) em segundos"
                      value={selectedIntervalBlock.workTime}
                      onChange={(e) =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            workTime: Math.max(
                              1,
                              Number(e.target.value) || 1
                            ),
                          }
                        )
                      }
                      className="h-9 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            workTime: selectedIntervalBlock.workTime + 5,
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      <Plus className="h-3 w-3" />
                      5s
                    </button>
                  </div>
                </div>

                {/* 2. Tempo de Pausa (Rest) */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Tempo de Pausa (Rest)
                    </span>
                    <span className="text-lg font-bold text-gold">
                      {selectedIntervalBlock.restTime}s
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            restTime: Math.max(
                              0,
                              selectedIntervalBlock.restTime - 5
                            ),
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Minus className="h-3 w-3 text-gold" />
                      5s
                    </button>

                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label="Tempo de Pausa (Rest) em segundos"
                      value={selectedIntervalBlock.restTime}
                      onChange={(e) =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            restTime: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          }
                        )
                      }
                      className="h-9 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            restTime: selectedIntervalBlock.restTime + 5,
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      <Plus className="h-3 w-3" />
                      5s
                    </button>
                  </div>
                </div>

                {/* 3. Descanso entre Ciclos (cycleRestTime) */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Descanso entre Ciclos
                    </span>
                    <span className="text-lg font-bold text-gold">
                      {selectedIntervalBlock.cycleRestTime}s
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            cycleRestTime: Math.max(
                              0,
                              selectedIntervalBlock.cycleRestTime - 10
                            ),
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Minus className="h-3 w-3 text-gold" />
                      10s
                    </button>

                    <input
                      type="number"
                      min={0}
                      step={5}
                      aria-label="Descanso entre Ciclos em segundos"
                      value={selectedIntervalBlock.cycleRestTime}
                      onChange={(e) =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            cycleRestTime: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          }
                        )
                      }
                      className="h-9 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            cycleRestTime:
                              selectedIntervalBlock.cycleRestTime + 10,
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      <Plus className="h-3 w-3" />
                      10s
                    </button>
                  </div>
                </div>

                {/* 4. Número de Ciclos (Rounds) */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Número de Ciclos (Rounds)
                    </span>
                    <span className="text-lg font-bold text-gold">
                      {selectedIntervalBlock.rounds}{" "}
                      {selectedIntervalBlock.rounds === 1 ? "Round" : "Rounds"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            rounds: Math.max(
                              1,
                              selectedIntervalBlock.rounds - 1
                            ),
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold active:scale-95"
                    >
                      <Minus className="h-3 w-3 text-gold" />1 Round
                    </button>

                    <input
                      type="number"
                      min={1}
                      step={1}
                      aria-label="Número de Ciclos (Rounds)"
                      value={selectedIntervalBlock.rounds}
                      onChange={(e) =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            rounds: Math.max(1, Number(e.target.value) || 1),
                          }
                        )
                      }
                      className="h-9 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateIntervalBlock(
                          selectedIntervalBlock.supersetId,
                          {
                            rounds: selectedIntervalBlock.rounds + 1,
                          }
                        )
                      }
                      className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-gold/40 bg-gold/15 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950 active:scale-95"
                    >
                      <Plus className="h-3 w-3" />1 Round
                    </button>
                  </div>
                </div>
              </div>
            </GlassCard>
          </motion.div>
        ) : selectedExercise && selectedAnnotated ? (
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
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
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
                    {selectedAnnotated.block.blockType === "interval"
                      ? `Movimento do Bloco #${selectedAnnotated.block.blockNumber} (${selectedAnnotated.block.workTime}s Ação / ${selectedAnnotated.block.restTime}s Pausa • ${selectedAnnotated.block.rounds} Rounds)`
                      : `${selectedExercise.muscleGroup} • ${
                          selectedAnnotated.item.isLastInBlock
                            ? `Define o descanso final do Bloco #${selectedAnnotated.block.blockNumber} (${selectedExercise.restSeconds}s)`
                            : "Exercício intermediário do bloco (transição sem descanso)"
                        }`}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  {selectedAnnotated.block.blockType === "interval" ? (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedBlockKey(selectedAnnotated.block.blockKey)
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-gold/40 bg-zinc-950 px-3 py-2 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                    >
                      <Timer className="h-3.5 w-3.5" />
                      <span>Editar Tempos do Bloco</span>
                    </button>
                  ) : null}
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
                    <SlidersHorizontal className="h-5 w-5" />
                  </div>
                </div>
              </div>

              {selectedAnnotated.block.blockType === "interval" ? (
                /* EXERCÍCIO DENTRO DO BLOCO INTERVALADO: Apenas Carga Prescrita (kg) e Mídia */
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
                      className="h-9 w-24 rounded-xl border border-gold/40 bg-zinc-950 text-center text-sm font-bold text-gold focus:border-gold focus:outline-none"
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
              ) : (
                /* EXERCÍCIO DE FORÇA PADRÃO: Carga, Volume de Séries, Faixa de Repetições e Descanso */
                <>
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
                              loadKg: Math.max(
                                0,
                                selectedExercise.loadKg - 2.5
                              ),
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
                            handleUpdateSelectedExercise({
                              reps: e.target.value,
                            })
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
                          const active =
                            selectedExercise.restSeconds === seconds;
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
                </>
              )}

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
