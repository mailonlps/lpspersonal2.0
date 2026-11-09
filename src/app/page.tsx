import { redirect } from "next/navigation";
import { Activity } from "lucide-react";
import { SplitWorkspace } from "@/components/features/command-center/split-workspace";
import { GlassCard } from "@/components/ui/glass-card";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { getCommandCenterSnapshot } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const snapshot = await getCommandCenterSnapshot();

  if (!snapshot.user) {
    redirect("/auth");
  }

  return (
    <div className="space-y-8">
      {/* Top Command Header (Server Component consuming Supabase Auth session) */}
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <Activity className="h-3.5 w-3.5" />
            <span>Sessão Autenticada • {snapshot.trainerEmail}</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Sala de Comando • {snapshot.trainerName}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Telemetria em tempo real conectada ao Supabase. Gerencie atletas no
            Desktop e execute séries no Chão de Fábrica Mobile.
          </p>
        </div>

        <GlassCard
          padding="sm"
          className="flex items-center gap-3.5 self-start sm:self-auto"
        >
          <LpsPulse size="sm" />
          <div className="pr-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">
              Pulso LPS Ativo
            </p>
            <p className="text-xs text-zinc-400">Supabase SSR Sincronizado</p>
          </div>
        </GlassCard>
      </header>

      {/* Interactive Command Center KPIs, Split-Screen, Mobile Gym Floor & AddAthleteModal */}
      <section aria-label="Área de Gestão de Alunos e Execução">
        <SplitWorkspace
          initialAthletes={snapshot.athletes}
          initialExercises={snapshot.initialExercises}
          student={snapshot.activeStudent}
          athletesCount={snapshot.athletesCount}
          todaySessionsCount={snapshot.todaySessionsCount}
          activeWorkoutsCount={snapshot.activeWorkoutsCount}
          complianceRate={snapshot.complianceRate}
          trainerName={snapshot.trainerName}
        />
      </section>
    </div>
  );
}
