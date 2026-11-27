"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Flame,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { lpsOfflineDb } from "@/lib/dexie";
import {
  addDaysToIsoDate,
  buildWhatsAppMessageUrl,
  deleteTrainingCheckinOfflineFirst,
  diffDaysBetweenIsoDates,
  getFirstName,
} from "@/lib/supabase/agenda";
import {
  formatIsoDatePtBr,
  getLocalIsoDate,
} from "@/lib/supabase/exercise-logs";
import {
  formatWhatsAppTemplate,
  OPERATIONAL_DEFAULTS_UPDATED_EVENT,
  readOperationalDefaultsSync,
  type OperationalDefaults,
} from "@/lib/supabase/trainer-profile";
import type {
  AthleteRecord,
  ExerciseLogRecord,
  TrainingCheckinRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface FrequencyTabProps {
  athletes: AthleteRecord[];
  checkins: TrainingCheckinRecord[];
  exerciseLogs: ExerciseLogRecord[];
  onOpenCheckinModal: (opts?: {
    athleteId?: string;
    date?: string;
    editingCheckin?: TrainingCheckinRecord | null;
  }) => void;
  onToast: (
    message: string,
    submessage?: string,
    tone?: "default" | "success" | "danger"
  ) => void;
}

const MONTH_NAMES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const CALENDAR_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function buildMonthGridCells(year: number, monthIndex: number): Array<{
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}> {
  const firstDayOfMonth = new Date(year, monthIndex, 1, 12, 0, 0);
  const jsWeekday = firstDayOfMonth.getDay(); // 0=Dom..6=Sab
  const leadingOffset = jsWeekday === 0 ? 6 : jsWeekday - 1; // Seg=0..Dom=6
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const totalCells = Math.ceil((leadingOffset + daysInMonth) / 7) * 7;
  const startCursor = new Date(year, monthIndex, 1 - leadingOffset, 12, 0, 0);

  const cells: Array<{
    isoDate: string;
    dayNumber: number;
    inCurrentMonth: boolean;
  }> = [];

  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(startCursor);
    dt.setDate(startCursor.getDate() + i);
    cells.push({
      isoDate: getLocalIsoDate(dt),
      dayNumber: dt.getDate(),
      inCurrentMonth: dt.getMonth() === monthIndex && dt.getFullYear() === year,
    });
  }

  return cells;
}

function computeCurrentStreakDays(
  uniqueSortedAscDates: string[],
  todayIso: string
): number {
  if (uniqueSortedAscDates.length === 0) return 0;
  const dateSet = new Set(uniqueSortedAscDates);
  const yesterdayIso = addDaysToIsoDate(todayIso, -1);

  let cursor = dateSet.has(todayIso)
    ? todayIso
    : dateSet.has(yesterdayIso)
      ? yesterdayIso
      : "";

  if (!cursor) return 0;

  let streak = 0;
  while (dateSet.has(cursor)) {
    streak += 1;
    cursor = addDaysToIsoDate(cursor, -1);
  }
  return streak;
}

