import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: "default" | "gold-accent" | "floating";
  padding?: "none" | "sm" | "md" | "lg";
}

const VARIANT_STYLES = {
  default:
    "bg-zinc-900/55 backdrop-blur-xl border border-zinc-800/80 shadow-glass",
  "gold-accent":
    "bg-zinc-900/65 backdrop-blur-xl border border-gold/35 shadow-gold-sm",
  floating:
    "bg-zinc-900/75 backdrop-blur-2xl border border-zinc-700/60 shadow-glass",
};

const PADDING_STYLES = {
  none: "p-0",
  sm: "p-3.5",
  md: "p-5",
  lg: "p-6",
};

export function GlassCard({
  children,
  variant = "default",
  padding = "md",
  className,
  ...props
}: GlassCardProps) {
  return (
    <div
      className={cn(
        "rounded-2xl transition-colors duration-200",
        VARIANT_STYLES[variant],
        PADDING_STYLES[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
