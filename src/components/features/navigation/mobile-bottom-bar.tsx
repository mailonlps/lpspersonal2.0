"use client";

import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { LPS_NAV_ITEMS } from "@/config/navigation";
import { cn } from "@/lib/utils";

export function MobileBottomBar() {
  const pathname = usePathname();
  const router = useRouter();
  const mobileItems = LPS_NAV_ITEMS.slice(0, 5);

  const activeId = pathname?.startsWith("/factory-floor")
    ? "gym-floor"
    : pathname?.startsWith("/athletes")
      ? "students"
      : pathname?.startsWith("/loads")
        ? "periodization"
        : pathname?.startsWith("/agenda")
          ? "schedule"
          : pathname?.startsWith("/settings")
            ? "settings"
            : "command-center";

  function handleNavigate(href: string) {
    router.push(href);
  }

  return (
    <nav
      aria-label="Navegação Chão de Fábrica"
      className="fixed inset-x-0 bottom-0 z-40 flex lg:hidden border-t border-zinc-800/90 bg-zinc-950/85 px-2 pb-3 pt-2 backdrop-blur-2xl"
    >
      <div className="mx-auto grid w-full max-w-md grid-cols-5 items-center gap-1">
        {mobileItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeId === item.id;

          if (item.isPrimaryAction) {
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.93 }}
                onClick={() => handleNavigate(item.href)}
                className="flex flex-col items-center justify-center"
              >
                <div
                  className={cn(
                    "flex h-14 w-14 items-center justify-center rounded-2xl border transition-all",
                    isActive
                      ? "border-gold-200 bg-gold text-zinc-950 shadow-gold-md"
                      : "border-gold/40 bg-zinc-900 text-gold"
                  )}
                >
                  <Icon className="h-6 w-6 stroke-[2.25]" />
                </div>
                <span className="mt-1 text-[10px] font-bold uppercase tracking-wider text-gold">
                  {item.shortLabel}
                </span>
              </motion.button>
            );
          }

          return (
            <motion.button
              key={item.id}
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => handleNavigate(item.href)}
              className={cn(
                "relative flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 transition-colors",
                isActive ? "text-gold" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              {isActive ? (
                <motion.span
                  layoutId="lps-mobile-tab-indicator"
                  className="absolute top-1 h-1 w-6 rounded-full bg-gold"
                />
              ) : null}
              <Icon className="h-5 w-5" />
              <span className="text-[11px] font-medium tracking-tight">
                {item.shortLabel}
              </span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