export function FrequencyTab({
  athletes,
  checkins,
  exerciseLogs,
  onOpenCheckinModal,
  onToast,
}: FrequencyTabProps) {
  const todayIso = getLocalIsoDate();
  const initialNow = new Date();

  // "" representa "Todos os Alunos" (padrão exigido)
  const [selectedAthleteFilter, setSelectedAthleteFilter] =
    useState<string>("");
  const [viewYear, setViewYear] = useState<number>(initialNow.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialNow.getMonth());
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

  // Drawer de Dia (Modo Todos os Alunos) e Detalhe da Sessão
  const [selectedDayDrawerIso, setSelectedDayDrawerIso] = useState<
    string | null
  >(null);
  const [activeSessionDetail, setActiveSessionDetail] = useState<{
    checkin: TrainingCheckinRecord;
    fromDayList: boolean;
  } | null>(null);
  const [isDeletingCheckin, setIsDeletingCheckin] = useState<boolean>(false);

  // Cache local de fotos (mediaCache) para exibição instantânea 100% offline
  const [offlinePhotoMap, setOfflinePhotoMap] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    let active = true;

    async function hydrateOfflinePhotos() {
      try {
        const mediaRows = await lpsOfflineDb.mediaCache.toArray();
        if (!active) return;
        const map: Record<string, string> = {};
        for (const row of mediaRows) {
          if (row.exerciseId.startsWith("checkin-") && row.blobDataUrl) {
            const chkId = row.exerciseId.slice("checkin-".length);
            map[chkId] = row.blobDataUrl;
          }
        }
        setOfflinePhotoMap(map);
      } catch {
        // Ignore mediaCache read warnings
      }
    }

    void hydrateOfflinePhotos();
    return () => {
      active = false;
    };
  }, [checkins]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (activeSessionDetail) {
        setActiveSessionDetail(null);
      } else if (selectedDayDrawerIso) {
        setSelectedDayDrawerIso(null);
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [activeSessionDetail, selectedDayDrawerIso]);

  const athleteMap = useMemo(() => {
    const map = new Map<string, AthleteRecord>();
    for (const a of athletes) {
      map.set(a.id, a);
    }
    return map;
  }, [athletes]);

  const activeAthletes = useMemo(
    () => athletes.filter((a) => a.status === "ativo"),
    [athletes]
  );

  const selectedAthleteObj = useMemo(
    () =>
      selectedAthleteFilter
        ? (athleteMap.get(selectedAthleteFilter) ?? null)
        : null,
    [selectedAthleteFilter, athleteMap]
  );

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;

  const calendarCells = useMemo(
    () => buildMonthGridCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  // Check-ins filtrados conforme modo (Todos os Alunos vs Aluno Específico)
  const scopedCheckins = useMemo(() => {
    if (!selectedAthleteFilter) return checkins;
    return checkins.filter((c) => c.athlete_id === selectedAthleteFilter);
  }, [checkins, selectedAthleteFilter]);

  const checkinsByDate = useMemo(() => {
    const map = new Map<string, TrainingCheckinRecord[]>();
    for (const chk of scopedCheckins) {
      const d = chk.checkin_date.slice(0, 10);
      const bucket = map.get(d);
      if (bucket) {
        bucket.push(chk);
      } else {
        map.set(d, [chk]);
      }
    }
    return map;
  }, [scopedCheckins]);

  // KPIs para o Modo Aluno Específico
  const specificAthleteKpis = useMemo(() => {
    if (!selectedAthleteFilter) return null;

    const inMonth = scopedCheckins.filter((c) =>
      c.checkin_date.startsWith(monthPrefix)
    );
    const withTrainerCount = inMonth.filter(
      (c) => c.session_type === "with_trainer"
    ).length;
    const soloCount = inMonth.filter((c) => c.session_type === "solo").length;

    const allUniqueDatesAsc = Array.from(
      new Set(scopedCheckins.map((c) => c.checkin_date.slice(0, 10)))
    ).sort((a, b) => a.localeCompare(b));

    const streakDays = computeCurrentStreakDays(allUniqueDatesAsc, todayIso);
    const lastDate =
      allUniqueDatesAsc.length > 0
        ? allUniqueDatesAsc[allUniqueDatesAsc.length - 1]
        : null;

    return {
      monthTotal: inMonth.length,
      withTrainerCount,
      soloCount,
      streakDays,
      lastDate,
    };
  }, [selectedAthleteFilter, scopedCheckins, monthPrefix, todayIso]);

  // Radar de Alunos "Sumidos": ativos há > inactiveAlertDays dias sem registo em trainingCheckins OU exerciseLogs
  const alertDaysThreshold = operationalDefaults.inactiveAlertDays || 5;

  const missingAthletesRadar = useMemo(() => {
    const latestActivityByAthlete = new Map<string, string>();

    for (const chk of checkins) {
      const d = chk.checkin_date.slice(0, 10);
      const prev = latestActivityByAthlete.get(chk.athlete_id);
      if (!prev || d > prev) {
        latestActivityByAthlete.set(chk.athlete_id, d);
      }
    }

    for (const log of exerciseLogs) {
      const d = log.performed_date.slice(0, 10);
      const prev = latestActivityByAthlete.get(log.athlete_id);
      if (!prev || d > prev) {
        latestActivityByAthlete.set(log.athlete_id, d);
      }
    }

    const alerts: Array<{
      athlete: AthleteRecord;
      lastActivityDate: string | null;
      daysInactive: number;
    }> = [];

    for (const athlete of activeAthletes) {
      const lastDate = latestActivityByAthlete.get(athlete.id) ?? null;

      if (lastDate) {
        const diff = diffDaysBetweenIsoDates(lastDate, todayIso);
        if (diff > alertDaysThreshold) {
          alerts.push({
            athlete,
            lastActivityDate: lastDate,
            daysInactive: diff,
          });
        }
      } else {
        // Sem registos ainda: verifica se foi cadastrado há mais de alertDaysThreshold dias
        const createdIso = (athlete.created_at || todayIso).slice(0, 10);
        const daysSinceCreated = diffDaysBetweenIsoDates(createdIso, todayIso);
        if (daysSinceCreated > alertDaysThreshold) {
          alerts.push({
            athlete,
            lastActivityDate: null,
            daysInactive: daysSinceCreated,
          });
        }
      }
    }

    return alerts.sort((a, b) => b.daysInactive - a.daysInactive);
  }, [activeAthletes, checkins, exerciseLogs, todayIso, alertDaysThreshold]);

  function resolveCheckinPhotoSrc(
    chk: TrainingCheckinRecord
  ): string | null {
    return offlinePhotoMap[chk.id] || chk.photo_url || null;
  }

  function handleStepMonth(delta: -1 | 1) {
    const next = new Date(viewYear, viewMonth + delta, 1, 12, 0, 0);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function handleResetToCurrentMonth() {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
  }

  function handleDayCellClick(isoDate: string) {
    const dayItems = checkinsByDate.get(isoDate) ?? [];

    if (!selectedAthleteFilter) {
      // Modo Todos os Alunos -> abre o Drawer daquela data
      setSelectedDayDrawerIso(isoDate);
      return;
    }

    // Modo Aluno Específico -> se houver check-in no dia, abre o detalhe da sessão; senão abre modal de check-in
    if (dayItems.length > 0) {
      setActiveSessionDetail({
        checkin: dayItems[0],
        fromDayList: false,
      });
    } else {
      onOpenCheckinModal({
        athleteId: selectedAthleteFilter,
        date: isoDate,
      });
    }
  }

  function handleRadarWhatsApp(athlete: AthleteRecord, daysInactive: number) {
    if (!athlete.telefone) {
      onToast(
        `${athlete.name} não possui telefone registado no CRM.`,
        "Adicione o número na aba Atletas & Alunos.",
        "danger"
      );
      return;
    }

    const firstName = getFirstName(athlete.name);
    const msg =
      formatWhatsAppTemplate(operationalDefaults.whatsappReengageTemplate, {
        nome: firstName,
        dias: daysInactive,
      }) ||
      `Fala ${firstName}, tudo certo? Vi que faz uns dias sem treino por aqui, bora retomar?`;
    const url = buildWhatsAppMessageUrl(athlete.telefone, msg);
    if (!url) {
      onToast("Telefone inválido no perfil do aluno.", undefined, "danger");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleDeleteCheckin(checkin: TrainingCheckinRecord) {
    if (isDeletingCheckin) return;
    setIsDeletingCheckin(true);
    const { error } = await deleteTrainingCheckinOfflineFirst(checkin);
    setIsDeletingCheckin(false);

    if (error) {
      onToast("Falha ao excluir check-in.", error, "danger");
      return;
    }

    setActiveSessionDetail(null);
    onToast("Check-in removido do histórico.");
  }

  // Exercícios registados em exerciseLogs para o aluno + data do Detalhe da Sessão aberto
  const detailDayExerciseLogs = useMemo(() => {
    if (!activeSessionDetail) return [];
    const targetAthlete = activeSessionDetail.checkin.athlete_id;
    const targetDate = activeSessionDetail.checkin.checkin_date.slice(0, 10);
    return exerciseLogs.filter(
      (log) =>
        log.athlete_id === targetAthlete &&
        log.performed_date.slice(0, 10) === targetDate
    );
  }, [activeSessionDetail, exerciseLogs]);

  const dayDrawerCheckins = useMemo(() => {
    if (!selectedDayDrawerIso) return [];
    return (checkins || []).filter(
      (c) => c.checkin_date.slice(0, 10) === selectedDayDrawerIso
    );
  }, [checkins, selectedDayDrawerIso]);

  return (
    <div className="space-y-5">
      {/* Barra de Controles: Filtro de Aluno + Seletor Mensal + CTA Check-in */}
      <GlassCard
        padding="sm"
        className="border-zinc-800/85 bg-zinc-900/45 shadow-none"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          {/* Filtro no Topo: Todos os Alunos (Padrão) ou Aluno Específico */}
          <div className="w-full space-y-1.5 lg:max-w-sm">
            <label
              htmlFor="freq-athlete-filter"
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
            >
              <Users className="h-3.5 w-3.5 text-gold" />
              <span>Visão de Frequência</span>
            </label>
            <div className="relative">
              <select
                id="freq-athlete-filter"
                value={selectedAthleteFilter}
                onChange={(e) => {
                  setSelectedAthleteFilter(e.target.value);
                  setSelectedDayDrawerIso(null);
                  setActiveSessionDetail(null);
                }}
                className="h-10 w-full appearance-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 pl-3.5 pr-9 text-sm font-medium text-zinc-100 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
              >
                <option value="">Todos os Alunos (Visão Geral)</option>
                {activeAthletes.map((athlete) => (
                  <option key={athlete.id} value={athlete.id}>
                    {athlete.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            </div>
          </div>

          {/* Navegador do Mês + Botão + Registrar Check-in */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
            <div className="inline-flex items-center rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="Mês anterior"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleResetToCurrentMonth}
                className="min-w-[140px] px-3 py-1 text-center text-xs font-bold text-zinc-100 hover:text-gold"
              >
                {MONTH_NAMES_PT[viewMonth]} {viewYear}
              </button>

              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="Próximo mês"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <GoldButton
              type="button"
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() =>
                onOpenCheckinModal({
                  athleteId: selectedAthleteFilter || undefined,
                  date: todayIso,
                })
              }
              className="h-10 px-4 text-xs shadow-none"
            >
              + Registrar Check-in
            </GoldButton>
          </div>
        </div>
      </GlassCard>

      {/* 3 KPIs Limpos no Topo (Exibidos no Modo Aluno Específico) */}
      {selectedAthleteObj && specificAthleteKpis ? (
        <section
          aria-label="Indicadores de frequência do aluno"
          className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <GlassCard
            padding="md"
            className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Treinos no Mês
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-100 sm:text-3xl">
                  {specificAthleteKpis.monthTotal}
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-gold">
                <Calendar className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              {MONTH_NAMES_PT[viewMonth]} de {viewYear} •{" "}
              {selectedAthleteObj.name}
            </p>
          </GlassCard>

          <GlassCard
            padding="md"
            className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Com Personal / Solo
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-100 sm:text-3xl">
                  {specificAthleteKpis.withTrainerCount}{" "}
                  <span className="text-base font-normal text-zinc-500">/</span>{" "}
                  <span className="text-zinc-300">
                    {specificAthleteKpis.soloCount}
                  </span>
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-gold">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              {specificAthleteKpis.withTrainerCount} acompanhados •{" "}
              {specificAthleteKpis.soloCount} treinos solo
            </p>
          </GlassCard>

          <GlassCard
            padding="md"
            className="border-zinc-800/85 bg-zinc-900/50 shadow-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Sequência Atual
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-gold sm:text-3xl">
                  {specificAthleteKpis.streakDays}{" "}
                  <span className="text-sm font-semibold text-zinc-300">
                    {specificAthleteKpis.streakDays === 1 ? "dia" : "dias"}
                  </span>
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-gold">
                <Flame className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              {specificAthleteKpis.lastDate
                ? `Último check-in em ${formatIsoDatePtBr(specificAthleteKpis.lastDate)}`
                : "Nenhum check-in registado ainda"}
            </p>
          </GlassCard>
        </section>
      ) : null}

      {/* Calendário Mensal de Constância */}
      <GlassCard
        padding="md"
        className="space-y-3 border-zinc-800/85 bg-zinc-900/45 shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h2 className="text-base font-bold text-zinc-100">
              {selectedAthleteObj
                ? `Calendário de Fotos & Constância • ${selectedAthleteObj.name}`
                : "Calendário Geral de Frequência"}
            </h2>
            <p className="text-xs text-zinc-400">
              {selectedAthleteObj
                ? "Toque num dia marcado para abrir a foto, notas e cargas; ou num dia livre para registar check-in."
                : "Toque numa data para listar os alunos que treinaram naquele dia."}
            </p>
          </div>
        </div>

        {/* Cabeçalho Dias da Semana */}
        <div className="grid grid-cols-7 gap-1.5 text-center sm:gap-2">
          {CALENDAR_HEADERS.map((label) => (
            <div
              key={label}
              className="py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 sm:text-xs"
            >
              {label}
            </div>
          ))}
        </div>

        {/* Células do Mês */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {calendarCells.map((cell) => {
            const dayItems = checkinsByDate.get(cell.isoDate) ?? [];
            const hasCheckins = dayItems.length > 0;
            const isToday = cell.isoDate === todayIso;

            // Modo Aluno Específico
            if (selectedAthleteFilter) {
              const primaryCheckin = dayItems[0] ?? null;
              const photoSrc = primaryCheckin
                ? resolveCheckinPhotoSrc(primaryCheckin)
                : null;

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  onClick={() => handleDayCellClick(cell.isoDate)}
                  className={cn(
                    "group relative flex aspect-square flex-col justify-between overflow-hidden rounded-xl border p-1.5 text-left transition-all sm:h-24 sm:aspect-auto sm:p-2.5",
                    !cell.inCurrentMonth && "opacity-35",
                    hasCheckins
                      ? photoSrc
                        ? "border-gold/60 bg-zinc-950"
                        : "border-gold/45 bg-gold/10"
                      : isToday
                        ? "border-zinc-600 bg-zinc-900/70 hover:border-gold/40"
                        : "border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700"
                  )}
                >
                  {/* Miniatura da Foto do Check-in diretamente em cima do dia */}
                  {photoSrc ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photoSrc}
                        alt={`Check-in em ${formatIsoDatePtBr(cell.isoDate)}`}
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/80 via-zinc-950/20 to-zinc-950/85" />
                    </>
                  ) : null}

                  <div className="relative z-10 flex w-full items-center justify-between">
                    <span
                      className={cn(
                        "text-xs font-bold tabular-nums",
                        hasCheckins
                          ? "text-zinc-100"
                          : isToday
                            ? "text-gold"
                            : "text-zinc-400"
                      )}
                    >
                      {cell.dayNumber}
                    </span>

                    {hasCheckins && !photoSrc ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-gold" />
                    ) : null}
                  </div>

                  {primaryCheckin ? (
                    <div className="relative z-10 mt-auto">
                      <span
                        className={cn(
                          "inline-block truncate rounded px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider sm:text-[10px]",
                          primaryCheckin.session_type === "with_trainer"
                            ? "bg-zinc-950/85 text-gold"
                            : "bg-zinc-900/90 text-zinc-200"
                        )}
                      >
                        {primaryCheckin.session_type === "with_trainer"
                          ? "Personal"
                          : "Solo"}
                      </span>
                    </div>
                  ) : null}
                </button>
              );
            }

            // Modo Todos os Alunos
            return (
              <button
                key={cell.isoDate}
                type="button"
                onClick={() => handleDayCellClick(cell.isoDate)}
                className={cn(
                  "flex aspect-square flex-col justify-between rounded-xl border p-1.5 text-left transition-colors sm:h-24 sm:aspect-auto sm:p-2.5",
                  !cell.inCurrentMonth && "opacity-35",
                  hasCheckins
                    ? "border-zinc-700 bg-zinc-900/85 hover:border-gold/45"
                    : isToday
                      ? "border-gold/45 bg-zinc-900/60"
                      : "border-zinc-800/75 bg-zinc-950/55 hover:border-zinc-700"
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={cn(
                      "text-xs font-bold tabular-nums",
                      isToday
                        ? "text-gold"
                        : hasCheckins
                          ? "text-zinc-100"
                          : "text-zinc-400"
                    )}
                  >
                    {cell.dayNumber}
                  </span>
                  {isToday ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                  ) : null}
                </div>

                {hasCheckins ? (
                  <div className="mt-auto">
                    <span className="inline-flex items-center rounded-md border border-gold/30 bg-gold/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-gold">
                      <span className="sm:hidden">{dayItems.length}tr</span>
                      <span className="hidden sm:inline">
                        {dayItems.length}{" "}
                        {dayItems.length === 1 ? "treino" : "treinos"}
                      </span>
                    </span>
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Radar de Alunos "Sumidos" (> 5 dias sem registo em trainingCheckins ou exerciseLogs) */}
      <GlassCard
        padding="md"
        className="space-y-3.5 border-zinc-800/85 bg-zinc-900/45 shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-amber-400">
              <AlertCircle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-100 sm:text-base">
                Radar de Alunos &quot;Sumidos&quot; ({missingAthletesRadar.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Alunos ativos há mais de {alertDaysThreshold}{" "}
                {alertDaysThreshold === 1 ? "dia" : "dias"} sem registos em
                Check-ins ou Cargas
              </p>
            </div>
          </div>
        </div>

        {missingAthletesRadar.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-4 py-3.5 text-xs text-zinc-400">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Excelente retenção: todos os alunos ativos treinaram nos últimos{" "}
              {alertDaysThreshold}{" "}
              {alertDaysThreshold === 1 ? "dia" : "dias"}.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {missingAthletesRadar.map(
              ({ athlete, lastActivityDate, daysInactive }) => (
                <div
                  key={athlete.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-bold text-zinc-200">
                      {getInitials(athlete.name)}
                    </div>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedAthleteFilter(athlete.id)}
                        className="truncate text-left text-sm font-bold text-zinc-100 hover:text-gold"
                      >
                        {athlete.name}
                      </button>
                      <p className="text-xs text-zinc-400">
                        <span className="font-semibold text-amber-300">
                          {daysInactive} dias sem registo
                        </span>{" "}
                        •{" "}
                        {lastActivityDate
                          ? `Último: ${formatIsoDatePtBr(lastActivityDate)}`
                          : "Sem treinos registados"}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCheckinModal({
                          athleteId: athlete.id,
                          date: todayIso,
                        })
                      }
                      title="Registar check-in para este aluno"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold"
                    >
                      <Plus className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleRadarWhatsApp(athlete, daysInactive)
                      }
                      title="Chamar aluno no WhatsApp"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </GlassCard>

      {/* DRAWER 1: Lista de Alunos que Treinaram na Data (Modo Todos os Alunos) */}
      <AnimatePresence>
        {selectedDayDrawerIso && !activeSessionDetail ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Treinos em ${formatIsoDatePtBr(selectedDayDrawerIso)}`}
            className="fixed inset-0 z-50 flex justify-end"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedDayDrawerIso(null)}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">
                    Frequência do Dia
                  </p>
                  <h3 className="mt-0.5 text-lg font-bold text-zinc-100">
                    {formatIsoDatePtBr(selectedDayDrawerIso)}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDayDrawerIso(null)}
                  aria-label="Fechar painel"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-5">
                {dayDrawerCheckins.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-8 text-center">
                    <p className="text-sm font-medium text-zinc-300">
                      Nenhum check-in registado nesta data.
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Registe manualmente uma sessão presencial ou solo abaixo.
                    </p>
                  </div>
                ) : (
                  dayDrawerCheckins.map((chk) => {
                    const athlete = athleteMap.get(chk.athlete_id);
                    const photoSrc = resolveCheckinPhotoSrc(chk);

                    return (
                      <button
                        key={chk.id}
                        type="button"
                        onClick={() =>
                          setActiveSessionDetail({
                            checkin: chk,
                            fromDayList: true,
                          })
                        }
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/65 p-3.5 text-left transition-colors hover:border-gold/45"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {photoSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={photoSrc}
                              alt={athlete?.name ?? "Check-in"}
                              className="h-11 w-11 shrink-0 rounded-xl border border-zinc-700 object-cover"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-bold text-gold">
                              {getInitials(athlete?.name ?? "AL")}
                            </div>
                          )}

                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-zinc-100">
                              {athlete?.name ?? "Aluno"}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                                  chk.session_type === "with_trainer"
                                    ? "border-gold/35 bg-gold/10 text-gold"
                                    : "border-zinc-700 bg-zinc-950 text-zinc-300"
                                )}
                              >
                                {chk.session_type === "with_trainer" ? (
                                  <Users className="h-2.5 w-2.5" />
                                ) : (
                                  <User className="h-2.5 w-2.5" />
                                )}
                                <span>
                                  {chk.session_type === "with_trainer"
                                    ? "Com Personal"
                                    : "Solo"}
                                </span>
                              </span>

                              {photoSrc ? (
                                <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400">
                                  <Camera className="h-3 w-3 text-gold" />
                                  <span>Foto</span>
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                      </button>
                    );
                  })
                )}
              </div>

              <div className="border-t border-zinc-800 p-4">
                <GoldButton
                  type="button"
                  variant="primary"
                  icon={<Plus className="h-4 w-4" />}
                  onClick={() => {
                    const targetDate = selectedDayDrawerIso;
                    setSelectedDayDrawerIso(null);
                    onOpenCheckinModal({ date: targetDate });
                  }}
                  className="w-full shadow-none"
                >
                  + Registrar Check-in em{" "}
                  {formatIsoDatePtBr(selectedDayDrawerIso)}
                </GoldButton>
              </div>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* DRAWER 2: Detalhe Completo da Sessão (Foto + Observações + Cargas de exerciseLogs) */}
      <AnimatePresence>
        {activeSessionDetail ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Detalhes completos da sessão"
            className="fixed inset-0 z-50 flex justify-end"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveSessionDetail(null)}
              className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            />

            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              {(() => {
                const chk = activeSessionDetail.checkin;
                const athlete = athleteMap.get(chk.athlete_id);
                const photoSrc = resolveCheckinPhotoSrc(chk);
                const totalDayVolume = detailDayExerciseLogs.reduce(
                  (acc, item) => acc + (Number(item.volume_kg) || 0),
                  0
                );

                return (
                  <>
                    <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        {activeSessionDetail.fromDayList ? (
                          <button
                            type="button"
                            onClick={() => setActiveSessionDetail(null)}
                            aria-label="Voltar para lista do dia"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-gold"
                          >
                            <ArrowLeft className="h-4 w-4" />
                          </button>
                        ) : null}
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">
                            Sessão • {formatIsoDatePtBr(chk.checkin_date)}
                          </p>
                          <h3 className="text-base font-bold text-zinc-100">
                            {athlete?.name ?? "Aluno"}
                          </h3>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveSessionDetail(null);
                          setSelectedDayDrawerIso(null);
                        }}
                        aria-label="Fechar detalhe"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-5 overflow-y-auto p-5">
                      {/* Badge de Modalidade do Check-in + Ações */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold uppercase tracking-wider",
                            chk.session_type === "with_trainer"
                              ? "border-gold/40 bg-gold/10 text-gold"
                              : "border-zinc-700 bg-zinc-900 text-zinc-200"
                          )}
                        >
                          {chk.session_type === "with_trainer" ? (
                            <Users className="h-3.5 w-3.5" />
                          ) : (
                            <User className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {chk.session_type === "with_trainer"
                              ? "Com Personal"
                              : "Treino Solo"}
                          </span>
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSessionDetail(null);
                              onOpenCheckinModal({ editingCheckin: chk });
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>

                          <button
                            type="button"
                            disabled={isDeletingCheckin}
                            onClick={() => void handleDeleteCheckin(chk)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-400 hover:border-red-900/70 hover:text-red-400 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Excluir</span>
                          </button>
                        </div>
                      </div>

                      {/* Foto do Check-in */}
                      {photoSrc ? (
                        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photoSrc}
                            alt={`Registo de treino de ${athlete?.name ?? "aluno"}`}
                            className="max-h-72 w-full object-cover"
                          />
                        </div>
                      ) : null}

                      {/* Observações da Sessão */}
                      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Observações do Check-in
                        </p>
                        <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">
                          {chk.notes ||
                            "Sem observações adicionais registadas nesta sessão."}
                        </p>
                      </div>

                      {/* Resumo das Cargas / Exercícios registados naquele dia em exerciseLogs */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                            <Dumbbell className="h-3.5 w-3.5 text-gold" />
                            <span>
                              Cargas do Dia ({detailDayExerciseLogs.length})
                            </span>
                          </span>
                          {totalDayVolume > 0 ? (
                            <span className="text-xs font-semibold tabular-nums text-gold">
                              Volume: {totalDayVolume.toLocaleString("pt-BR")} kg
                            </span>
                          ) : null}
                        </div>

                        {detailDayExerciseLogs.length === 0 ? (
                          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/35 px-3.5 py-4 text-xs text-zinc-500">
                            Nenhuma carga de exercício registada em{" "}
                            {formatIsoDatePtBr(chk.checkin_date)} no módulo de
                            Cargas.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {detailDayExerciseLogs.map((log) => (
                              <div
                                key={log.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/85 bg-zinc-900/65 px-3.5 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold text-zinc-100">
                                    {log.exercise_name}
                                  </p>
                                  <p className="mt-0.5 text-[11px] tabular-nums text-zinc-400">
                                    {log.sets} séries × {log.reps} reps • Volume{" "}
                                    {log.volume_kg.toLocaleString("pt-BR")} kg
                                  </p>
                                </div>
                                <span className="shrink-0 rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1 text-xs font-bold tabular-nums text-gold">
                                  {log.load_kg.toLocaleString("pt-BR")} kg
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
