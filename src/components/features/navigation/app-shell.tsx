"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { DesktopSidebar } from "@/components/features/navigation/desktop-sidebar";
import { MobileBottomBar } from "@/components/features/navigation/mobile-bottom-bar";
import { MobileHeaderDrawer } from "@/components/features/navigation/mobile-header-drawer";
import {
  ATHLETE_SELECTED_EVENT,
  ATHLETES_UPDATED_EVENT,
  areAthleteListsEqual,
  deduplicateAndSortAthletes,
  fetchAthletesFromSupabase,
  notifyAthleteSelected,
  readSavedSelectedAthleteId,
  resolvePreferredAthleteId,
  saveSelectedAthleteId,
} from "@/lib/supabase/athletes";
import { resolveOfflineSafeTrainerSession } from "@/lib/supabase/offline-auth";
import { fetchTrainerProfileFromSupabase } from "@/lib/supabase/trainer-profile";
import {
  flushOfflineQueueToSupabase,
  getOfflineAthletes,
} from "@/lib/dexie";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

export type SidebarMode = "expanded" | "collapsed" | "hidden";
export type VisibleSidebarMode = "expanded" | "collapsed";

const SIDEBAR_MODE_STORAGE_KEY = "lps_sidebar_mode";
const SIDEBAR_LAST_VISIBLE_STORAGE_KEY = "lps_sidebar_last_visible";

interface AthleteSelectionContextValue {
  athletes: AthleteRecord[];
  setAthletes: Dispatch<SetStateAction<AthleteRecord[]>>;
  selectedAthleteId: string;
  selectedAthlete: AthleteRecord | null;
  selectAthlete: (athleteId: string, athleteRecord?: AthleteRecord) => void;
  refreshAthletes: () => Promise<void>;
}

const AthleteSelectionContext =
  createContext<AthleteSelectionContextValue | null>(null);

export function useAthleteSelection(): AthleteSelectionContextValue | null {
  return useContext(AthleteSelectionContext);
}

interface AppShellProps {
  children: ReactNode;
  initialAthletes?: AthleteRecord[];
}

