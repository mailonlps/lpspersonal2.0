"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  Video,
  XCircle,
} from "lucide-react";
import { useAthleteSelection } from "@/components/features/navigation/app-shell";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { setLastSelectedAthleteOffline } from "@/lib/dexie";
import {
  addDaysToIsoDate,
  buildWhatsAppMessageUrl,
  deleteAppointmentOfflineFirst,
  getFirstName,
  getWeekDatesMondayToSunday,
  parseIsoToLocalDate,
  updateAppointmentOfflineFirst,
} from "@/lib/supabase/agenda";
import {
  notifyAthleteSelected,
  saveSelectedAthleteId,
} from "@/lib/supabase/athletes";
import {
  formatIsoDatePtBr,
  formatShortIsoDatePtBr,
  getLocalIsoDate,
} from "@/lib/supabase/exercise-logs";
import {
  formatWhatsAppTemplate,
  OPERATIONAL_DEFAULTS_UPDATED_EVENT,
  readOperationalDefaultsSync,
  type OperationalDefaults,
} from "@/lib/supabase/trainer-profile";
import type {
  AppointmentRecord,
  AppointmentStatus,
  AthleteRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

type ScheduleViewMode = "day" | "week";

interface ScheduleTabProps {
  appointments: AppointmentRecord[];
  athletes: AthleteRecord[];
  onOpenNewModal: (opts?: {
    date?: string;
    startTime?: string;
    isBlock?: boolean;
    athleteId?: string;
  }) => void;
  onOpenEditModal: (appointment: AppointmentRecord) => void;
  onToast: (message: string, submessage?: string, tone?: "default" | "success" | "danger") => void;
}

const STANDARD_DAY_HOURS = Array.from({ length: 16 }, (_, idx) => {
  const hour = idx + 6; // 06:00 -> 21:00
  return `${String(hour).padStart(2, "0")}:00`;
});

const SHORT_WEEKDAYS_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FULL_WEEKDAYS_PT = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const STATUS_META: Record<
  AppointmentStatus,
  { label: string; badgeClass: string }
> = {
  scheduled: {
    label: "Agendado",
    badgeClass: "border-zinc-700 bg-zinc-900 text-zinc-300",
  },
  completed: {
    label: "Concluído",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  missed: {
    label: "Falta",
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-300",
  },
  rescheduled: {
    label: "Remarcar",
    badgeClass: "border-amber-500/35 bg-amber-500/10 text-amber-300",
  },
};

export function ScheduleTab({
  appointments,
  athletes,
  onOpenNewModal,
  onOpenEditModal,
  onToast,
}: ScheduleTabProps) {
  const router = useRouter();
  const athleteSelection = useAthleteSelection();

  const todayIso = getLocalIsoDate();
  const [viewMode, setViewMode] = useState<ScheduleViewMode>("day");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [busyAppointmentId, setBusyAppointmentId] = useState<string | null>(
    null
  );
  const [pendingDelete, setPendingDelete] = useState<AppointmentRecord | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [operationalDefaults, setOperationalDefaults] =
    useState<OperationalDefaults>(() => readOperationalDefaultsSync());

  useEffect(() => {
    setOperationalDefaults(readOperationalDefaultsSync());
    function handleDefaultsUpdated() {
      setOperationalDefaults(readOperationalDefaultsSync());
    }
    window.addEventListener(
      OPERATIONAL_DEFAULTS_UPDATED_EVENT,
      handleDefaultsUpdated
    );
    return () => {
      window.removeEventListener(
        OPERATIONAL_DEFAULTS_UPDATED_EVENT,
        handleDefaultsUpdated
      );
    };
  }, []);

  const athleteMap = useMemo(() => {
    const map = new Map<string, AthleteRecord>();
    for (const a of athletes) {
      map.set(a.id, a);
    }
    return map;
  }, [athletes]);

  // Contador global de reposições pendentes (aulas marcadas como "rescheduled") por aluno
  const makeupBalanceMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const apt of appointments) {
      if (!apt.is_block && apt.athlete_id && apt.status === "rescheduled") {
        counts.set(apt.athlete_id, (counts.get(apt.athlete_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [appointments]);

  const athletesWithPendingMakeups = useMemo(() => {
    const items: Array<{ athlete: AthleteRecord; count: number }> = [];
    Array.from(makeupBalanceMap.entries()).forEach(([id, count]) => {
      const athlete = athleteMap.get(id);
      if (athlete && athlete.status === "ativo" && count > 0) {
        items.push({ athlete, count });
      }
    });
    return items.sort((a, b) => b.count - a.count);
  }, [makeupBalanceMap, athleteMap]);

  const weekDates = useMemo(
    () => getWeekDatesMondayToSunday(selectedDate),
    [selectedDate]
  );

  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const apt of appointments) {
      const d = apt.appointment_date.slice(0, 10);
      const bucket = map.get(d);
      if (bucket) {
        bucket.push(apt);
      } else {
        map.set(d, [apt]);
      }
    }
    Array.from(map.values()).forEach((bucket) => {
      bucket.sort((a, b) => a.start_time.localeCompare(b.start_time));
    });
    return map;
  }, [appointments]);

  const dayAppointments = useMemo(
    () => appointmentsByDate.get(selectedDate) ?? [],
    [appointmentsByDate, selectedDate]
  );

  function handleStepDate(direction: -1 | 1) {
    const stepDays = viewMode === "week" ? 7 * direction : direction;
    setSelectedDate((prev) => addDaysToIsoDate(prev, stepDays));
  }

  async function handleQuickStatus(
    apt: AppointmentRecord,
    nextStatus: AppointmentStatus
  ) {
    if (busyAppointmentId) return;
    setBusyAppointmentId(apt.id);

    const targetStatus: AppointmentStatus =
      apt.status === nextStatus ? "scheduled" : nextStatus;

    const { autoCreatedCheckin, error } = await updateAppointmentOfflineFirst(
      apt.id,
      { status: targetStatus }
    );

    setBusyAppointmentId(null);

    if (error) {
      onToast("Falha ao atualizar status.", error, "danger");
      return;
    }

    const athleteName = apt.athlete_id
      ? (athleteMap.get(apt.athlete_id)?.name ?? "Aluno")
      : (apt.title ?? "Horário");

    if (targetStatus === "completed") {
      onToast(
        `Treino de ${athleteName} concluído.`,
        autoCreatedCheckin
          ? "Check-in presencial registado automaticamente em Frequência."
          : "Status sincronizado na Agenda.",
        "success"
      );
    } else if (targetStatus === "rescheduled") {
      onToast(
        `Aula de ${athleteName} marcada para reposição.`,
        "Saldo de reposições atualizado.",
        "default"
      );
    } else if (targetStatus === "missed") {
      onToast(`Falta registada para ${athleteName}.`, undefined, "default");
    } else {
      onToast(`Agendamento de ${athleteName} restaurado para Agendado.`);
    }
  }

  function handleStartWorkout(apt: AppointmentRecord) {
    if (!apt.athlete_id) return;
    const athlete = athleteMap.get(apt.athlete_id);
    saveSelectedAthleteId(apt.athlete_id);
    void setLastSelectedAthleteOffline(apt.athlete_id);
    athleteSelection?.selectAthlete(apt.athlete_id, athlete);
    notifyAthleteSelected(apt.athlete_id, athlete);
    router.push("/factory-floor");
  }

  function handleWhatsAppConfirm(apt: AppointmentRecord) {
    if (!apt.athlete_id) return;
    const athlete = athleteMap.get(apt.athlete_id);
    if (!athlete?.telefone) {
      onToast(
        `${athlete?.name ?? "Este aluno"} não possui telefone registado no CRM.`,
        "Adicione o número na aba Atletas & Alunos para confirmar via WhatsApp.",
        "danger"
      );
      return;
    }

    const firstName = getFirstName(athlete.name);
    const isToday = apt.appointment_date === todayIso;
    const shortDate = formatShortIsoDatePtBr(apt.appointment_date);
    const rawTemplate = operationalDefaults.whatsappConfirmTemplate;
    const effectiveTemplate =
      !isToday && rawTemplate.includes("hoje às {hora}")
        ? rawTemplate.replace("hoje às {hora}", `dia ${shortDate} às {hora}`)
        : rawTemplate;

    const message =
      formatWhatsAppTemplate(effectiveTemplate, {
        nome: firstName,
        hora: apt.start_time,
        data: shortDate,
      }) ||
      (isToday
        ? `Fala ${firstName}, confirmado nosso treino hoje às ${apt.start_time}?`
        : `Fala ${firstName}, confirmado nosso treino dia ${shortDate} às ${apt.start_time}?`);

    const url = buildWhatsAppMessageUrl(athlete.telefone, message);
    if (!url) {
      onToast(
        "Número de telefone inválido no perfil do aluno.",
        undefined,
        "danger"
      );
      return;
    }

    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleConfirmDelete(deleteFutureRecurrence: boolean) {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    const { error } = await deleteAppointmentOfflineFirst(pendingDelete, {
      deleteFutureRecurrence,
    });
    setIsDeleting(false);

    if (error) {
      onToast("Erro ao remover agendamento.", error, "danger");
      return;
    }

    setPendingDelete(null);
    onToast(
      deleteFutureRecurrence
        ? "Série recorrente removida da agenda."
        : "Horário removido da agenda."
    );
  }

  function renderAppointmentCard(apt: AppointmentRecord, compact = false) {
    const athlete = apt.athlete_id ? athleteMap.get(apt.athlete_id) : undefined;
    const makeupCount = apt.athlete_id
      ? (makeupBalanceMap.get(apt.athlete_id) ?? 0)
      : 0;
    const isBusy = busyAppointmentId === apt.id;
    const statusMeta = STATUS_META[apt.status] ?? STATUS_META.scheduled;

    if (apt.is_block) {
      return (
        <div
          key={apt.id}
          className={cn(
            "rounded-xl border border-zinc-800/90 bg-zinc-950/90 transition-colors",
            compact ? "p-2.5" : "p-3.5"
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                  <Lock className="h-3 w-3 text-zinc-400" />
                  <span>Bloqueado</span>
                </span>
                <span className="text-xs font-semibold tabular-nums text-zinc-400">
                  {apt.start_time} – {apt.end_time}
                </span>
                {apt.recurrence_group_id ? (
                  <Repeat
                    className="h-3 w-3 text-zinc-500"
                    aria-label="Bloqueio recorrente"
                  />
                ) : null}
              </div>
              <p className="mt-1.5 truncate text-sm font-semibold text-zinc-200">
                {apt.title || "Bloqueio de Horário"}
              </p>
              {apt.notes ? (
                <p className="mt-0.5 line-clamp-1 text-xs text-zinc-500">
                  {apt.notes}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onOpenEditModal(apt)}
                aria-label="Editar bloqueio"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setPendingDelete(apt)}
                aria-label="Excluir bloqueio"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-red-900/70 hover:text-red-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        key={apt.id}
        className={cn(
          "rounded-xl border transition-colors",
          apt.status === "completed"
            ? "border-emerald-500/25 bg-zinc-900/60"
            : apt.status === "missed"
              ? "border-red-900/40 bg-zinc-950/75"
              : apt.status === "rescheduled"
                ? "border-amber-500/30 bg-zinc-900/55"
                : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700",
          compact ? "p-2.5 space-y-2.5" : "p-3.5 space-y-3"
        )}
      >
        {/* Top Row: Time + Badges + Utility Actions */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-bold tabular-nums text-gold">
                <Clock className="h-3 w-3" />
                <span>
                  {apt.start_time} – {apt.end_time}
                </span>
              </span>

              <span
                className={cn(
                  "rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                  statusMeta.badgeClass
                )}
              >
                {statusMeta.label}
              </span>

              {apt.modality === "online" ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                  <Video className="h-2.5 w-2.5 text-gold" />
                  <span>Online</span>
                </span>
              ) : null}

              {apt.recurrence_group_id ? (
                <span
                  title="Horário fixo recorrente"
                  className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400"
                >
                  <Repeat className="h-2.5 w-2.5" />
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-bold text-zinc-100">
                {athlete?.name ?? "Aluno Removido"}
              </p>

              {makeupCount > 0 ? (
                <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  Reposição: {makeupCount}
                </span>
              ) : null}
            </div>

            {apt.notes ? (
              <p className="line-clamp-1 text-xs text-zinc-400">{apt.notes}</p>
            ) : null}
          </div>

          {/* WhatsApp Confirm + Edit + Delete */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => handleWhatsAppConfirm(apt)}
              title="Confirmar horário no WhatsApp"
              aria-label="Confirmar horário no WhatsApp"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-emerald-400 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/10"
            >
              <MessageCircle className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenEditModal(apt)}
              title="Editar agendamento"
              aria-label="Editar agendamento"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPendingDelete(apt)}
              title="Excluir agendamento"
              aria-label="Excluir agendamento"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-red-900/70 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Bottom Row: 1-Tap Status Actions + Shortcut Iniciar Treino */}
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5",
            compact && "flex-col items-stretch"
          )}
        >
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleQuickStatus(apt, "completed")}
              className={cn(
                "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
                apt.status === "completed"
                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-emerald-500/35 hover:text-emerald-300"
              )}
            >
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span className="truncate">Concluído</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleQuickStatus(apt, "missed")}
              className={cn(
                "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
                apt.status === "missed"
                  ? "border-red-500/45 bg-red-500/15 text-red-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-red-500/35 hover:text-red-300"
              )}
            >
              <XCircle className="h-3 w-3 shrink-0" />
              <span className="truncate">Falta</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleQuickStatus(apt, "rescheduled")}
              className={cn(
                "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
                apt.status === "rescheduled"
                  ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-amber-500/35 hover:text-amber-300"
              )}
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span className="truncate">Remarcar</span>
            </button>
          </div>

          {athlete ? (
            <button
              type="button"
              onClick={() => handleStartWorkout(apt)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
            >
              <Dumbbell className="h-3.5 w-3.5 shrink-0" />
              <span>Iniciar Treino</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // Constrói a grade horária do dia selecionado unindo horas padrão (06h-21h) e horas customizadas
  const dayTimelineSlots = useMemo(() => {
    const hourBuckets = new Map<string, AppointmentRecord[]>();
    for (const hourLabel of STANDARD_DAY_HOURS) {
      hourBuckets.set(hourLabel, []);
    }

    for (const apt of dayAppointments) {
      const hourPrefix = `${apt.start_time.slice(0, 2)}:00`;
      const existing = hourBuckets.get(hourPrefix);
      if (existing) {
        existing.push(apt);
      } else {
        hourBuckets.set(hourPrefix, [apt]);
      }
    }

    return Array.from(hourBuckets.entries()).sort(([hA], [hB]) =>
      hA.localeCompare(hB)
    );
  }, [dayAppointments]);

  const selectedDateObj = parseIsoToLocalDate(selectedDate);
  const selectedDayTitle = `${FULL_WEEKDAYS_PT[selectedDateObj.getDay()]}, ${formatIsoDatePtBr(selectedDate)}`;
  const isSelectedToday = selectedDate === todayIso;

  const occupiedCountOnDay = dayAppointments.length;
  const freeSlotsCountOnDay = dayTimelineSlots.filter(
    ([, items]) => items.length === 0
  ).length;

  return (
    <div className="space-y-4">
      {/* Barra de Controles: Navegação de Data + Alternador Dia/Semana + Ações */}
      <GlassCard
        padding="sm"
        className="border-zinc-800/85 bg-zinc-900/45 shadow-none"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Date Stepper */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
              <button
                type="button"
                onClick={() => handleStepDate(-1)}
                aria-label="Período anterior"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setSelectedDate(todayIso)}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-semibold transition-colors",
                  isSelectedToday
                    ? "bg-gold/15 text-gold"
                    : "text-zinc-300 hover:text-zinc-100"
                )}
              >
                Hoje
              </button>

              <button
                type="button"
                onClick={() => handleStepDate(1)}
                aria-label="Próximo período"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              aria-label="Escolher data da agenda"
              className="h-10 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3 text-xs font-semibold tabular-nums text-zinc-200 focus:border-gold focus:outline-none"
            />

            <div className="pl-1">
              <p className="text-sm font-bold text-zinc-100">
                {viewMode === "day"
                  ? selectedDayTitle
                  : `Semana • ${formatShortIsoDatePtBr(weekDates[0])} a ${formatShortIsoDatePtBr(weekDates[6])}`}
              </p>
              <p className="text-[11px] text-zinc-400">
                {viewMode === "day"
                  ? `${occupiedCountOnDay} ${occupiedCountOnDay === 1 ? "horário ocupado" : "horários ocupados"} • ${freeSlotsCountOnDay} janelas livres`
                  : "Destaque automático no dia atual e visão rápida da semana"}
              </p>
            </div>
          </div>

          {/* View Switcher (Dia | Semana) + Bloquear / Novo */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            <div
              role="group"
              aria-label="Alternar visão entre Dia e Semana"
              className="inline-flex rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === "day"}
                onClick={() => setViewMode("day")}
                className={cn(
                  "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  viewMode === "day"
                    ? "bg-gold text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                Dia
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "week"}
                onClick={() => setViewMode("week")}
                className={cn(
                  "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  viewMode === "week"
                    ? "bg-gold text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                Semana
              </button>
            </div>

            <div className="flex items-center gap-2">
              <GoldButton
                type="button"
                variant="secondary"
                icon={<Lock className="h-3.5 w-3.5" />}
                onClick={() =>
                  onOpenNewModal({ date: selectedDate, isBlock: true })
                }
                className="h-10 px-3.5 text-xs"
              >
                Bloquear Horário
              </GoldButton>

              <GoldButton
                type="button"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  onOpenNewModal({ date: selectedDate, isBlock: false })
                }
                className="h-10 px-4 text-xs shadow-none"
              >
                + Novo Horário
              </GoldButton>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Barra Discreta de Saldo de Reposição (quando existem aulas marcadas como Remarcar) */}
      {athletesWithPendingMakeups.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/40 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="font-semibold">Saldos de Reposição Pendentes:</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {athletesWithPendingMakeups.map(({ athlete, count }) => (
              <button
                key={athlete.id}
                type="button"
                onClick={() =>
                  onOpenNewModal({
                    date: selectedDate,
                    athleteId: athlete.id,
                    isBlock: false,
                  })
                }
                title="Clique para agendar reposição deste aluno"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition-colors hover:border-amber-400/50"
              >
                <span>{athlete.name}</span>
                <span className="rounded bg-zinc-950/70 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-amber-300">
                  {count}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* VISÃO SEMANA — Seletor de Dias Mobile + Grade 7 Colunas Desktop */}
      {viewMode === "week" ? (
        <div className="space-y-4">
          {/* Mobile Day Strip Selector (lg:hidden) */}
          <div className="grid grid-cols-7 gap-1.5 lg:hidden">
            {weekDates.map((iso) => {
              const dt = parseIsoToLocalDate(iso);
              const isToday = iso === todayIso;
              const isSelected = iso === selectedDate;
              const count = (appointmentsByDate.get(iso) ?? []).length;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDate(iso)}
                  className={cn(
                    "flex flex-col items-center rounded-xl border py-2 transition-colors",
                    isSelected
                      ? "border-gold bg-gold/15 text-gold"
                      : isToday
                        ? "border-gold/40 bg-zinc-900 text-zinc-100"
                        : "border-zinc-800/85 bg-zinc-950/80 text-zinc-400"
                  )}
                >
                  <span className="text-[10px] font-semibold uppercase">
                    {SHORT_WEEKDAYS_PT[dt.getDay()]}
                  </span>
                  <span className="mt-0.5 text-sm font-bold tabular-nums">
                    {iso.slice(8, 10)}
                  </span>
                  <span
                    className={cn(
                      "mt-1 rounded-full px-1.5 text-[9px] font-bold tabular-nums",
                      count > 0
                        ? "bg-zinc-800 text-zinc-200"
                        : "text-zinc-600"
                    )}
                  >
                    {count > 0 ? `${count}` : "—"}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop 7-Column Weekly Grid */}
          <div className="hidden gap-3 lg:grid lg:grid-cols-7">
            {weekDates.map((iso) => {
              const dt = parseIsoToLocalDate(iso);
              const isToday = iso === todayIso;
              const items = appointmentsByDate.get(iso) ?? [];

              return (
                <div
                  key={iso}
                  className={cn(
                    "flex min-h-[420px] flex-col rounded-2xl border p-3 transition-colors",
                    isToday
                      ? "border-gold/50 bg-zinc-900/65"
                      : "border-zinc-800/85 bg-zinc-900/35"
                  )}
                >
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "text-xs font-bold uppercase tracking-wider",
                            isToday ? "text-gold" : "text-zinc-400"
                          )}
                        >
                          {SHORT_WEEKDAYS_PT[dt.getDay()]}
                        </span>
                        {isToday ? (
                          <span className="rounded border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-gold">
                            Hoje
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-zinc-100">
                        {formatShortIsoDatePtBr(iso)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onOpenNewModal({ date: iso, isBlock: false })
                      }
                      title={`Novo agendamento em ${formatIsoDatePtBr(iso)}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3 flex-1 space-y-2.5">
                    {items.length === 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenNewModal({ date: iso, isBlock: false })
                        }
                        className="flex h-24 w-full flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800/80 bg-zinc-950/40 px-2 text-center text-xs text-zinc-500 transition-colors hover:border-zinc-700 hover:text-zinc-300"
                      >
                        <span>Dia livre</span>
                        <span className="mt-0.5 text-[10px] text-gold">
                          + Agendar
                        </span>
                      </button>
                    ) : (
                      items.map((apt) => renderAppointmentCard(apt, true))
                    )}
                  </div>

                  <div className="mt-3 border-t border-zinc-800/60 pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(iso);
                        setViewMode("day");
                      }}
                      className="text-[11px] font-medium text-zinc-400 hover:text-gold"
                    >
                      Ver grade de horários ({16 - Math.min(16, items.length)}{" "}
                      livres)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Grade Horária do Dia (Exibida sempre na Visão Dia, e no Mobile abaixo do seletor da Semana) */}
      <div className={cn(viewMode === "week" ? "lg:hidden" : "block")}>
        <GlassCard
          padding="md"
          className={cn(
            "space-y-2.5 border-zinc-800/85 bg-zinc-900/40 shadow-none",
            isSelectedToday && "border-gold/30"
          )}
        >
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-zinc-100">
                Grade de Horários • {formatIsoDatePtBr(selectedDate)}
              </span>
              {isSelectedToday ? (
                <span className="rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
                  Dia Atual
                </span>
              ) : null}
            </div>
            <span className="text-xs text-zinc-400">
              06:00 às 21:00
            </span>
          </div>

          <div className="divide-y divide-zinc-800/60">
            {dayTimelineSlots.map(([hourLabel, slotItems]) => {
              const isOccupied = slotItems.length > 0;

              return (
                <div
                  key={hourLabel}
                  className="grid grid-cols-1 gap-2 py-2.5 sm:grid-cols-12 sm:items-start sm:gap-4"
                >
                  <div className="flex items-center justify-between sm:col-span-2 sm:pt-2">
                    <span
                      className={cn(
                        "text-xs font-bold tabular-nums",
                        isOccupied ? "text-gold" : "text-zinc-500"
                      )}
                    >
                      {hourLabel}
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium sm:hidden",
                        isOccupied
                          ? "bg-gold/10 text-gold"
                          : "text-zinc-600"
                      )}
                    >
                      {isOccupied ? "Ocupado" : "Livre"}
                    </span>
                  </div>

                  <div className="space-y-2 sm:col-span-10">
                    {isOccupied ? (
                      slotItems.map((apt) => renderAppointmentCard(apt, false))
                    ) : (
                      <div className="flex items-center justify-between rounded-xl border border-dashed border-zinc-800/75 bg-zinc-950/35 px-3.5 py-2 transition-colors hover:border-zinc-700/80">
                        <span className="text-xs text-zinc-500">
                          Horário livre disponível
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenNewModal({
                                date: selectedDate,
                                startTime: hourLabel,
                                isBlock: true,
                              })
                            }
                            className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-300"
                          >
                            Bloquear
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenNewModal({
                                date: selectedDate,
                                startTime: hourLabel,
                                isBlock: false,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:border-gold/40 hover:text-gold"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Agendar</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      </div>

      {/* Modal de Exclusão (com suporte a Recorrência) */}
      <AnimatePresence>
        {pendingDelete ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-apt-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isDeleting) setPendingDelete(null);
              }}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative z-10 w-full max-w-md"
            >
              <GlassCard
                padding="lg"
                className="border-zinc-800 bg-zinc-950 shadow-2xl"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-900/60 bg-red-950/40 text-red-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3
                      id="delete-apt-title"
                      className="text-base font-bold text-zinc-100"
                    >
                      Remover este horário da agenda?
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                      Horário de{" "}
                      <strong className="text-zinc-200">
                        {pendingDelete.start_time} – {pendingDelete.end_time}
                      </strong>{" "}
                      em {formatIsoDatePtBr(pendingDelete.appointment_date)}.
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-col gap-2">
                  {pendingDelete.recurrence_group_id ? (
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDelete(true)}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-red-800/80 bg-red-950/70 px-4 text-xs font-semibold text-red-200 transition-colors hover:bg-red-900/60 disabled:opacity-50"
                    >
                      Excluir este e os próximos da recorrência
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleConfirmDelete(false)}
                    className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-100 transition-colors hover:border-red-800/70 hover:text-red-300 disabled:opacity-50"
                  >
                    {pendingDelete.recurrence_group_id
                      ? "Excluir apenas esta data"
                      : "Confirmar Exclusão"}
                  </button>

                  <GoldButton
                    type="button"
                    variant="ghost"
                    disabled={isDeleting}
                    onClick={() => setPendingDelete(null)}
                    className="w-full text-xs"
                  >
                    Cancelar
                  </GoldButton>
                </div>
              </GlassCard>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
