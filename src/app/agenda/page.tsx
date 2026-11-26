import type { Metadata } from "next";
import { AgendaModule } from "@/components/features/agenda/agenda-module";

export const metadata: Metadata = {
  title: "Agenda & Frequência | LPS Personal",
  description:
    "Grade de atendimentos, saldo de reposição, calendário de constância com fotos e radar de retenção Offline-First.",
};

export default function AgendaPage() {
  return <AgendaModule />;
}
