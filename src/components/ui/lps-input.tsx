import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LpsInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon?: LucideIcon;
  rightSlot?: ReactNode;
  hasError?: boolean;
}

export const LpsInput = forwardRef<HTMLInputElement, LpsInputProps>(
  ({ label, icon: Icon, rightSlot, hasError = false, className, id, ...props }, ref) => {
    return (
      <div className="space-y-1.5">
        <label
          htmlFor={id}
          className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
        >
          {label}
        </label>

        <div className="group relative flex items-center">
          {Icon ? (
            <span
              className={cn(
                "pointer-events-none absolute left-3.5 flex items-center justify-center transition-colors duration-200",
                hasError
                  ? "text-red-400"
                  : "text-zinc-500 group-focus-within:text-gold"
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
          ) : null}

          <input
            ref={ref}
            id={id}
            className={cn(
              "h-12 w-full rounded-xl border bg-zinc-950/90 text-sm text-zinc-100 placeholder:text-zinc-600 transition-all duration-200",
              "focus:border-gold focus:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-gold/20",
              "disabled:cursor-not-allowed disabled:opacity-50",
              Icon ? "pl-10" : "pl-4",
              rightSlot ? "pr-11" : "pr-4",
              hasError
                ? "border-red-900/80 focus:border-red-500 focus:ring-red-500/20"
                : "border-zinc-800/90 hover:border-zinc-700/90",
              className
            )}
            {...props}
          />

          {rightSlot ? (
            <div className="absolute right-3 flex items-center justify-center">
              {rightSlot}
            </div>
          ) : null}
        </div>
      </div>
    );
  }
);

LpsInput.displayName = "LpsInput";
