"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Calendar,
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  Repeat,
  Users,
  Video,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import {
  createAppointmentsOfflineFirst,
  generateRecurrenceDates4Weeks,
  parseIsoToLocalDate,
  updateAppointmentOfflineFirst,
} from "@/lib/supabase/agenda";
import { getLocalIsoDate } from "@/lib/supabase/exercise-logs";
import { readOperationalDefaultsSync } from "@/lib/supabase/trainer-profile";
import type {
  AppointmentModality,
  AppointmentRecord,
  AthleteRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface AppointmentModalProps {
  isOpen: boolean;
  athletes: AthleteRecord[];
  initialDate?: string;
  initialStartTime?: string;
  initialIsBlock?: boolean;
  initialAthleteId?: string;
  editingAppointment?: AppointmentRecord | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const WEEKDAY_OPTIONS = [
  { day: 1, short: "Seg" },
  { day: 2, short: "Ter" },
  { day: 3, short: "Qua" },
  { day: 4, short: "Qui" },
  { day: 5, short: "Sex" },
  { day: 6, short: "Sáb" },
  { day: 0, short: "Dom" },
];

const BLOCK_PRESETS = [
  "Turno Fixo",
  "Horário de Almoço",
  "Descanso / Pausa",
  "Compromisso Pessoal",
];

function computeDefaultEndTime(
  startHHMM: string,
  durationMinutes = 60
): string {
  const [hStr, mStr] = (startHHMM || "08:00").split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "09:00";
  const safeDuration =
    Number.isFinite(durationMinutes) && durationMinutes >= 10
      ? Math.round(durationMinutes)
      : 60;
  const totalMins = Math.min(23 * 60 + 59, h * 60 + m + safeDuration);
  const endH = Math.floor(totalMins / 60);
  const endM = totalMins % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

export function AppointmentModal({
  isOpen,
  athletes,
  initialDate,
  initialStartTime = "08:00",
  initialIsBlock = false,
  initialAthleteId = "",
  editingAppointment = null,
  onClose,
  onSaved,
}: AppointmentModalProps) {
  const isEditing = Boolean(editingAppointment);

  const activeAthletes = useMemo(
    () => athletes.filter((a) => a.status === "ativo"),
    [athletes]
  );

  const [isBlock, setIsBlock] = useState<boolean>(false);
  const [athleteId, setAthleteId] = useState<string>("");
  const [blockTitle, setBlockTitle] = useState<string>("Turno Fixo");
  const [appointmentDate, setAppointmentDate] = useState<string>(
    getLocalIsoDate()
  );
  const [startTime, setStartTime] = useState<string>("08:00");
  const [endTime, setEndTime] = useState<string>("09:00");
  const [modality, setModality] = useState<AppointmentModality>("presencial");
  const [useRecurrence, setUseRecurrence] = useState<boolean>(false);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [notes, setNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setIsSubmitting(false);
      return;
    }

    if (editingAppointment) {
      setIsBlock(editingAppointment.is_block);
      setAthleteId(editingAppointment.athlete_id ?? activeAthletes[0]?.id ?? "");
      setBlockTitle(editingAppointment.title ?? "Bloqueio de Horário");
      setAppointmentDate(editingAppointment.appointment_date.slice(0, 10));
      setStartTime(editingAppointment.start_time.slice(0, 5));
      setEndTime(editingAppointment.end_time.slice(0, 5));
      setModality(editingAppointment.modality || "presencial");
      setUseRecurrence(false);
      setRecurrenceDays(editingAppointment.recurrence_days ?? []);
      setNotes(editingAppointment.notes ?? "");
    } else {
      const targetDate = initialDate || getLocalIsoDate();
      const targetStart = initialStartTime || "08:00";
      const defaultMins = readOperationalDefaultsSync().defaultSessionMinutes;
      setIsBlock(initialIsBlock);
      setAthleteId(initialAthleteId || activeAthletes[0]?.id || "");
      setBlockTitle("Turno Fixo");
      setAppointmentDate(targetDate);
      setStartTime(targetStart);
      setEndTime(computeDefaultEndTime(targetStart, defaultMins));
      setModality("presencial");
      setUseRecurrence(false);
      setRecurrenceDays([parseIsoToLocalDate(targetDate).getDay()]);
      setNotes("");
    }
    setErrorMessage(null);
  }, [
    isOpen,
    editingAppointment,
    initialDate,
    initialStartTime,
    initialIsBlock,
    initialAthleteId,
    activeAthletes,
  ]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    }
    if (isOpen) {
      window.addEventListener("keydown", handleEscape);
    }
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isOpen, isSubmitting, onClose]);

  function handleStartTimeChange(nextStart: string) {
    setStartTime(nextStart);
    if (nextStart) {
      const defaultMins = readOperationalDefaultsSync().defaultSessionMinutes;
      setEndTime(computeDefaultEndTime(nextStart, defaultMins));
    }
  }

  function toggleWeekday(dayNumber: number) {
    setRecurrenceDays((prev) =>
      prev.includes(dayNumber)
        ? prev.filter((d) => d !== dayNumber)
        : [...prev, dayNumber]
    );
  }

  const previewRecurrenceCount = useMemo(() => {
    if (!useRecurrence || recurrenceDays.length === 0) return 1;
    return generateRecurrenceDates4Weeks(appointmentDate, recurrenceDays).length;
  }, [useRecurrence, appointmentDate, recurrenceDays]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!isBlock && !athleteId) {
      setErrorMessage("Selecione um aluno ativo para agendar o horário.");
      return;
    }

    if (isBlock && blockTitle.trim().length < 2) {
      setErrorMessage("Informe um título para o bloqueio de horário.");
      return;
    }

    if (endTime <= startTime) {
      setErrorMessage("O horário final deve ser maior que o horário inicial.");
      return;
    }

    if (!isEditing && useRecurrence && recurrenceDays.length === 0) {
      setErrorMessage(
        "Selecione pelo menos um dia da semana para a recorrência fixa."
      );
      return;
    }

    setIsSubmitting(true);

    if (isEditing && editingAppointment) {
      const { data, error } = await updateAppointmentOfflineFirst(
        editingAppointment.id,
        {
          is_block: isBlock,
          athlete_id: isBlock ? null : athleteId,
          title: isBlock ? blockTitle.trim() : null,
          appointment_date: appointmentDate,
          start_time: startTime,
          end_time: endTime,
          modality,
          notes: notes.trim() || null,
        }
      );

      setIsSubmitting(false);

      if (error || !data) {
        setErrorMessage(error ?? "Erro ao atualizar agendamento.");
        return;
      }

      onSaved("Horário atualizado na agenda.");
      onClose();
      return;
    }

    const { data, error } = await createAppointmentsOfflineFirst({
      is_block: isBlock,
      athlete_id: isBlock ? null : athleteId,
      title: isBlock ? blockTitle.trim() : null,
      appointment_date: appointmentDate,
      start_time: startTime,
      end_time: endTime,
      modality,
      notes: notes.trim() || null,
      use_recurrence: useRecurrence,
      recurrence_days: useRecurrence ? recurrenceDays : undefined,
    });

    setIsSubmitting(false);

    if (error || data.length === 0) {
      setErrorMessage(error ?? "Não foi possível criar o agendamento.");
      return;
    }

    onSaved(
      data.length > 1
        ? `${data.length} sessões recorrentes criadas para as próximas 4 semanas.`
        : isBlock
          ? "Bloqueio de horário registado."
          : "Atendimento agendado com sucesso."
    );
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="appointment-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl sm:rounded-2xl"
          >
            <GlassCard
              padding="lg"
              className="border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-gold">
                    {isEditing ? (
                      <Pencil className="h-4 w-4" />
                    ) : isBlock ? (
                      <Lock className="h-4 w-4" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <h2
                      id="appointment-modal-title"
                      className="text-base font-bold text-zinc-100 sm:text-lg"
                    >
                      {isEditing
                        ? "Editar Horário"
                        : isBlock
                          ? "Bloquear Horário Pessoal"
                          : "Novo Agendamento"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {isBlock
                        ? "Reserve janelas de descanso, turnos ou compromissos"
                        : "Agende sessões individuais ou horários fixos (4 semanas)"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  aria-label="Fechar janela"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                {errorMessage ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-red-900/70 bg-red-950/30 px-3.5 py-3 text-xs text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span>{errorMessage}</span>
                  </div>
                ) : null}

                {/* Switch: Agendar Aluno vs Bloquear Horário */}
                <div className="grid grid-cols-2 rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-1">
                  <button
                    type="button"
                    onClick={() => setIsBlock(false)}
                    className={cn(
                      "inline-flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-colors",
                      !isBlock
                        ? "bg-gold text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Agendar Aluno</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBlock(true)}
                    className={cn(
                      "inline-flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-colors",
                      isBlock
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Bloquear Horário</span>
                  </button>
                </div>

                {/* Seleção de Aluno OU Título do Bloqueio */}
                {!isBlock ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="apt-athlete"
                      className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
                    >
                      Aluno
                    </label>
                    <select
                      id="apt-athlete"
                      value={athleteId}
                      onChange={(e) => setAthleteId(e.target.value)}
                      required
                      className="h-12 w-full rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 text-sm text-zinc-100 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
                    >
                      {activeAthletes.length === 0 ? (
                        <option value="">Nenhum aluno ativo cadastrado</option>
                      ) : (
                        activeAthletes.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <LpsInput
                      id="apt-block-title"
                      label="Motivo / Título do Bloqueio"
                      icon={Lock}
                      value={blockTitle}
                      onChange={(e) => setBlockTitle(e.target.value)}
                      placeholder="Ex: Turno Fixo, Almoço, Descanso..."
                      required
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {BLOCK_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setBlockTitle(preset)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors",
                            blockTitle === preset
                              ? "border-gold/50 bg-gold/15 text-gold"
                              : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Data + Modalidade */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <LpsInput
                    id="apt-date"
                    type="date"
                    label={useRecurrence ? "Data de Início" : "Data"}
                    icon={Calendar}
                    value={appointmentDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setAppointmentDate(nextDate);
                      if (!useRecurrence && nextDate) {
                        setRecurrenceDays([
                          parseIsoToLocalDate(nextDate).getDay(),
                        ]);
                      }
                    }}
                    required
                  />

                  {!isBlock ? (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Modalidade
                      </span>
                      <div className="grid h-12 grid-cols-2 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
                        <button
                          type="button"
                          onClick={() => setModality("presencial")}
                          className={cn(
                            "rounded-lg text-xs font-semibold transition-colors",
                            modality === "presencial"
                              ? "bg-zinc-800 text-zinc-100"
                              : "text-zinc-400 hover:text-zinc-200"
                          )}
                        >
                          Presencial
                        </button>
                        <button
                          type="button"
                          onClick={() => setModality("online")}
                          className={cn(
                            "inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors",
                            modality === "online"
                              ? "bg-zinc-800 text-gold"
                              : "text-zinc-400 hover:text-zinc-200"
                          )}
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Online</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Horário Início + Fim */}
                <div className="grid grid-cols-2 gap-3.5">
                  <LpsInput
                    id="apt-start-time"
                    type="time"
                    label="Início"
                    icon={Clock}
                    value={startTime}
                    onChange={(e) => handleStartTimeChange(e.target.value)}
                    required
                  />
                  <LpsInput
                    id="apt-end-time"
                    type="time"
                    label="Término"
                    icon={Clock}
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    required
                  />
                </div>

                {/* Recorrência Fixa (4 Semanas) — apenas na criação */}
                {!isEditing ? (
                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Repeat className="h-4 w-4 text-gold" />
                        <div>
                          <p className="text-xs font-semibold text-zinc-100">
                            Horário Fixo (Recorrência — 4 Semanas)
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            Repete automaticamente nos dias escolhidos pelas
                            próximas 4 semanas
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={useRecurrence}
                        onClick={() => {
                          const nextVal = !useRecurrence;
                          setUseRecurrence(nextVal);
                          if (nextVal && recurrenceDays.length === 0) {
                            setRecurrenceDays([
                              parseIsoToLocalDate(appointmentDate).getDay(),
                            ]);
                          }
                        }}
                        className={cn(
                          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors",
                          useRecurrence
                            ? "border-gold/50 bg-gold"
                            : "border-zinc-700 bg-zinc-900"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block h-4 w-4 rounded-full transition-transform",
                            useRecurrence
                              ? "translate-x-5 bg-zinc-950"
                              : "translate-x-1 bg-zinc-400"
                          )}
                        />
                      </button>
                    </div>

                    {useRecurrence ? (
                      <div className="space-y-2.5 border-t border-zinc-800/80 pt-3">
                        <div className="grid grid-cols-7 gap-1.5">
                          {WEEKDAY_OPTIONS.map((item) => {
                            const selected = recurrenceDays.includes(item.day);
                            return (
                              <button
                                key={item.day}
                                type="button"
                                onClick={() => toggleWeekday(item.day)}
                                className={cn(
                                  "rounded-lg border py-2 text-xs font-semibold transition-colors",
                                  selected
                                    ? "border-gold bg-gold/15 text-gold"
                                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                                )}
                              >
                                {item.short}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          Serão geradas{" "}
                          <strong className="text-gold">
                            {previewRecurrenceCount}{" "}
                            {previewRecurrenceCount === 1
                              ? "sessão"
                              : "sessões"}
                          </strong>{" "}
                          vinculadas sob o mesmo grupo recorrente.
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Notas */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="apt-notes"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    <FileText className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Observações (Opcional)</span>
                  </label>
                  <textarea
                    id="apt-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: Avaliar mobilidade de quadril, foco membros inferiores..."
                    className="w-full resize-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
                  />
                </div>

                {/* Actions */}
                <div className="flex flex-col-reverse gap-2.5 border-t border-zinc-800/80 pt-4 sm:flex-row sm:justify-end">
                  <GoldButton
                    type="button"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={onClose}
                    className="w-full sm:w-auto"
                  >
                    Cancelar
                  </GoldButton>

                  <GoldButton
                    type="submit"
                    variant="primary"
                    isLoading={isSubmitting}
                    loadingLabel="Salvando..."
                    className="w-full shadow-none sm:w-auto"
                  >
                    {isEditing
                      ? "Salvar Alterações"
                      : isBlock
                        ? "Confirmar Bloqueio"
                        : useRecurrence
                          ? `Agendar (${previewRecurrenceCount}x)`
                          : "Confirmar Horário"}
                  </GoldButton>
                </div>
              </form>
            </GlassCard>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
