import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoadsProgressionModule } from "@/components/features/loads/loads-progression-module";
import { fetchAllAthletesServer } from "@/lib/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cargas & Progressão | LPS Personal",
  description:
    "Histórico de cargas, recordes pessoais, tonelagem por sessão e evolução de força com arquitetura Offline-First.",
};

export default async function LoadsPage() {
  const { user, trainerName, athletes } = await fetchAllAthletesServer();

  if (!user) {
    redirect("/auth");
  }

  return (
    <LoadsProgressionModule
      initialAthletes={athletes}
      trainerName={trainerName}
    />
  );
}
