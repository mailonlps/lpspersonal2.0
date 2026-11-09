"use client";

import { motion } from "framer-motion";
import { Activity } from "lucide-react";
import { cn } from "@/lib/utils";

interface LpsPulseProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: {
    container: "h-7 w-7",
    icon: "h-3.5 w-3.5",
  },
  md: {
    container: "h-12 w-12",
    icon: "h-6 w-6",
  },
  lg: {
    container: "h-16 w-16",
    icon: "h-8 w-8",
  },
};

export function LpsPulse({
  size = "md",
  label,
  fullScreen = false,
  className,
}: LpsPulseProps) {
  const dimensions = SIZE_MAP[size];

  const pulseCore = (
    <div
      role="status"
      aria-label={label ?? "Carregando LPS Personal"}
      className={cn(
        "inline-flex flex-col items-center justify-center gap-3",
        className
      )}
    >
      <div
        className={cn(
          "relative flex items-center justify-center",
          dimensions.container
        )}
      >
        {/* Outer expanding heartbeat wave */}
        <motion.span
          className="absolute inset-0 rounded-full border border-gold/50 bg-gold/10"
          animate={{
            scale: [1, 1.45, 1.15, 1.65, 1],
            opacity: [0.65, 0.15, 0.45, 0, 0.65],
          }}
          transition={{
            duration: 1.5,
            repeat: Infinity,
            ease: "easeInOut",
            times: [0, 0.22, 0.38, 0.68, 1],
          }}
        />

        {/* Inner cardiac double-beat core */}
        <motion.div
          className={cn(
            "relative z-10 flex items-center justify-center rounded-full border border-gold/40 bg-zinc-950/90 text-gold shadow-gold-sm",
            dimensions.container
          )}
          animate={{
            scale: [1, 1.16, 0.96, 1.24, 1],
          }}
          transition={{
            duration: 1.5,
            repeat: Infinity,
            ease: "easeInOut",
            times: [0, 0.18, 0.32, 0.5, 1],
          }}
        >
          <Activity className={cn("stroke-[2.25]", dimensions.icon)} />
        </motion.div>
      </div>

      {label ? (
        <span className="text-xs font-medium uppercase tracking-[0.2em] text-gold/90">
          {label}
        </span>
      ) : null}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/85 backdrop-blur-md">
        {pulseCore}
      </div>
    );
  }

  return pulseCore;
}
