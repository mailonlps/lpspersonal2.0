"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Calendar,
  Dumbbell,
  FileText,
  Hash,
  Layers,
  Pencil,
  Plus,
  Scale,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import {
  calculateVolumeKg,
  getLocalIsoDate,
  upsertExerciseLogOfflineFirst,
} from "@/lib/supabase/exercise-logs";
import type { ExerciseLogRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

interface ExerciseLogModalProps {
  isOpen: boolean;
  athleteId: string;
  athleteName: string;
  defaultExerciseName?: string;
  suggestedExercises: string[];
  editingLog?: ExerciseLogRecord | null;
  onClose: () => void;
  onSaved: (
    savedLog: ExerciseLogRecord,
    mode: "create" | "edit",
    syncedImmediately: boolean
  ) => void;
}

export function ExerciseLogModal({
  isOpen,
  athleteId,
  athleteName,
  defaultExerciseName = "",
  suggestedExercises,
  editingLog = null,
  onClose,
  onSaved,
}: ExerciseLogModalProps) {
  const isEditing = Boolean(editingLog);

  const [exerciseName, setExerciseName] = useState<string>("");
  const [performedDate, setPerformedDate] = useState<string>(getLocalIsoDate());
  const [loadKg, setLoadKg] = useState<string>("40");
  const [sets, setSets] = useState<string>("4");
  const [reps, setReps] = useState<string>("10");
  const [notes, setNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setIsSubmitting(false);
      return;
    }

    if (editingLog) {
      setExerciseName(editingLog.exercise_name);
      setPerformedDate(editingLog.performed_date.slice(0, 10));
      setLoadKg(String(editingLog.load_kg));
      setSets(String(editingLog.sets));
      setReps(editingLog.reps || "10");
      setNotes(editingLog.notes ?? "");
    } else {
      setExerciseName(defaultExerciseName || suggestedExercises[0] || "");
      setPerformedDate(getLocalIsoDate());
      setLoadKg("40");
      setSets("4");
      setReps("10");
      setNotes("");
    }
    setErrorMessage(null);
  }, [isOpen, editingLog, defaultExerciseName, suggestedExercises]);

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    }

    if (isOpen) {
      window.addEventListener("keydown", handleWindowKeyDown);
    }
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const previewVolumeKg = useMemo(() => {
    const parsedLoad = Math.max(0, Number(loadKg.replace(",", ".")) || 0);
    const parsedSets = Math.max(1, Math.round(Number(sets) || 1));
    return calculateVolumeKg(parsedSets, reps || "1", parsedLoad);
  }, [loadKg, sets, reps]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const cleanName = exerciseName.trim();
    if (cleanName.length < 2) {
      setErrorMessage("Informe o nome do exercício (mínimo 2 caracteres).");
      return;
    }

    const parsedLoad = Number(loadKg.replace(",", "."));
    if (!Number.isFinite(parsedLoad) || parsedLoad < 0) {
      setErrorMessage("Informe uma carga válida em kg (0 ou superior).");
      return;
    }

    const parsedSets = Math.round(Number(sets));
    if (!Number.isFinite(parsedSets) || parsedSets < 1) {
      setErrorMessage("Informe um número válido de séries (mínimo 1).");
      return;
    }

    if (!performedDate || !/^\d{4}-\d{2}-\d{2}$/.test(performedDate)) {
      setErrorMessage("Selecione uma data válida para a sessão.");
      return;
    }

    setIsSubmitting(true);

    const { data, syncedImmediately, error } =
      await upsertExerciseLogOfflineFirst({
        editingLogId: editingLog?.id,
        athlete_id: athleteId,
        workout_id: editingLog?.workout_id ?? null,
        exercise_id: editingLog?.exercise_id ?? null,
        exercise_name: cleanName,
        load_kg: parsedLoad,
        sets: parsedSets,
        reps: reps.trim() || "10",
        performed_date: performedDate,
        notes: notes.trim() || null,
      });

    setIsSubmitting(false);

    if (error || !data) {
      setErrorMessage(error ?? "Não foi possível salvar o registo de carga.");
      return;
    }

    onSaved(data, isEditing ? "edit" : "create", syncedImmediately);
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exercise-log-modal-title"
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
              variant="default"
              padding="lg"
              className="border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-gold">
                    {isEditing ? (
                      <Pencil className="h-4 w-4" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <h2
                      id="exercise-log-modal-title"
                      className="text-base font-bold text-zinc-100 sm:text-lg"
                    >
                      {isEditing ? "Editar Registo de Carga" : "Registar Carga"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Aluno:{" "}
                      <span className="font-medium text-zinc-200">
                        {athleteName || "Selecionado"}
                      </span>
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

                {/* Exercício + Chips de Seleção Rápida */}
                <div className="space-y-2">
                  <LpsInput
                    id="log-exercise-name"
                    label="Exercício"
                    icon={Dumbbell}
                    value={exerciseName}
                    onChange={(e) => setExerciseName(e.target.value)}
                    placeholder="Ex: Agachamento Livre, Supino Inclinado..."
                    autoComplete="off"
                    required
                  />

                  {suggestedExercises.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {suggestedExercises.slice(0, 6).map((name) => {
                        const isSelected =
                          exerciseName.trim().toLowerCase() ===
                          name.trim().toLowerCase();
                        return (
                          <button
                            key={name}
                            type="button"
                            onClick={() => setExerciseName(name)}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors",
                              isSelected
                                ? "border-gold/50 bg-gold/15 text-gold"
                                : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                            )}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* Data + Carga */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <LpsInput
                    id="log-performed-date"
                    type="date"
                    label="Data da Sessão"
                    icon={Calendar}
                    value={performedDate}
                    onChange={(e) => setPerformedDate(e.target.value)}
                    required
                  />

                  <LpsInput
                    id="log-load-kg"
                    type="number"
                    step="0.5"
                    min="0"
                    inputMode="decimal"
                    label="Carga (kg)"
                    icon={Scale}
                    value={loadKg}
                    onChange={(e) => setLoadKg(e.target.value)}
                    placeholder="Ex: 80"
                    required
                  />
                </div>

                {/* Séries + Repetições */}
                <div className="grid grid-cols-2 gap-3.5">
                  <LpsInput
                    id="log-sets"
                    type="number"
                    step="1"
                    min="1"
                    max="30"
                    inputMode="numeric"
                    label="Séries"
                    icon={Layers}
                    value={sets}
                    onChange={(e) => setSets(e.target.value)}
                    required
                  />

                  <LpsInput
                    id="log-reps"
                    type="text"
                    label="Repetições"
                    icon={Hash}
                    value={reps}
                    onChange={(e) => setReps(e.target.value)}
                    placeholder="Ex: 10 ou 8-10"
                    required
                  />
                </div>

                {/* Preview Automático de Tonelagem / Volume */}
                <div className="flex items-center justify-between rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Volume / Tonelagem da Sessão
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Cálculo automático: séries × reps × carga
                    </p>
                  </div>
                  <span className="text-base font-bold tabular-nums text-gold">
                    {previewVolumeKg.toLocaleString("pt-BR")} kg
                  </span>
                </div>

                {/* Observações Opcionais */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="log-notes"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    <FileText className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Notas Técnicas (Opcional)</span>
                  </label>
                  <textarea
                    id="log-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: RPE 8.5, amplitude completa, cadência controlada..."
                    className="w-full resize-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
                  />
                </div>

                {/* Footer Actions */}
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
                    className="w-full sm:w-auto"
                  >
                    {isEditing ? "Salvar Alterações" : "Confirmar Registo"}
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
