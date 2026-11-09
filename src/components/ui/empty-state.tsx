"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  badgeText?: string;
  title: string;
  description: string;
  actionLabel: string;
  actionIcon?: ReactNode;
  onAction?: () => void;
  secondaryActionLabel?: string;
  secondaryActionIcon?: ReactNode;
  onSecondaryAction?: () => void;
  size?: "default" | "fat-finger";
  variant?: "default" | "gold-accent";
  className?: string;
}

export function EmptyState({
  icon: Icon,
  badgeText,
  title,
  description,
  actionLabel,
  actionIcon,
  onAction,
  secondaryActionLabel,
  secondaryActionIcon,
  onSecondaryAction,
  size = "default",
  variant = "gold-accent",
  className,
}: EmptyStateProps) {
  return (
    <GlassCard
      variant={variant}
      padding="lg"
      className={cn(
        "relative flex flex-col items-center justify-center overflow-hidden text-center",
        className
      )}
    >
      {/* Subtle radial gold glow behind icon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 h-44 w-44 rounded-full bg-gold/10 blur-3xl"
      />

      <div className="relative z-10 flex max-w-md flex-col items-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/40 bg-zinc-950/90 text-gold shadow-gold-sm">
          <Icon className="h-6 w-6 stroke-[2]" />
        </div>

        {badgeText ? (
          <span className="mt-4 rounded-full border border-gold/30 bg-gold/10 px-3 py-0.5 text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
            {badgeText}
          </span>
        ) : null}

        <h3 className="mt-3 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          {title}
        </h3>

        <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
          {description}
        </p>

        <div className="mt-6 flex w-full flex-col items-center justify-center gap-3 sm:flex-row">
          <GoldButton
            type="button"
            variant="primary"
            size={size}
            icon={actionIcon}
            onClick={onAction}
            className={cn(size === "fat-finger" ? "w-full" : "w-full sm:w-auto")}
          >
            {actionLabel}
          </GoldButton>

          {secondaryActionLabel ? (
            <GoldButton
              type="button"
              variant="secondary"
              size={size}
              icon={secondaryActionIcon}
              onClick={onSecondaryAction}
              className={cn(
                size === "fat-finger" ? "w-full" : "w-full sm:w-auto"
              )}
            >
              {secondaryActionLabel}
            </GoldButton>
          ) : null}
        </div>
      </div>
    </GlassCard>
  );
}