export function AppShell({ children, initialAthletes = [] }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isFullScreenRoute = pathname?.startsWith("/auth");

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("expanded");
  const [lastVisibleMode, setLastVisibleMode] =
    useState<VisibleSidebarMode>("expanded");

  const [athletes, setAthletes] = useState<AthleteRecord[]>(() =>
    deduplicateAndSortAthletes(initialAthletes)
  );
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(() =>
    resolvePreferredAthleteId(initialAthletes)
  );

  // Proteção de sessão resiliente Offline-First (nunca bloqueia nem expulsa sem rede)
  useEffect(() => {
    if (isFullScreenRoute) return;
    let active = true;

    void resolveOfflineSafeTrainerSession().then(({ isAuthenticated }) => {
      if (!active) return;
      if (!isAuthenticated) {
        router.replace("/auth");
      }
    });

    return () => {
      active = false;
    };
  }, [isFullScreenRoute, pathname, router]);

  const refreshAthletes = useCallback(async () => {
    // 1. Leitura local imediata do IndexedDB (0ms, funciona em modo avião)
    const localActive = await getOfflineAthletes("ativo").catch(() => []);
    if (localActive.length > 0) {
      const dedupedLocal = deduplicateAndSortAthletes(localActive);
      setAthletes((prev) =>
        areAthleteListsEqual(prev, dedupedLocal) ? prev : dedupedLocal
      );
      setSelectedAthleteId((prev) => {
        const preferred = resolvePreferredAthleteId(dedupedLocal, prev);
        if (preferred) {
          saveSelectedAthleteId(preferred);
        }
        return preferred;
      });
    }

    // 2. Pull em background somente quando online
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return;
    }

    const remoteAthletes = await fetchAthletesFromSupabase();
    const deduped = deduplicateAndSortAthletes(remoteAthletes);
    setAthletes((prev) => {
      if (areAthleteListsEqual(prev, deduped)) return prev;
      return deduped;
    });
    setSelectedAthleteId((prev) => {
      const preferred = resolvePreferredAthleteId(deduped, prev);
      if (preferred) {
        saveSelectedAthleteId(preferred);
      }
      return preferred;
    });
  }, []);

  const selectAthlete = useCallback(
    (athleteId: string, athleteRecord?: AthleteRecord) => {
      saveSelectedAthleteId(athleteId);
      setSelectedAthleteId(athleteId);
      if (athleteRecord) {
        setAthletes((prev) => {
          const merged = deduplicateAndSortAthletes([athleteRecord, ...prev]);
          if (areAthleteListsEqual(prev, merged)) return prev;
          return merged;
        });
      }
      notifyAthleteSelected(athleteId, athleteRecord);
    },
    []
  );

  // Sync SSR initialAthletes and localStorage lps_last_athlete on client mount
  useEffect(() => {
    const savedId = readSavedSelectedAthleteId();
    if (initialAthletes.length > 0) {
      const dedupedInitial = deduplicateAndSortAthletes(initialAthletes);
      setAthletes((prev) =>
        prev.length === 0
          ? dedupedInitial
          : areAthleteListsEqual(prev, dedupedInitial)
            ? prev
            : dedupedInitial
      );
      const preferred = resolvePreferredAthleteId(
        dedupedInitial,
        savedId || undefined
      );
      if (preferred) {
        setSelectedAthleteId(preferred);
        saveSelectedAthleteId(preferred);
      }
    } else if (savedId) {
      setSelectedAthleteId(savedId);
    }
  }, [initialAthletes]);

  // Hydrate active athletes and trainer profile from Dexie first, then Supabase in background
  useEffect(() => {
    void refreshAthletes();
    if (!isFullScreenRoute && typeof navigator !== "undefined" && navigator.onLine) {
      void fetchTrainerProfileFromSupabase();
    }

    function handleAthleteSelected(event: Event) {
      const customEvent = event as CustomEvent<{
        athleteId: string;
        athlete?: AthleteRecord;
      }>;
      if (customEvent.detail?.athleteId) {
        setSelectedAthleteId(customEvent.detail.athleteId);
      }
      if (customEvent.detail?.athlete) {
        const incoming = customEvent.detail.athlete;
        setAthletes((prev) => {
          const merged = deduplicateAndSortAthletes([incoming, ...prev]);
          if (areAthleteListsEqual(prev, merged)) return prev;
          return merged;
        });
      }
    }

    function handleAthletesUpdated() {
      void getOfflineAthletes("ativo").then((localActive) => {
        const deduped = deduplicateAndSortAthletes(localActive);
        setAthletes((prev) =>
          areAthleteListsEqual(prev, deduped) ? prev : deduped
        );
      });
    }

    function handleOnline() {
      void flushOfflineQueueToSupabase().then(() => {
        void refreshAthletes();
      });
    }

    window.addEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
    window.addEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener(ATHLETE_SELECTED_EVENT, handleAthleteSelected);
      window.removeEventListener(ATHLETES_UPDATED_EVENT, handleAthletesUpdated);
      window.removeEventListener("online", handleOnline);
    };
  }, [refreshAthletes]);

  // Hydrate saved layout preference on client mount
  useEffect(() => {
    try {
      const savedLast = window.localStorage.getItem(
        SIDEBAR_LAST_VISIBLE_STORAGE_KEY
      );
      if (savedLast === "expanded" || savedLast === "collapsed") {
        setLastVisibleMode(savedLast);
      }

      const savedMode = window.localStorage.getItem(SIDEBAR_MODE_STORAGE_KEY);
      if (
        savedMode === "expanded" ||
        savedMode === "collapsed" ||
        savedMode === "hidden"
      ) {
        setSidebarMode(savedMode);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  function persistSidebarState(
    nextMode: SidebarMode,
    nextLastVisible: VisibleSidebarMode
  ) {
    try {
      window.localStorage.setItem(SIDEBAR_MODE_STORAGE_KEY, nextMode);
      window.localStorage.setItem(
        SIDEBAR_LAST_VISIBLE_STORAGE_KEY,
        nextLastVisible
      );
    } catch {
      // Ignore storage write errors
    }
  }

  function handleToggleExpandCollapse() {
    const nextVisible: VisibleSidebarMode =
      sidebarMode === "collapsed" ? "expanded" : "collapsed";
    setSidebarMode(nextVisible);
    setLastVisibleMode(nextVisible);
    persistSidebarState(nextVisible, nextVisible);
  }

  function handleHideSidebar() {
    const currentVisible: VisibleSidebarMode =
      sidebarMode === "collapsed" ? "collapsed" : "expanded";
    setLastVisibleMode(currentVisible);
    setSidebarMode("hidden");
    persistSidebarState("hidden", currentVisible);
  }

  function handleRestoreSidebar() {
    setSidebarMode(lastVisibleMode);
    persistSidebarState(lastVisibleMode, lastVisibleMode);
  }

  const activeAthletes = useMemo(
    () => athletes.filter((item) => item.status === "ativo"),
    [athletes]
  );

  const selectedAthlete = useMemo(
    () =>
      athletes.find((item) => item.id === selectedAthleteId) ??
      activeAthletes[0] ??
      null,
    [athletes, activeAthletes, selectedAthleteId]
  );

  const contextValue = useMemo<AthleteSelectionContextValue>(
    () => ({
      athletes,
      setAthletes,
      selectedAthleteId: selectedAthlete?.id ?? selectedAthleteId,
      selectedAthlete,
      selectAthlete,
      refreshAthletes,
    }),
    [athletes, selectedAthlete, selectedAthleteId, selectAthlete, refreshAthletes]
  );

  if (isFullScreenRoute) {
    return (
      <AthleteSelectionContext.Provider value={contextValue}>
        <main className="min-h-screen w-full overflow-x-hidden bg-zinc-950">
          {children}
        </main>
      </AthleteSelectionContext.Provider>
    );
  }

  return (
    <AthleteSelectionContext.Provider value={contextValue}>
      <div className="relative flex min-h-screen w-full max-w-full flex-col overflow-x-hidden lg:flex-row">
        <DesktopSidebar
          sidebarMode={sidebarMode}
          lastVisibleMode={lastVisibleMode}
          initialAthletes={initialAthletes}
          onToggleExpandCollapse={handleToggleExpandCollapse}
          onHideSidebar={handleHideSidebar}
          onRestoreSidebar={handleRestoreSidebar}
        />

        <MobileHeaderDrawer initialAthletes={initialAthletes} />

        <main
          className={cn(
            "flex-1 w-full min-w-0 overflow-x-hidden pb-28 transition-[padding] duration-300 ease-in-out lg:pb-10",
            sidebarMode === "expanded" && "lg:pl-64",
            sidebarMode === "collapsed" && "lg:pl-20",
            sidebarMode === "hidden" && "lg:pl-0"
          )}
        >
          <div className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </div>
        </main>

        <MobileBottomBar />
      </div>
    </AthleteSelectionContext.Provider>
  );
}
