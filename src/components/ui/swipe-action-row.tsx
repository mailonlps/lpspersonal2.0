"use client";

import { type ReactNode } from "react";
import {
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "framer-motion";
import { Check, ChevronRight, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

interface SwipeActionRowProps {
  children: ReactNode;
  completed: boolean;
  onToggleComplete: () => void;
  actionLabel?: string;
}

const SWIPE_THRESHOLD = 95;

export function SwipeActionRow({
  children,
  completed,
  onToggleComplete,
  actionLabel = "Deslize para concluir série",
}: SwipeActionRowProps) {
  const x = useMotionValue(0);
  const backgroundOpacity = useTransform(x, [0, SWIPE_THRESHOLD], [0.15, 1]);
  const iconScale = useTransform(x, [0, SWIPE_THRESHOLD], [0.85, 1.15]);

  function handleDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
    if (info.offset.x >= SWIPE_THRESHOLD) {
      onToggleComplete();
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-950 select-none">
      {/* Background reveal layer on swipe */}
      <motion.div
        style={{ opacity: backgroundOpacity }}
        className={cn(
          "absolute inset-0 flex items-center justify-between px-5",
          completed
            ? "bg-zinc-900 text-zinc-300"
            : "bg-gold/20 text-gold"
        )}
      >
        <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider">
          <motion.div
            style={{ scale: iconScale }}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950/90 text-gold"
          >
            {completed ? (
              <RotateCcw className="h-4 w-4" />
            ) : (
              <Check className="h-4 w-4 stroke-[2.5]" />
            )}
          </motion.div>
          <span>{completed ? "Reabrir Série" : "Confirmar Execução"}</span>
        </div>
        <span className="text-[11px] font-medium text-zinc-500">
          {actionLabel}
        </span>
      </motion.div>

      {/* Foreground draggable Fat-Finger card */}
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 140 }}
        dragElastic={0.18}
        onDragEnd={handleDragEnd}
        style={{ x }}
        className={cn(
          "relative z-10 flex min-h-[72px] cursor-grab items-center justify-between gap-3 rounded-2xl px-4 py-3.5 transition-colors active:cursor-grabbing",
          completed
            ? "bg-zinc-900/95 border-l-4 border-l-gold text-zinc-400"
            : "bg-zinc-900/90 hover:bg-zinc-900 text-zinc-100"
        )}
      >
        <div className="flex-1 min-w-0">{children}</div>

        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={completed ? "Desmarcar conclusão" : "Concluir série"}
          className={cn(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-all",
            completed
              ? "border-gold/50 bg-gold text-zinc-950 shadow-gold-sm"
              : "border-zinc-800 bg-zinc-950/80 text-zinc-400 hover:border-gold/40 hover:text-gold"
          )}
        >
          {completed ? (
            <Check className="h-5 w-5 stroke-[2.5]" />
          ) : (
            <ChevronRight className="h-5 w-5" />
          )}
        </button>
      </motion.div>
    </div>
  );
}
