import type { Metadata } from "next";
import { SettingsModule } from "@/components/features/settings/settings-module";

export const metadata: Metadata = {
  title: "Configurações & Perfil | LPS Personal",
  description:
    "Perfil profissional, padrões operacionais, central offline e segurança de conta para Personal Trainers.",
};

export default function SettingsPage() {
  return <SettingsModule />;
}
