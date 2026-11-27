"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronRight,
  LogOut,
  Mail,
  Menu,
  ShieldCheck,
  Sparkles,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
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
  TRAINER_PROFILE_UPDATED_EVENT,
  type CachedTrainerProfile,
} from "@/lib/supabase/offline-auth";
import { getCachedTrainerAvatarOffline } from "@/lib/media-storage";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

interface MobileHeaderDrawerProps {
  initialAthletes?: AthleteRecord[];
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

export function MobileHeaderDrawer({
  initialAthletes = [],
}: MobileHeaderDrawerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const athleteSelection = useAthleteSelection();

  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);
  const [athletesList, setAthletesList] =
    useState<AthleteRecord[]>(initialAthletes);
  const [athletesCount, setAthletesCount] = useState<number>(
    initialAthletes.filter((item) => item.status === "ativo").length
  );
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    initialAthletes.find((item) => item.status === "ativo")?.id ?? ""
  );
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

  // Sync with global AthleteSelectionContext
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

  // Hydrate authenticated trainer profile and listen to global athlete events (Offline-Safe)
  useEffect(() => {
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

    async function hydrateMobileDrawer() {
      const localActive = await getOfflineAthletes("ativo").catch(() => []);
      if (isMounted && localActive.length > 0) {
        setAthletesList(localActive);
        setAthletesCount(localActive.length);
      }

      const { profile } = await resolveOfflineSafeTrainerSession();
      if (isMounted && profile) {
        applyCachedProfile(profile);
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }

      const remoteRecords = await fetchAthletesFromSupabase();
      if (isMounted && remoteRecords.length > 0) {
        setAthletesList(remoteRecords);
        setAthletesCount(
          remoteRecords.filter((item) => item.status === "ativo").length
        );
      }
    }

    void hydrateMobileDrawer();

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

    return () => {
      isMounted = false;
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
      window.removeEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
      window.removeEventListener(
        TRAINER_PROFILE_UPDATED_EVENT,
        handleTrainerProfileUpdated
      );
    };
  }, []);

  // Close drawer on route change or Escape key
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isDrawerOpen) {
        setIsDrawerOpen(false);
      }
    }
    if (isDrawerOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDrawerOpen]);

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

    setIsDrawerOpen(false);
    router.replace("/auth");
  }

  const activeAthletes = athletesList.filter((item) => item.status === "ativo");

  const currentSectionLabel = pathname?.startsWith("/athletes")
    ? "Atletas & Alunos"
    : pathname?.startsWith("/factory-floor")
      ? "Chão de Fábrica"
      : pathname?.startsWith("/loads")
        ? "Cargas & Progressão"
        : pathname?.startsWith("/agenda")
          ? "Agenda & Frequência"
          : pathname?.startsWith("/settings")
            ? "Configurações & Perfil"
            : "Sala de Comando";

  return (
    <>
      {/* MOBILE-ONLY TOP HEADER WITH HAMBURGER BUTTON */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-zinc-800/85 bg-zinc-950/90 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label="Abrir menu principal"
            aria-expanded={isDrawerOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-200 transition-colors hover:border-gold/50 hover:text-gold active:scale-95"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gold/45 bg-gold/10 text-gold">
              {trainerInfo.avatarSrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={trainerInfo.avatarSrc}
                  alt={trainerInfo.brandName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-bold tracking-wider text-zinc-100">
                  {trainerInfo.brandName}
                </span>
                <span className="shrink-0 rounded border border-gold/40 bg-gold/15 px-1 py-0.5 text-[9px] font-bold uppercase tracking-widest text-gold">
                  PRO
                </span>
              </div>
              <p className="truncate text-[11px] font-medium text-zinc-400">
                {currentSectionLabel}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => router.push("/settings")}
          aria-label="Abrir perfil e configurações"
          className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gold/40 bg-zinc-900 text-xs font-bold text-gold transition-colors hover:bg-gold/15"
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
      </header>

      {/* MOBILE LEFT SLIDE-OVER DRAWER */}
      <AnimatePresence>
        {isDrawerOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação completo"
            className="fixed inset-0 z-50 flex lg:hidden"
          >
            {/* Dark Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsDrawerOpen(false)}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            {/* Drawer Panel Sliding From Left */}
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="relative z-10 flex h-full w-[86%] max-w-xs flex-col border-r border-zinc-800/90 bg-zinc-950/95 shadow-2xl backdrop-blur-2xl"
            >
              {/* Drawer Brand Header */}
              <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-4">
                <div className="flex min-w-0 items-center gap-3">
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
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-base font-bold tracking-wider text-zinc-100">
                        {trainerInfo.brandName}
                      </span>
                      <span className="shrink-0 rounded-md border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-gold">
                        PRO
                      </span>
                    </div>
                    <p className="text-[11px] font-medium text-zinc-500">
                      Menu Completo
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  aria-label="Fechar menu"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Scrollable Drawer Body */}
              <div className="flex-1 space-y-5 overflow-y-auto px-3.5 py-4">
                {/* Complete Navigation Items (includes Configurações LPS & all desktop items) */}
                <nav className="space-y-1">
                  <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
                    Operação Tática
                  </p>

                  {LPS_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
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
                      item.id === "students"
                        ? String(athletesCount)
                        : item.badge;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsDrawerOpen(false);
                          if (pathname !== item.href) {
                            router.push(item.href);
                          }
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-colors",
                          isActive
                            ? "bg-gold text-zinc-950 font-bold shadow-gold-sm"
                            : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              isActive ? "text-zinc-950" : "text-gold"
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>

                        {dynamicBadge ? (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] font-bold",
                              isActive
                                ? "bg-zinc-950/20 text-zinc-950"
                                : "border border-zinc-800 bg-zinc-900 text-gold"
                            )}
                          >
                            {dynamicBadge}
                          </span>
                        ) : (
                          <ChevronRight
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              isActive ? "text-zinc-950" : "text-zinc-600"
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </nav>

                {/* Quick Athlete Switcher (Parity with Desktop Flyout Menu) */}
                <div className="space-y-2 border-t border-zinc-800/80 pt-4">
                  <div className="flex items-center justify-between px-2">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
                      <Users className="h-3.5 w-3.5 text-gold" />
                      Atleta Ativo ({activeAthletes.length})
                    </span>
                  </div>

                  {activeAthletes.length === 0 ? (
                    <p className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-3 text-xs text-zinc-500">
                      Nenhum atleta ativo cadastrado.
                    </p>
                  ) : (
                    <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                      {activeAthletes.map((athlete) => {
                        const isCurrent = selectedAthleteId === athlete.id;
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
                              notifyAthleteSelected(athlete.id, athlete);
                              setIsDrawerOpen(false);
                              if (pathname !== "/") {
                                router.push("/");
                              }
                            }}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-xl border p-2 text-left transition-colors",
                              isCurrent
                                ? "border-gold bg-gold/15"
                                : "border-zinc-800/80 bg-zinc-900/60 hover:border-gold/40"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-gold/40 bg-gold/10 text-[10px] font-bold text-gold">
                                {athlete.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-zinc-100">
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
              </div>

              {/* Drawer Footer: Authorization, Sync Status & Trainer Profile + Sign Out */}
              <div className="space-y-2.5 border-t border-zinc-800/80 p-3.5">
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

                <div className="flex items-center justify-between gap-2.5 rounded-xl border border-zinc-800/70 bg-zinc-900/40 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsDrawerOpen(false);
                      router.push("/settings");
                    }}
                    className="flex min-w-0 items-center gap-2.5 text-left"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gold/40 bg-zinc-950 text-xs font-bold text-gold">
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
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-zinc-100">
                        {trainerInfo.name}
                      </p>
                      <p className="flex items-center gap-1 truncate text-[10px] text-zinc-400">
                        <ShieldCheck className="h-3 w-3 shrink-0 text-gold" />
                        <span className="truncate">{trainerInfo.subtitle}</span>
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={isSigningOut}
                    title="Terminar Sessão"
                    aria-label="Terminar Sessão"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
