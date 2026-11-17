import { redirect } from "next/navigation";
import { AthletesCrmModule } from "@/components/features/athletes/athletes-crm-module";
import { fetchAllAthletesServer } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function AthletesPage() {
  const { user, trainerName, athletes } = await fetchAllAthletesServer();

  if (!user) {
    redirect("/auth");
  }

  return (
    <AthletesCrmModule initialAthletes={athletes} trainerName={trainerName} />
  );
}
