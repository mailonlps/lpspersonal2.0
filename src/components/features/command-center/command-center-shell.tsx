"use client";

import { useEffect, useState } from "react";
import { Activity, CloudOff } from "lucide-react";
import { SplitWorkspace } from "@/components/features/command-center/split-workspace";
import { GlassCard } from "@/components/ui/glass-card";
import { LpsPulse } from "@/components/ui/lps-pulse";
import {
  readCachedTrainerProfile,
  resolveOfflineSafeTrainerSession,
} from "@/lib/supabase/offline-auth";

export function CommandCenterShell() {
  const [trainerName, setTrainerName] = useState<string>("Treinador LPS");
  const [trainerEmail, setTrainerEmail] = useState<string>("");
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

    const cached = readCachedTrainerProfile();
    if (cached) {
      setTrainerName(cached.trainerName);
      setTrainerEmail(cached.email);
    }

    void resolveOfflineSafeTrainerSession().then(({ profile }) => {
      if (!active || !profile) return;
      setTrainerName(profile.trainerName);
      setTrainerEmail(profile.email);
    });

    function handleOnline() {
      setIsOnline(true);
    }
    function handleOffline() {
      setIsOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <div className="space-y-8">
      {/* Top Command Header (App Shell Offline-First) */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <Activity className="h-3.5 w-3.5" />
            <span>
              {trainerEmail
                ? `Sessão Autenticada • ${trainerEmail}`
                : "Sessão Autenticada • App Shell Ativo"}
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Sala de Comando • {trainerName}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Telemetria Offline-First integrada ao Dexie.js e Supabase. Gerencie
            atletas no Desktop e execute séries no Chão de Fábrica Mobile.
          </p>
        </div>

        <GlassCard
          padding="sm"
          className="flex items-center gap-3.5 self-start sm:self-auto"
        >
          {isOnline ? (
            <LpsPulse size="sm" />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-400">
              <CloudOff className="h-4 w-4" />
            </div>
          )}
          <div className="pr-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">
              {isOnline ? "Pulso LPS Ativo" : "Modo Offline Ativo"}
            </p>
            <p className="text-xs text-zinc-400">
              {isOnline
                ? "Dexie + Supabase Sincronizados"
                : "Operando via Cache Local Seguro"}
            </p>
          </div>
        </GlassCard>
      </header>

      <section aria-label="Área de Gestão de Alunos e Execução">
        <SplitWorkspace
          initialAthletes={[]}
          initialExercises={[]}
          student={null}
          athletesCount={0}
          todaySessionsCount={0}
          activeWorkoutsCount={0}
          complianceRate={null}
          trainerName={trainerName}
        />
      </section>
    </div>
  );
}
