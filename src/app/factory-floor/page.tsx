import type { Metadata } from "next";
import { FactoryFloorView } from "@/components/features/factory-floor/factory-floor-view";

export const metadata: Metadata = {
  title: "Chão de Fábrica (Mobile & Offline) | LPS Personal",
  description:
    "Interface mobile Fat-Finger e Swipe com suporte Offline-First via Dexie.js para execução de treinos no ginásio.",
};

export default function FactoryFloorPage() {
  return (
    <FactoryFloorView
      initialAthletes={[]}
      initialExercises={[]}
      trainerName="Treinador LPS"
    />
  );
}
