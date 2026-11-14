import type {
  ExercisePrescription,
  IntervalBlockConfig,
  WorkoutBlockType,
} from "@/types/lps";

export type BiomechanicalBlockKind =
  | "single"
  | "biset"
  | "triset"
  | "quadriset"
  | "giant"
  | "interval";

export interface AnnotatedExerciseItem {
  exercise: ExercisePrescription;
  displayCode: string;
  subIndex: number;
  isLastInBlock: boolean;
  blockSize: number;
}

export interface ExerciseBlock {
  blockKey: string;
  blockNumber: number;
  supersetId: string | null;
  blockType: WorkoutBlockType;
  kind: BiomechanicalBlockKind;
  kindLabel: string;
  workTime: number;
  restTime: number;
  cycleRestTime: number;
  rounds: number;
  estimatedTotalSeconds: number;
  restSecondsAtEnd: number;
  allCompletedInGym: boolean;
  items: AnnotatedExerciseItem[];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function calculateIntervalBlockTotalSeconds(params: {
  exercisesCount: number;
  workTime: number;
  restTime: number;
  cycleRestTime: number;
  rounds: number;
}): number {
  const { exercisesCount, workTime, restTime, cycleRestTime, rounds } = params;
  if (exercisesCount <= 0 || rounds <= 0) return 0;

  const cleanWork = Math.max(0, workTime);
  const cleanRest = Math.max(0, restTime);
  const cleanCycleRest = Math.max(0, cycleRestTime);
  const cleanRounds = Math.max(1, rounds);

  const singleRoundSeconds = exercisesCount * (cleanWork + cleanRest);
  const betweenCyclesSeconds = Math.max(0, cleanRounds - 1) * cleanCycleRest;

  return singleRoundSeconds * cleanRounds + betweenCyclesSeconds;
}

export function formatDurationMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

/**
 * Dynamic biomechanical nomenclature based on exercise count in the same superset_id:
 * 2 exercises = "BI-SET"
 * 3 exercises = "TRI-SET"
 * 4 exercises = "QUADRI-SET"
 * 5 or more   = "SÉRIE GIGANTE"
 */
export function getBlockKind(
  count: number,
  blockType: WorkoutBlockType = "strength"
): {
  kind: BiomechanicalBlockKind;
  kindLabel: string;
} {
  if (blockType === "interval") {
    return {
      kind: "interval",
      kindLabel:
        count >= 2
          ? `BLOCO INTERVALADO • CIRCUITO (${count})`
          : "BLOCO INTERVALADO",
    };
  }
  if (count <= 1) {
    return { kind: "single", kindLabel: "SÉRIE SIMPLES" };
  }
  if (count === 2) {
    return { kind: "biset", kindLabel: "BI-SET" };
  }
  if (count === 3) {
    return { kind: "triset", kindLabel: "TRI-SET" };
  }
  if (count === 4) {
    return { kind: "quadriset", kindLabel: "QUADRI-SET" };
  }
  return { kind: "giant", kindLabel: "SÉRIE GIGANTE" };
}

export function getNextBlockKindLabel(
  currentCount: number,
  blockType: WorkoutBlockType = "strength"
): string {
  return getBlockKind(currentCount + 1, blockType).kindLabel;
}

export function generateSupersetId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `ss-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function generateIntervalBlockId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `interval-${crypto.randomUUID()}`;
  }
  return `interval-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isExerciseInterval(ex: ExercisePrescription): boolean {
  return (
    ex.blockType === "interval" ||
    (typeof ex.supersetId === "string" && ex.supersetId.startsWith("interval-"))
  );
}

/**
 * Groups exercises sharing the same non-null `supersetId` into cohesive blocks,
 * preserves empty or populated `IntervalBlockConfig` containers, and calculates
 * automatic total estimated duration for interval blocks.
 */
export function buildBiomechanicalBlocks(
  rawExercises: ExercisePrescription[],
  intervalContainers: IntervalBlockConfig[] = []
): {
  blocks: ExerciseBlock[];
  normalizedExercises: ExercisePrescription[];
} {
  if (rawExercises.length === 0 && intervalContainers.length === 0) {
    return { blocks: [], normalizedExercises: [] };
  }

  const containerMap = new Map<string, IntervalBlockConfig>();
  for (const container of intervalContainers) {
    if (container && container.id) {
      containerMap.set(container.id, container);
    }
  }

  const rawGroups: {
    supersetId: string | null;
    exercises: ExercisePrescription[];
    isIntervalContainer?: boolean;
  }[] = [];

  const supersetGroupMap = new Map<
    string,
    {
      supersetId: string | null;
      exercises: ExercisePrescription[];
      isIntervalContainer?: boolean;
    }
  >();

  for (const item of rawExercises) {
    const cleanSupersetId =
      typeof item.supersetId === "string" && item.supersetId.trim().length > 0
        ? item.supersetId.trim()
        : item.blockType === "interval"
          ? generateIntervalBlockId()
          : null;

    if (cleanSupersetId) {
      const existingGroup = supersetGroupMap.get(cleanSupersetId);
      if (existingGroup) {
        existingGroup.exercises.push(item);
      } else {
        const newGroup = {
          supersetId: cleanSupersetId,
          exercises: [item],
          isIntervalContainer:
            containerMap.has(cleanSupersetId) || isExerciseInterval(item),
        };
        supersetGroupMap.set(cleanSupersetId, newGroup);
        rawGroups.push(newGroup);
      }
    } else {
      rawGroups.push({
        supersetId: null,
        exercises: [item],
      });
    }
  }

  // Append any empty Interval Block containers that do not yet have exercises
  for (const container of intervalContainers) {
    if (container && container.id && !supersetGroupMap.has(container.id)) {
      const emptyGroup = {
        supersetId: container.id,
        exercises: [],
        isIntervalContainer: true,
      };
      supersetGroupMap.set(container.id, emptyGroup);
      rawGroups.push(emptyGroup);
    }
  }

  const normalizedExercises: ExercisePrescription[] = [];
  const blocks: ExerciseBlock[] = [];
  let flatOrderCounter = 0;

  rawGroups.forEach((group, groupIndex) => {
    const blockNumber = groupIndex + 1;
    const isInterval =
      Boolean(group.isIntervalContainer) ||
      group.exercises.some(isExerciseInterval);
    const blockType: WorkoutBlockType = isInterval ? "interval" : "strength";
    const isMulti = group.exercises.length >= 2;

    const effectiveSupersetId = isInterval
      ? group.supersetId && group.supersetId.startsWith("interval-")
        ? group.supersetId
        : generateIntervalBlockId()
      : isMulti
        ? group.supersetId ?? generateSupersetId()
        : null;

    const containerConfig = effectiveSupersetId
      ? containerMap.get(effectiveSupersetId)
      : undefined;

    const firstWithTiming = group.exercises.find(
      (ex) =>
        typeof ex.workTime === "number" ||
        typeof ex.restTime === "number" ||
        typeof ex.cycleRestTime === "number" ||
        typeof ex.rounds === "number"
    );

    const workTime = isInterval
      ? Math.max(
          1,
          Number(containerConfig?.workTime ?? firstWithTiming?.workTime ?? 45)
        )
      : 0;
    const restTime = isInterval
      ? Math.max(
          0,
          Number(containerConfig?.restTime ?? firstWithTiming?.restTime ?? 10)
        )
      : Number(
          group.exercises[group.exercises.length - 1]?.restSeconds ?? 90
        );
    const cycleRestTime = isInterval
      ? Math.max(
          0,
          Number(
            containerConfig?.cycleRestTime ??
              firstWithTiming?.cycleRestTime ??
              30
          )
        )
      : 0;
    const rounds = isInterval
      ? Math.max(
          1,
          Number(containerConfig?.rounds ?? firstWithTiming?.rounds ?? 3)
        )
      : Number(group.exercises[0]?.sets ?? 4);

    const { kind, kindLabel } = getBlockKind(
      group.exercises.length,
      blockType
    );

    const items: AnnotatedExerciseItem[] = group.exercises.map(
      (ex, subIndex) => {
        const letter = ALPHABET[subIndex] ?? String(subIndex + 1);
        const displayCode =
          isMulti || isInterval
            ? `#${blockNumber}${letter}`
            : `#${blockNumber}`;

        const normalizedEx: ExercisePrescription = {
          ...ex,
          order: flatOrderCounter++,
          supersetId: effectiveSupersetId,
          blockType,
          workTime: isInterval ? workTime : ex.workTime,
          restTime: isInterval ? restTime : ex.restTime,
          cycleRestTime: isInterval ? cycleRestTime : ex.cycleRestTime,
          rounds: isInterval ? rounds : ex.rounds,
          sets: isInterval ? rounds : ex.sets,
          reps: isInterval ? `${workTime}s` : ex.reps,
          restSeconds: isInterval ? restTime : ex.restSeconds,
        };

        normalizedExercises.push(normalizedEx);

        return {
          exercise: normalizedEx,
          displayCode,
          subIndex,
          isLastInBlock: subIndex === group.exercises.length - 1,
          blockSize: group.exercises.length,
        };
      }
    );

    const lastExercise = items[items.length - 1]?.exercise;
    const restSecondsAtEnd = isInterval
      ? cycleRestTime
      : lastExercise?.restSeconds ?? 90;
    const allCompletedInGym =
      items.length > 0 &&
      items.every((item) => Boolean(item.exercise.completedInGym));

    const estimatedTotalSeconds = isInterval
      ? calculateIntervalBlockTotalSeconds({
          exercisesCount: items.length,
          workTime,
          restTime,
          cycleRestTime,
          rounds,
        })
      : 0;

    blocks.push({
      blockKey:
        effectiveSupersetId ??
        `single-${items[0]?.exercise.id ?? blockNumber}`,
      blockNumber,
      supersetId: effectiveSupersetId,
      blockType,
      kind,
      kindLabel,
      workTime,
      restTime,
      cycleRestTime,
      rounds,
      estimatedTotalSeconds,
      restSecondsAtEnd,
      allCompletedInGym,
      items,
    });
  });

  return { blocks, normalizedExercises };
}

/**
 * Flattens an array of reordered `ExerciseBlock`s back into a normalized flat array
 * of `ExercisePrescription`, preserving each block's internal order, `supersetId`, and interval settings.
 */
export function flattenBlocksToExercises(
  reorderedBlocks: ExerciseBlock[]
): ExercisePrescription[] {
  const flat: ExercisePrescription[] = [];
  let orderIndex = 0;

  for (const block of reorderedBlocks) {
    const isInterval = block.blockType === "interval";
    const isMulti = block.items.length >= 2;
    const effectiveSupersetId = isInterval
      ? block.supersetId ?? generateIntervalBlockId()
      : isMulti
        ? block.supersetId ?? generateSupersetId()
        : null;

    for (const item of block.items) {
      flat.push({
        ...item.exercise,
        order: orderIndex++,
        supersetId: effectiveSupersetId,
        blockType: block.blockType,
        workTime: isInterval ? block.workTime : item.exercise.workTime,
        restTime: isInterval ? block.restTime : item.exercise.restTime,
        cycleRestTime: isInterval
          ? block.cycleRestTime
          : item.exercise.cycleRestTime,
        rounds: isInterval ? block.rounds : item.exercise.rounds,
      });
    }
  }

  return buildBiomechanicalBlocks(flat).normalizedExercises;
}

/**
 * Free Attachment: Injects an exercise (from any position in the workout list)
 * into a target block (`targetBlockKey`), automatically assigning that block's
 * `supersetId` and inheriting interval parameters if the target block is an Interval Block.
 */
export function attachExerciseToBlock(
  blocks: ExerciseBlock[],
  exerciseId: string,
  targetBlockKey: string
): ExercisePrescription[] {
  let sourceExercise: ExercisePrescription | null = null;

  for (const block of blocks) {
    for (const item of block.items) {
      if (item.exercise.id === exerciseId) {
        if (block.blockKey === targetBlockKey) {
          return flattenBlocksToExercises(blocks);
        }
        sourceExercise = item.exercise;
        break;
      }
    }
    if (sourceExercise) break;
  }

  const targetBlock = blocks.find((b) => b.blockKey === targetBlockKey);
  if (!sourceExercise || !targetBlock) {
    return flattenBlocksToExercises(blocks);
  }

  const isTargetInterval = targetBlock.blockType === "interval";
  const sharedSupersetId = isTargetInterval
    ? targetBlock.supersetId ?? generateIntervalBlockId()
    : targetBlock.supersetId ?? generateSupersetId();

  const nextBlocks: ExerciseBlock[] = [];

  for (const block of blocks) {
    if (block.blockKey === targetBlockKey) {
      const combinedExercises: ExercisePrescription[] = [
        ...block.items.map((item) => ({
          ...item.exercise,
          supersetId: sharedSupersetId,
          blockType: targetBlock.blockType,
          workTime: isTargetInterval ? targetBlock.workTime : undefined,
          restTime: isTargetInterval ? targetBlock.restTime : undefined,
          cycleRestTime: isTargetInterval
            ? targetBlock.cycleRestTime
            : undefined,
          rounds: isTargetInterval ? targetBlock.rounds : undefined,
        })),
        {
          ...sourceExercise,
          supersetId: sharedSupersetId,
          blockType: targetBlock.blockType,
          workTime: isTargetInterval ? targetBlock.workTime : undefined,
          restTime: isTargetInterval ? targetBlock.restTime : undefined,
          cycleRestTime: isTargetInterval
            ? targetBlock.cycleRestTime
            : undefined,
          rounds: isTargetInterval ? targetBlock.rounds : undefined,
        },
      ];

      const { kind, kindLabel } = getBlockKind(
        combinedExercises.length,
        targetBlock.blockType
      );
      const updatedItems: AnnotatedExerciseItem[] = combinedExercises.map(
        (ex, idx, arr) => ({
          exercise: ex,
          displayCode: `#${block.blockNumber}${ALPHABET[idx] ?? idx + 1}`,
          subIndex: idx,
          isLastInBlock: idx === arr.length - 1,
          blockSize: arr.length,
        })
      );

      nextBlocks.push({
        ...block,
        blockKey: sharedSupersetId,
        supersetId: sharedSupersetId,
        kind,
        kindLabel,
        restSecondsAtEnd: isTargetInterval
          ? targetBlock.cycleRestTime
          : updatedItems[updatedItems.length - 1]?.exercise.restSeconds ?? 90,
        allCompletedInGym: updatedItems.every((i) =>
          Boolean(i.exercise.completedInGym)
        ),
        items: updatedItems,
      });
    } else {
      const remainingItems = block.items.filter(
        (item) => item.exercise.id !== exerciseId
      );
      if (remainingItems.length > 0 || block.blockType === "interval") {
        nextBlocks.push({
          ...block,
          items: remainingItems,
        });
      }
    }
  }

  return flattenBlocksToExercises(nextBlocks);
}

/**
 * Detaches a single exercise from a superset/interval block so it becomes a loose strength exercise.
 */
export function detachExerciseFromBlock(
  exercises: ExercisePrescription[],
  exerciseId: string
): ExercisePrescription[] {
  const updated = exercises.map((ex) =>
    ex.id === exerciseId
      ? {
          ...ex,
          supersetId: null,
          blockType: "strength" as const,
          workTime: undefined,
          restTime: undefined,
          cycleRestTime: undefined,
          rounds: undefined,
          sets: ex.sets || 4,
          reps: ex.reps?.endsWith("s") ? "8-10" : ex.reps || "8-10",
        }
      : ex
  );
  return buildBiomechanicalBlocks(updated).normalizedExercises;
}

/**
 * Updates `workTime`, `restTime`, `cycleRestTime`, or `rounds` for all exercises inside a given Interval Block.
 */
export function updateIntervalBlockVariables(
  exercises: ExercisePrescription[],
  supersetId: string,
  patch: {
    workTime?: number;
    restTime?: number;
    cycleRestTime?: number;
    rounds?: number;
  }
): ExercisePrescription[] {
  const updated = exercises.map((ex) => {
    if (ex.supersetId !== supersetId) return ex;
    const nextWork =
      patch.workTime !== undefined
        ? Math.max(1, patch.workTime)
        : ex.workTime ?? 45;
    const nextRest =
      patch.restTime !== undefined
        ? Math.max(0, patch.restTime)
        : ex.restTime ?? 10;
    const nextCycleRest =
      patch.cycleRestTime !== undefined
        ? Math.max(0, patch.cycleRestTime)
        : ex.cycleRestTime ?? 30;
    const nextRounds =
      patch.rounds !== undefined ? Math.max(1, patch.rounds) : ex.rounds ?? 3;

    return {
      ...ex,
      blockType: "interval" as const,
      workTime: nextWork,
      restTime: nextRest,
      cycleRestTime: nextCycleRest,
      rounds: nextRounds,
      sets: nextRounds,
      reps: `${nextWork}s`,
      restSeconds: nextRest,
    };
  });

  return buildBiomechanicalBlocks(updated).normalizedExercises;
}

/**
 * Converts an existing block (single or superset) into a "Bloco Intervalado"
 * or back to a standard strength block.
 */
export function toggleBlockIntervalMode(
  blocks: ExerciseBlock[],
  targetBlockKey: string,
  defaults: {
    workTime?: number;
    restTime?: number;
    cycleRestTime?: number;
    rounds?: number;
  } = {}
): ExercisePrescription[] {
  const workTime = defaults.workTime ?? 45;
  const restTime = defaults.restTime ?? 10;
  const cycleRestTime = defaults.cycleRestTime ?? 30;
  const rounds = defaults.rounds ?? 3;

  const nextBlocks = blocks.map((block) => {
    if (block.blockKey !== targetBlockKey) return block;

    const becomeInterval = block.blockType !== "interval";
    const nextSupersetId = becomeInterval
      ? generateIntervalBlockId()
      : block.items.length >= 2
        ? generateSupersetId()
        : null;

    return {
      ...block,
      blockType: (becomeInterval ? "interval" : "strength") as WorkoutBlockType,
      supersetId: nextSupersetId,
      workTime: becomeInterval ? workTime : 0,
      restTime: becomeInterval ? restTime : 90,
      cycleRestTime: becomeInterval ? cycleRestTime : 0,
      rounds: becomeInterval ? rounds : 4,
      items: block.items.map((item) => ({
        ...item,
        exercise: {
          ...item.exercise,
          supersetId: nextSupersetId,
          blockType: (becomeInterval
            ? "interval"
            : "strength") as WorkoutBlockType,
          workTime: becomeInterval ? workTime : undefined,
          restTime: becomeInterval ? restTime : undefined,
          cycleRestTime: becomeInterval ? cycleRestTime : undefined,
          rounds: becomeInterval ? rounds : undefined,
          sets: becomeInterval ? rounds : 4,
          reps: becomeInterval ? `${workTime}s` : "8-10",
          restSeconds: becomeInterval ? restTime : 90,
        },
      })),
    };
  });

  return flattenBlocksToExercises(nextBlocks);
}

/**
 * Merges two adjacent blocks (by their block index in `blocks`) into a single
 * biomechanical superset block.
 */
export function mergeAdjacentBlocks(
  blocks: ExerciseBlock[],
  upperBlockIndex: number
): ExercisePrescription[] {
  if (upperBlockIndex < 0 || upperBlockIndex >= blocks.length - 1) {
    return flattenBlocksToExercises(blocks);
  }
  const upperBlock = blocks[upperBlockIndex];
  const lowerBlock = blocks[upperBlockIndex + 1];
  const firstLowerExercise = lowerBlock.items[0]?.exercise;
  if (!firstLowerExercise) {
    return flattenBlocksToExercises(blocks);
  }
  return attachExerciseToBlock(
    blocks,
    firstLowerExercise.id,
    upperBlock.blockKey
  );
}

/**
 * Ungroups an entire superset block back into individual single exercises.
 */
export function ungroupSupersetBlock(
  exercises: ExercisePrescription[],
  supersetId: string
): ExercisePrescription[] {
  const updated = exercises.map((ex) =>
    ex.supersetId === supersetId
      ? {
          ...ex,
          supersetId: null,
          blockType: "strength" as const,
          workTime: undefined,
          restTime: undefined,
          cycleRestTime: undefined,
          rounds: undefined,
          sets: ex.sets || 4,
          reps: ex.reps?.endsWith("s") ? "8-10" : ex.reps || "8-10",
        }
      : ex
  );
  return buildBiomechanicalBlocks(updated).normalizedExercises;
}

/**
 * Swaps two adjacent exercises inside the same superset block.
 */
export function swapExercisesInsideBlock(
  blocks: ExerciseBlock[],
  blockKey: string,
  subIndexA: number,
  subIndexB: number
): ExercisePrescription[] {
  const nextBlocks = blocks.map((block) => {
    if (block.blockKey !== blockKey) return block;
    if (
      subIndexA < 0 ||
      subIndexB < 0 ||
      subIndexA >= block.items.length ||
      subIndexB >= block.items.length
    ) {
      return block;
    }
    const clonedItems = [...block.items];
    const temp = clonedItems[subIndexA];
    clonedItems[subIndexA] = clonedItems[subIndexB];
    clonedItems[subIndexB] = temp;
    return {
      ...block,
      items: clonedItems,
    };
  });

  return flattenBlocksToExercises(nextBlocks);
}
