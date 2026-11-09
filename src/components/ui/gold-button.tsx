"use client";

import type { ReactNode } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { cn } from "@/lib/utils";

interface GoldButtonProps extends Omit<HTMLMotionProps<"button">, "children"> {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost";
  size?: "default" | "fat-finger";
  isLoading?: boolean;
  loadingLabel?: string;
  icon?: ReactNode;
}

const VARIANT_CLASSES = {
  primary:
    "bg-gold text-zinc-950 font-semibold border border-gold-300/60 shadow-gold-sm hover:bg-gold-300",
  secondary:
    "bg-zinc-900/80 text-zinc-100 font-medium border border-zinc-800 hover:border-gold/40 hover:text-gold",
  ghost:
    "bg-transparent text-zinc-400 font-medium border border-transparent hover:bg-zinc-900/60 hover:text-zinc-100",
};

const SIZE_CLASSES = {
  default: "h-10 px-4 text-sm rounded-xl gap-2",
  "fat-finger": "min-h-[54px] px-6 text-base rounded-2xl gap-3",
};

export function GoldButton({
  children,
  variant = "primary",
  size = "default",
  isLoading = false,
  loadingLabel,
  icon,
  className,
  disabled,
  ...props
}: GoldButtonProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.98 }}
      whileHover={{ y: -1 }}
      disabled={disabled || isLoading}
      className={cn(
        "inline-flex items-center justify-center select-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:pointer-events-none",
        isLoading
          ? "bg-zinc-900/95 border border-gold/50 text-gold shadow-gold-sm"
          : VARIANT_CLASSES[variant],
        !isLoading && disabled ? "opacity-50" : "",
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    >
      {isLoading ? (
        <span className="inline-flex items-center gap-3">
          <LpsPulse size="sm" />
          {loadingLabel ? (
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">
              {loadingLabel}
            </span>
          ) : null}
        </span>
      ) : (
        <>
          {icon ? <span className="shrink-0">{icon}</span> : null}
          <span>{children}</span>
        </>
      )}
    </motion.button>
  );
}
