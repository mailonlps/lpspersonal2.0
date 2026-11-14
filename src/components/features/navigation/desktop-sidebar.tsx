"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronRight,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
  Wifi,
} from "lucide-react";
import { LPS_NAV_ITEMS } from "@/config/navigation";
import {
  ATHLETE_SELECTED_EVENT,
  ATHLETES_UPDATED_EVENT,
  fetchAthletesFromSupabase,
  notifyAthleteSelected,
} from "@/lib/supabase/athletes";
import { createClient } from "@/lib/supabase/client";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

function extractTrainerDisplay(
  email?: string,
  fullName?: string
): { name: string; initials: string; subtitle: string } {
  const cleanName =
    fullName && fullName.trim().length > 0
      ? fullName.trim()
      : email
        ? (email.split("@")[0] ?? "Treinador LPS")
            .replace(/[._-]+/g, " ")
            .replace(/\b\w/g, (char) => char.toUpperCase())
        : "Treinador LPS";

  const parts = cleanName.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : cleanName.slice(0, 2).toUpperCase() || "LP";

  return {
    name: cleanName,
    initials,
    subtitle: email ?? "Sessão Autenticada",
  };
}

export function DesktopSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const [activeId, setActiveId] = useState<string>("command-center");
  const [trainerInfo, setTrainerInfo] = useState<{
    name: string;
    initials: string;
    subtitle: string;
  }>({
    name: "Treinador LPS",
    initials: "LP",
    subtitle: "Sessão Ativa",
  });
  const [athletesList, setAthletesList] = useState<AthleteRecord[]>([]);
  const [athletesCount, setAthletesCount] = useState<number>(0);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>("");
  const [isStudentsFlyoutOpen, setIsStudentsFlyoutOpen] =
    useState<boolean>(false);
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;

    let isMounted = true;

    async function hydrateSidebarSession() {
      if (!supabase) return;
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!isMounted || !user) return;

      const metaName =
        typeof user.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : undefined;

      setTrainerInfo(extractTrainerDisplay(user.email, metaName));

      const records = await fetchAthletesFromSupabase();
      if (isMounted) {
        setAthletesList(records);
        const activeOnly = records.filter((item) => item.status === "ativo");
        setAthletesCount(activeOnly.length);
        if (activeOnly[0]) {
          setSelectedAthleteId((prev) => prev || activeOnly[0].id);
        }
      }
    }

    void hydrateSidebarSession();

    function handleAthletesUpdated(event: Event) {
      const customEvent = event as CustomEvent<{ count: number }>;
      if (typeof customEvent.detail?.count === "number") {
        setAthletesCount(customEvent.detail.count);
      }
      void fetchAthletesFromSupabase().then((records) => {
        if (!isMounted) return;
        setAthletesList(records);
      });
    }

    function handleAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{ athleteId: string }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
      }
    }

    window.addEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
    window.addEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      const user = session?.user;
      if (user) {
        const metaName =
          typeof user.user_metadata?.full_name === "string"
            ? user.user_metadata.full_name
            : undefined;
        setTrainerInfo(extractTrainerDisplay(user.email, metaName));
      }
    });

    return () => {
      isMounted = false;
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
      window.removeEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
      subscription.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);

    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
    }

    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("sb-")) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage cleanup errors
    }

    router.push("/auth");
    router.refresh();
  }

  const activeAthletes = athletesList.filter((item) => item.status === "ativo");

  return (
    <aside
      aria-label="Navegação Sala de Comando"
      className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-72 lg:flex-col border-r border-zinc-800/80 bg-zinc-950/90 backdrop-blur-2xl"
    >
      {/* Brand Identity Header */}
      <div className="flex h-20 items-center justify-between border-b border-zinc-800/70 px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/50 bg-gold/10 text-gold shadow-gold-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-wider text-zinc-100">
                LPS
              </span>
              <span className="rounded-md border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-gold">
                PRO
              </span>
            </div>
            <p className="text-[11px] font-medium tracking-wide text-zinc-500">
              Sala de Comando
            </p>
          </div>
        </div>
      </div>

      {/* Main Navigation List */}
      <nav className="flex-1 space-y-1.5 px-4 py-6">
        <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
          Operação Tática
        </div>

        {LPS_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isStudentsItem = item.id === "students";
          const isActive =
            item.id === "gym-floor"
              ? pathname?.startsWith("/factory-floor")
              : activeId === item.id && !pathname?.startsWith("/factory-floor");
          const dynamicBadge = isStudentsItem
            ? String(athletesCount)
            : item.badge;

          return (
            <div
              key={item.id}
              className="relative"
              onMouseEnter={() => {
                if (isStudentsItem) {
                  setIsStudentsFlyoutOpen(true);
                }
              }}
              onMouseLeave={() => {
                if (isStudentsItem) {
                  setIsStudentsFlyoutOpen(false);
                }
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (isStudentsItem) {
                    setIsStudentsFlyoutOpen((prev) => !prev);
                    return;
                  }
                  setActiveId(item.id);
                  router.push(item.href);
                }}
                className={cn(
                  "group relative flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-colors",
                  isActive
                    ? "text-zinc-950"
                    : "text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-100"
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="lps-sidebar-active-pill"
                    className="absolute inset-0 rounded-xl bg-gold shadow-gold-sm"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                ) : null}

                <span className="relative z-10 flex items-center gap-3">
                  <Icon
                    className={cn(
                      "h-4 w-4 transition-transform group-hover:scale-105",
                      isActive
                        ? "text-zinc-950 stroke-[2.25]"
                        : "text-zinc-400 group-hover:text-gold"
                    )}
                  />
                  <span>{item.label}</span>
                </span>

                <span className="relative z-10 flex items-center gap-1.5">
                  {dynamicBadge ? (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        isActive
                          ? "bg-zinc-950/20 text-zinc-950"
                          : "border border-zinc-800 bg-zinc-900 text-gold"
                      )}
                    >
                      {dynamicBadge}
                    </span>
                  ) : null}
                  {isStudentsItem ? (
                    <ChevronRight
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        isStudentsFlyoutOpen && "translate-x-0.5 text-gold"
                      )}
                    />
                  ) : null}
                </span>
              </button>

              {/* FLYOUT HOVER/CLICK MENU ANCHORED ON SIDEBAR "Gestão de Alunos" */}
              {isStudentsItem ? (
                <AnimatePresence>
                  {isStudentsFlyoutOpen ? (
                    <motion.div
                      initial={{ opacity: 0, x: -8, scale: 0.98 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -8, scale: 0.98 }}
                      transition={{ duration: 0.16 }}
                      className=" absolute left-full top-0 z-50 pl-2"
                    >
                      <div className="w-80 rounded-2xl border border-gold/45 bg-zinc-950/95 p-3.5 shadow-2xl backdrop-blur-2xl">
                        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                          <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-gold" />
                            <span className="text-xs font-bold uppercase tracking-wider text-gold">
                              Atletas Ativos ({activeAthletes.length})
                            </span>
                          </div>
                          <span className="text-[10px] font-medium text-zinc-400">
                            Clique para carregar
                          </span>
                        </div>

                        {activeAthletes.length === 0 ? (
                          <p className="py-5 text-center text-xs text-zinc-400">
                            Nenhum atleta ativo cadastrado.
                          </p>
                        ) : (
                          <div className="mt-2.5 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                            {activeAthletes.map((athlete) => {
                              const isCurrent =
                                selectedAthleteId === athlete.id;
                              return (
                                <button
                                  key={athlete.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedAthleteId(athlete.id);
                                    notifyAthleteSelected(athlete.id);
                                    setIsStudentsFlyoutOpen(false);
                                    if (pathname !== "/") {
                                      router.push("/");
                                    }
                                  }}
                                  className={cn(
                                    "flex w-full items-center justify-between gap-2.5 rounded-xl border p-2.5 text-left transition-all",
                                    isCurrent
                                      ? "border-gold bg-gold/15 shadow-gold-sm"
                                      : "border-zinc-800/80 bg-zinc-900/70 hover:border-gold/40 hover:bg-zinc-900"
                                  )}
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gold/40 bg-gold/10 text-[11px] font-bold text-gold">
                                      {athlete.name.slice(0, 2).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="truncate text-xs font-bold text-zinc-100">
                                        {athlete.name}
                                      </p>
                                      <p className="flex items-center gap-1 truncate text-[10px] text-zinc-400">
                                        <Mail className="h-2.5 w-2.5 shrink-0 text-zinc-500" />
                                        <span className="truncate">
                                          {athlete.email}
                                        </span>
                                      </p>
                                    </div>
                                  </div>

                                  {isCurrent ? (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-gold" />
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              ) : null}
            </div>
          );
        })}
      </nav>

      {/* Offline Storage / Sync Telemetry Footer */}
      <div className="border-t border-zinc-800/80 p-4 space-y-3">
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 font-medium text-zinc-300">
              <Wifi className="h-3.5 w-3.5 text-gold" />
              Supabase + Dexie
            </span>
            <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold">
              Online
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Sessão autenticada e sincronizada com o servidor.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-zinc-800/60 bg-zinc-900/30 px-3.5 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gold/40 bg-zinc-900 text-xs font-bold text-gold">
            {trainerInfo.initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-zinc-200">
              {trainerInfo.name}
            </p>
            <p className="flex items-center gap-1 truncate text-[11px] text-zinc-500">
              <ShieldCheck className="h-3 w-3 shrink-0 text-gold" />
              <span className="truncate">{trainerInfo.subtitle}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            title="Terminar Sessão"
            aria-label="Terminar Sessão"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
