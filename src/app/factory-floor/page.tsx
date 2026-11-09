import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FactoryFloorView } from "@/components/features/factory-floor/factory-floor-view";
import { getCommandCenterSnapshot } from "@/lib/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chão de Fábrica (Mobile & Offline) | LPS Personal",
  description:
    "Interface mobile Fat-Finger e Swipe com suporte Offline-First via Dexie.js para execução de treinos no ginásio.",
};

export default async function FactoryFloorPage() {
  const snapshot = await getCommandCenterSnapshot();

  if (!snapshot.user) {
    redirect("/auth");
  }

  return (
    <FactoryFloorView
      initialAthletes={snapshot.athletes}
      initialExercises={snapshot.initialExercises}
      initialSelectedAthleteId={snapshot.activeStudent?.id}
      trainerName={snapshot.trainerName}
    />
  );
}
