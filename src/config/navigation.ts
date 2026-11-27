import {
  Activity,
  CalendarClock,
  Dumbbell,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react";
import type { NavItem } from "@/types/lps";

export const LPS_NAV_ITEMS: NavItem[] = [
  {
    id: "command-center",
    label: "Sala de Comando",
    shortLabel: "Comando",
    href: "/",
    icon: LayoutDashboard,
  },
  {
    id: "students",
    label: "Atletas & Alunos",
    shortLabel: "Alunos",
    href: "/athletes",
    icon: Users,
  },
  {
    id: "gym-floor",
    label: "Chão de Fábrica",
    shortLabel: "Treinar",
    href: "/factory-floor",
    icon: Dumbbell,
    isPrimaryAction: true,
  },
  {
    id: "periodization",
    label: "Periodização & Carga",
    shortLabel: "Cargas",
    href: "/loads",
    icon: Activity,
  },
  {
    id: "schedule",
    label: "Agenda Presencial",
    shortLabel: "Agenda",
    href: "/agenda",
    icon: CalendarClock,
  },
  {
    id: "settings",
    label: "Configurações LPS",
    shortLabel: "Ajustes",
    href: "/settings",
    icon: Settings,
  },
];
