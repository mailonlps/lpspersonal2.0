import type { Metadata } from "next";
import { AthletesCrmModule } from "@/components/features/athletes/athletes-crm-module";

export const metadata: Metadata = {
  title: "Atletas & Alunos | LPS Personal",
  description:
    "CRM de alta performance com gestão clínica, tags, WhatsApp direto e sincronização Offline-First.",
};

export default function AthletesPage() {
  return <AthletesCrmModule initialAthletes={[]} trainerName="Treinador LPS" />;
}
