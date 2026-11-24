import type { Metadata } from "next";
import { CommandCenterShell } from "@/components/features/command-center/command-center-shell";

export const metadata: Metadata = {
  title: "Sala de Comando | LPS Personal",
  description:
    "Prescrição biomecânica, telemetria e gestão integrada Offline-First para Personal Trainers.",
};

export default function HomePage() {
  return <CommandCenterShell />;
}
