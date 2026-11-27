"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  EyeOff,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
  Wifi,
} from "lucide-react";
import {
  useAthleteSelection,
  type SidebarMode,
  type VisibleSidebarMode,
} from "@/components/features/navigation/app-shell";
import { LPS_NAV_ITEMS } from "@/config/navigation";
import {
  ATHLETE_SELECTED_EVENT,
  ATHLETES_UPDATED_EVENT,
  fetchAthletesFromSupabase,
  notifyAthleteSelected,
} from "@/lib/supabase/athletes";
import { getOfflineAthletes } from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import {
  clearCachedTrainerProfile,
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
  saveCachedTrainerProfileFromUser,
  TRAINER_PROFILE_UPDATED_EVENT,
  type CachedTrainerProfile,
} from "@/lib/supabase/offline-auth";
import { getCachedTrainerAvatarOffline } from "@/lib/media-storage";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

interface DesktopSidebarProps {
  sidebarMode: SidebarMode;
  lastVisibleMode: VisibleSidebarMode;
  initialAthletes?: AthleteRecord[];
  onToggleExpandCollapse: () => void;
  onHideSidebar: () => void;
  onRestoreSidebar: () => void;
}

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

export function DesktopSidebar({
  sidebarMode,
  lastVisibleMode,
  initialAthletes = [],
  onToggleExpandCollapse,
  onHideSidebar,
  onRestoreSidebar,
}: DesktopSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const athleteSelection = useAthleteSelection();
  const [trainerInfo, setTrainerInfo] = useState<{
    name: string;
    initials: string;
    subtitle: string;
    brandName: string;
    avatarSrc: string | null;
  }>({
    name: "Treinador LPS",
    initials: "LP",
    subtitle: "Sessão Ativa",
    brandName: "LPS",
    avatarSrc: null,
  });
  const [athletesList, setAthletesList] =
    useState<AthleteRecord[]>(initialAthletes);
  const [athletesCount, setAthletesCount] = useState<number>(
    initialAthletes.filter((item) => item.status === "ativo").length
  );
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    initialAthletes.find((item) => item.status === "ativo")?.id ?? ""
  );
  const [isCommandCenterFlyoutOpen, setIsCommandCenterFlyoutOpen] =
    useState<boolean>(false);
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);

  const isExpanded = sidebarMode === "expanded";
  const isCollapsed = sidebarMode === "collapsed";
  const isHidden = sidebarMode === "hidden";

  // Keep local state synchronized with global AthleteSelectionContext
  useEffect(() => {
    if (athleteSelection && athleteSelection.athletes.length > 0) {
      setAthletesList(athleteSelection.athletes);
      const activeOnly = athleteSelection.athletes.filter(
        (item) => item.status === "ativo"
      );
      setAthletesCount(activeOnly.length);
    }
    if (athleteSelection?.selectedAthleteId) {
      setSelectedAthleteId(athleteSelection.selectedAthleteId);
    }
  }, [athleteSelection?.athletes, athleteSelection?.selectedAthleteId]);

  useEffect(() => {
    const supabase = createClient();
    let isMounted = true;

    function applyCachedProfile(profile: CachedTrainerProfile) {
      const displayBrand =
        profile.brandName && profile.brandName !== "LPS Personal"
          ? profile.brandName
          : "LPS";
      setTrainerInfo((prev) => ({
        name: profile.trainerName,
        initials: profile.initials,
        subtitle: profile.email || "Sessão Autenticada",
        brandName: displayBrand,
        avatarSrc: profile.avatarUrl ?? prev.avatarSrc ?? null,
      }));
      if (profile.id) {
        void getCachedTrainerAvatarOffline(profile.id).then((offlineAvatar) => {
          if (!isMounted) return;
          if (offlineAvatar) {
            setTrainerInfo((prev) => ({
              ...prev,
              avatarSrc: offlineAvatar,
            }));
          } else if (!profile.avatarUrl) {
            setTrainerInfo((prev) => ({ ...prev, avatarSrc: null }));
          }
        });
      }
    }

    const cachedTrainer = readCachedTrainerProfile();
    if (cachedTrainer) {
      applyCachedProfile(cachedTrainer);
    }

    async function hydrateSidebarData() {
      const localActive = await getOfflineAthletes("ativo").catch(() => []);
      if (isMounted && localActive.length > 0) {
        setAthletesList(localActive);
        setAthletesCount(localActive.length);
        setSelectedAthleteId((prev) => prev || localActive[0].id);
      }

      const { profile } = await resolveOfflineSafeTrainerSession();
      if (isMounted && profile) {
        applyCachedProfile(profile);
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      const records = await fetchAthletesFromSupabase();
      if (isMounted && records.length > 0) {
        setAthletesList(records);
        const activeOnly = records.filter((item) => item.status === "ativo");
        setAthletesCount(activeOnly.length);
        if (activeOnly[0]) {
          setSelectedAthleteId((prev) => prev || activeOnly[0].id);
        }
      }
    }

    void hydrateSidebarData();

    function handleAthletesUpdated(event: Event) {
      const customEvent = event as CustomEvent<{ count: number }>;
      if (typeof customEvent.detail?.count === "number") {
        setAthletesCount(customEvent.detail.count);
      }
      void getOfflineAthletes("ativo").then((localActive) => {
        if (!isMounted) return;
        setAthletesList(localActive);
        setAthletesCount(localActive.length);
      });
    }

    function handleAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{ athleteId: string }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
      }
    }

    function handleTrainerProfileUpdated(event: Event) {
      const customEvent = event as CustomEvent<{
        profile?: CachedTrainerProfile;
      }>;
      const next = customEvent.detail?.profile ?? readCachedTrainerProfile();
      if (next && isMounted) {
        applyCachedProfile(next);
      }
    }

    window.addEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
    window.addEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
    window.addEventListener(
      TRAINER_PROFILE_UPDATED_EVENT,
      handleTrainerProfileUpdated
    );

    const authSubscription = supabase?.auth.onAuthStateChange(
      (_event, session) => {
        if (!isMounted) return;
        const user = session?.user;
        if (user) {
          const saved = saveCachedTrainerProfileFromUser(user);
          applyCachedProfile(saved);
        }
      }
    );

    return () => {
      isMounted = false;
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
      window.removeEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
      window.removeEventListener(
        TRAINER_PROFILE_UPDATED_EVENT,
        handleTrainerProfileUpdated
      );
      authSubscription?.data.subscription.unsubscribe();
    };
  }, []);

  // Close flyout automatically when sidebar enters Zen mode
  useEffect(() => {
    if (isHidden) {
      setIsCommandCenterFlyoutOpen(false);
    }
  }, [isHidden]);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);

    clearCachedTrainerProfile();

    const supabase = createClient();
    if (supabase) {
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : true;
      await Promise.race([
        supabase.auth.signOut({ scope: isOnline ? "global" : "local" }),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).catch(() => {});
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

    router.replace("/auth");
  }

  const activeAthletes = athletesList.filter((item) => item.status === "ativo");

  return (
    <>
      {/* FLOATING SEMI-TRANSPARENT ARROW WHEN SIDEBAR IS IN "OCULTO" (MODO ZEN) */}
      <AnimatePresence>
        {isHidden ? (
          <motion.button
            key="zen-restore-trigger"
            type="button"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.2 }}
            onClick={onRestoreSidebar}
            title={`Reabrir Menu Lateral (${
              lastVisibleMode === "collapsed" ? "Modo Colapsado" : "Modo Expandido"
            })`}
            aria-label="Reabrir menu lateral"
            className="fixed left-0 top-1/2 z-50 hidden -translate-y-1/2 items-center justify-center rounded-r-2xl border border-l-0 border-gold/40 bg-zinc-950/65 px-2 py-4 text-gold/80 shadow-lg backdrop-blur-md transition-all hover:bg-zinc-900/95 hover:px-3 hover:text-gold lg:flex"
          >
            <ChevronRight className="h-5 w-5" />
          </motion.button>
        ) : null}
      </AnimatePresence>

      {/* 3-STATE DESKTOP SIDEBAR (Expanded: w-64 | Collapsed: w-20 | Hidden: w-0 -translate-x-full) */}
      <aside
        aria-label="Navegação Sala de Comando"
        aria-hidden={isHidden}
        className={cn(
          "hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:flex-col border-r border-zinc-800/80 bg-zinc-950/95 backdrop-blur-2xl transition-all duration-300 ease-in-out",
          isExpanded && "lg:w-64 lg:translate-x-0 lg:opacity-100",
          isCollapsed && "lg:w-20 lg:translate-x-0 lg:opacity-100",
          isHidden &&
            "lg:w-0 lg:-translate-x-full lg:pointer-events-none lg:border-r-0 lg:opacity-0"
        )}
      >
        {/* Brand Identity Header + Expand/Collapse Toggle */}
        <div
          className={cn(
            "flex h-20 items-center border-b border-zinc-800/70 transition-all",
            isCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gold/50 bg-gold/10 text-gold shadow-gold-sm">
              {trainerInfo.avatarSrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={trainerInfo.avatarSrc}
                  alt={trainerInfo.brandName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-5 w-5" />
              )}
            </div>

            {isExpanded ? (
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-base font-bold tracking-wider text-zinc-100">
                    {trainerInfo.brandName}
                  </span>
                  <span className="shrink-0 rounded-md border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-gold">
                    PRO
                  </span>
                </div>
                <p className="truncate text-[11px] font-medium tracking-wide text-zinc-500">
                  Sala de Comando
                </p>
              </div>
            ) : null}
          </div>

          {isExpanded ? (
            <button
              type="button"
              onClick={onToggleExpandCollapse}
              title="Colapsar barra lateral (mostrar apenas ícones)"
              aria-label="Colapsar barra lateral"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Layout Control Bar when Collapsed (Expand Toggle) */}
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-1.5 border-b border-zinc-800/70 py-2.5">
            <button
              type="button"
              onClick={onToggleExpandCollapse}
              title="Expandir barra lateral (mostrar ícones e textos)"
              aria-label="Expandir barra lateral"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* Main Navigation List */}
        <nav
          className={cn(
            "flex-1 space-y-1.5 py-5",
            isCollapsed ? "px-2.5" : "px-3.5"
          )}
        >
          {isExpanded ? (
            <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
              Operação Tática
            </div>
          ) : null}

          {LPS_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isCommandCenterItem = item.id === "command-center";
            const isActive =
              item.id === "gym-floor"
                ? pathname?.startsWith("/factory-floor")
                : item.id === "students"
                  ? pathname?.startsWith("/athletes")
                  : item.id === "periodization"
                    ? pathname?.startsWith("/loads")
                    : item.id === "schedule"
                      ? pathname?.startsWith("/agenda")
                      : item.id === "settings"
                        ? pathname?.startsWith("/settings")
                        : item.id === "command-center" &&
                          !pathname?.startsWith("/factory-floor") &&
                          !pathname?.startsWith("/athletes") &&
                          !pathname?.startsWith("/loads") &&
                          !pathname?.startsWith("/agenda") &&
                          !pathname?.startsWith("/settings");
            const dynamicBadge =
              item.id === "students" ? String(athletesCount) : item.badge;

            return (
              <div
                key={item.id}
                className="relative"
                onMouseEnter={() => {
                  if (isCommandCenterItem) {
                    setIsCommandCenterFlyoutOpen(true);
                  }
                }}
                onMouseLeave={() => {
                  if (isCommandCenterItem) {
                    setIsCommandCenterFlyoutOpen(false);
                  }
                }}
              >
                <button
                  type="button"
                  title={isCollapsed ? item.label : undefined}
                  onClick={() => {
                    if (isCommandCenterItem) {
                      setIsCommandCenterFlyoutOpen((prev) => !prev);
                    }
                    if (pathname !== item.href) {
                      router.push(item.href);
                    }
                  }}
                  className={cn(
                    "group relative flex w-full items-center rounded-xl py-3 text-sm font-medium transition-colors",
                    isCollapsed
                      ? "justify-center px-2"
                      : "justify-between px-3.5",
                    isActive
                      ? "text-zinc-950"
                      : "text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-100"
                  )}
                >
                  {isActive ? (
                    <motion.span
                      layoutId="lps-sidebar-active-pill"
                      className="absolute inset-0 rounded-xl bg-gold shadow-gold-sm"
                      transition={{
                        type: "spring",
                        stiffness: 380,
                        damping: 32,
                      }}
                    />
                  ) : null}

                  <span
                    className={cn(
                      "relative z-10 flex items-center",
                      isCollapsed ? "justify-center" : "gap-3 min-w-0"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-transform group-hover:scale-105",
                        isActive
                          ? "text-zinc-950 stroke-[2.25]"
                          : "text-zinc-400 group-hover:text-gold"
                      )}
                    />
                    {isExpanded ? (
                      <span className="truncate">{item.label}</span>
                    ) : null}
                  </span>

                  {isExpanded ? (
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
                      {isCommandCenterItem ? (
                        <ChevronRight
                          className={cn(
                            "h-3.5 w-3.5 transition-transform",
                            isActive ? "text-zinc-950" : "text-zinc-400",
                            isCommandCenterFlyoutOpen && "translate-x-0.5"
                          )}
                        />
                      ) : null}
                    </span>
                  ) : null}
                </button>

                {/* FLYOUT MENU ANCHORED EXCLUSIVELY ON "SALA DE COMANDO" BUTTON */}
                {isCommandCenterItem ? (
                  <AnimatePresence>
                    {isCommandCenterFlyoutOpen ? (
                      <motion.div
                        initial={{ opacity: 0, x: -6, scale: 0.98 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: -6, scale: 0.98 }}
                        transition={{ duration: 0.15 }}
                        className="absolute left-full top-0 z-[100] pl-2.5"
                      >
                        <div className="w-80 rounded-2xl border border-gold/45 bg-zinc-950/95 p-3.5 shadow-2xl backdrop-blur-2xl">
                          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                            <div className="flex items-center gap-2">
                              <Users className="h-4 w-4 text-gold" />
                              <span className="text-xs font-bold uppercase tracking-wider text-gold">
                                Sala de Comando • Atletas ({activeAthletes.length})
                              </span>
                            </div>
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
                                      athleteSelection?.selectAthlete(
                                        athlete.id,
                                        athlete
                                      );
                                      notifyAthleteSelected(
                                        athlete.id,
                                        athlete
                                      );
                                      setIsCommandCenterFlyoutOpen(false);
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

        {/* Sidebar Footer: Layout Actions ("Ocultar Menu" / Modo Zen) & Trainer Session */}
        <div
          className={cn(
            "border-t border-zinc-800/80 space-y-2.5",
            isCollapsed ? "p-2.5" : "p-3.5"
          )}
        >
          {/* Botão "Ocultar Menu" (Modo Zen) */}
          <button
            type="button"
            onClick={onHideSidebar}
            title="Ocultar Menu (Modo Zen)"
            aria-label="Ocultar Menu"
            className={cn(
              "flex w-full items-center rounded-xl border border-zinc-800/90 bg-zinc-900/70 py-2 text-xs font-semibold text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold",
              isCollapsed ? "justify-center px-2" : "justify-center gap-2 px-3"
            )}
          >
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-gold" />
            {isExpanded ? <span>Ocultar Menu</span> : null}
          </button>

          {isExpanded ? (
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 font-medium text-zinc-300">
                  <Wifi className="h-3.5 w-3.5 text-gold" />
                  Supabase + Dexie
                </span>
                <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold">
                  Online
                </span>
              </div>
            </div>
          ) : null}

          <div
            className={cn(
              "flex items-center rounded-xl border border-zinc-800/60 bg-zinc-900/30",
              isCollapsed
                ? "flex-col justify-center gap-2 p-2"
                : "justify-between gap-2.5 px-3 py-2"
            )}
          >
            <button
              type="button"
              onClick={() => router.push("/settings")}
              title="Abrir Configurações & Perfil"
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gold/40 bg-zinc-900 text-xs font-bold text-gold transition-colors hover:border-gold"
            >
              {trainerInfo.avatarSrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={trainerInfo.avatarSrc}
                  alt={trainerInfo.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                trainerInfo.initials
              )}
            </button>

            {isExpanded ? (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-zinc-200">
                  {trainerInfo.name}
                </p>
                <p className="flex items-center gap-1 truncate text-[10px] text-zinc-500">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-gold" />
                  <span className="truncate">{trainerInfo.subtitle}</span>
                </p>
              </div>
            ) : null}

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
    </>
  );
}
