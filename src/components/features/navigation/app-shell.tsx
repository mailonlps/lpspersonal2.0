"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DesktopSidebar } from "@/components/features/navigation/desktop-sidebar";
import { MobileBottomBar } from "@/components/features/navigation/mobile-bottom-bar";
import { cn } from "@/lib/utils";

export type SidebarMode = "expanded" | "collapsed" | "hidden";
export type VisibleSidebarMode = "expanded" | "collapsed";

const SIDEBAR_MODE_STORAGE_KEY = "lps_sidebar_mode";
const SIDEBAR_LAST_VISIBLE_STORAGE_KEY = "lps_sidebar_last_visible";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const isFullScreenRoute = pathname?.startsWith("/auth");

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("expanded");
  const [lastVisibleMode, setLastVisibleMode] =
    useState<VisibleSidebarMode>("expanded");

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

  if (isFullScreenRoute) {
    return (
      <main className="min-h-screen w-full overflow-x-hidden bg-zinc-950">
        {children}
      </main>
    );
  }

  return (
    <div className="relative flex min-h-screen w-full max-w-full flex-col overflow-x-hidden lg:flex-row">
      {/* Desktop Navigation: 3-State Sidebar ("Expandido", "Colapsado", "Oculto / Modo Zen") */}
      <DesktopSidebar
        sidebarMode={sidebarMode}
        lastVisibleMode={lastVisibleMode}
        onToggleExpandCollapse={handleToggleExpandCollapse}
        onHideSidebar={handleHideSidebar}
        onRestoreSidebar={handleRestoreSidebar}
      />

      {/* Elastic Main Workspace Container (Zero Horizontal Overflow) */}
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

      {/* Mobile Navigation: Fixed Bottom Tab Bar ("Chão de Fábrica") */}
      <MobileBottomBar />
    </div>
  );
}
