import type { Metadata } from "next";
import { LoadsProgressionModule } from "@/components/features/loads/loads-progression-module";

export const metadata: Metadata = {
  title: "Cargas & Progressão | LPS Personal",
  description:
    "Histórico de cargas, recordes pessoais, tonelagem por sessão e evolução de força com arquitetura Offline-First.",
};

export default function LoadsPage() {
  return (
    <LoadsProgressionModule
      initialAthletes={[]}
      trainerName="Treinador LPS"
    />
  );
}
