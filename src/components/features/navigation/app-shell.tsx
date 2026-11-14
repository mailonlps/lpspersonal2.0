"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DesktopSidebar } from "@/components/features/navigation/desktop-sidebar";
import { MobileBottomBar } from "@/components/features/navigation/mobile-bottom-bar";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const isFullScreenRoute = pathname?.startsWith("/auth");

  if (isFullScreenRoute) {
    return <main className="min-h-screen w-full bg-zinc-950">{children}</main>;
  }

  return (
    <div className="relative flex min-h-screen flex-col lg:flex-row">
      {/* Desktop Navigation: Fixed Left Sidebar ("Sala de Comando") */}
      <DesktopSidebar />

      {/* Main Workspace Container */}
      <main className="flex-1 pb-28 lg:pl-72 lg:pb-10">
        <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>

      {/* Mobile Navigation: Fixed Bottom Tab Bar ("Chão de Fábrica") */}
      <MobileBottomBar />
    </div>
  );
}
