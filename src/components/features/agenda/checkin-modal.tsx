"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  FileText,
  Pencil,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import {
  getCachedCheckinPhotoOffline,
  processAndUploadCheckinPhoto,
} from "@/lib/media-storage";
import { upsertTrainingCheckinOfflineFirst } from "@/lib/supabase/agenda";
import { getLocalIsoDate } from "@/lib/supabase/exercise-logs";
import type {
  AthleteRecord,
  CheckinSessionType,
  TrainingCheckinRecord,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface CheckinModalProps {
  isOpen: boolean;
  athletes: AthleteRecord[];
  defaultAthleteId?: string;
  defaultDate?: string;
  editingCheckin?: TrainingCheckinRecord | null;
  onClose: () => void;
  onSaved: (checkin: TrainingCheckinRecord, isEdit: boolean) => void;
}

export function CheckinModal({
  isOpen,
  athletes,
  defaultAthleteId = "",
  defaultDate,
  editingCheckin = null,
  onClose,
  onSaved,
}: CheckinModalProps) {
  const isEditing = Boolean(editingCheckin);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeAthletes = useMemo(
    () => athletes.filter((a) => a.status === "ativo"),
    [athletes]
  );

  const [athleteId, setAthleteId] = useState<string>("");
  const [checkinDate, setCheckinDate] = useState<string>(getLocalIsoDate());
  const [sessionType, setSessionType] =
    useState<CheckinSessionType>("with_trainer");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [removeExistingPhoto, setRemoveExistingPhoto] =
    useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setIsSubmitting(false);
      setSelectedFile(null);
      setRemoveExistingPhoto(false);
      return;
    }

    if (editingCheckin) {
      setAthleteId(editingCheckin.athlete_id);
      setCheckinDate(editingCheckin.checkin_date.slice(0, 10));
      setSessionType(editingCheckin.session_type || "with_trainer");
      setNotes(editingCheckin.notes ?? "");
      setSelectedFile(null);
      setRemoveExistingPhoto(false);
      setPhotoPreviewUrl(editingCheckin.photo_url ?? null);

      void getCachedCheckinPhotoOffline(editingCheckin.id).then((cachedBlob) => {
        if (cachedBlob) {
          setPhotoPreviewUrl(cachedBlob);
        }
      });
    } else {
      setAthleteId(defaultAthleteId || activeAthletes[0]?.id || "");
      setCheckinDate(defaultDate || getLocalIsoDate());
      setSessionType("with_trainer");
      setSelectedFile(null);
      setPhotoPreviewUrl(null);
      setRemoveExistingPhoto(false);
      setNotes("");
    }
    setErrorMessage(null);
  }, [isOpen, editingCheckin, defaultAthleteId, defaultDate, activeAthletes]);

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

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMessage("Selecione um arquivo de imagem válido (JPG, PNG ou WebP).");
      return;
    }
    setErrorMessage(null);
    setSelectedFile(file);
    setRemoveExistingPhoto(false);

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleClearPhoto() {
    setSelectedFile(null);
    setPhotoPreviewUrl(null);
    setRemoveExistingPhoto(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!athleteId) {
      setErrorMessage("Selecione o aluno para registar o check-in.");
      return;
    }

    if (!checkinDate || !/^\d{4}-\d{2}-\d{2}$/.test(checkinDate)) {
      setErrorMessage("Informe uma data válida para o treino.");
      return;
    }

    setIsSubmitting(true);

    try {
      const targetCheckinId =
        editingCheckin?.id ??
        (typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

      let finalPhotoUrl: string | null | undefined = editingCheckin?.photo_url;

      if (removeExistingPhoto) {
        finalPhotoUrl = null;
      }

      if (selectedFile) {
        const uploaded = await processAndUploadCheckinPhoto({
          checkinId: targetCheckinId,
          source: selectedFile,
        });
        finalPhotoUrl = uploaded.photoUrl;
      }

      const { data, error } = await upsertTrainingCheckinOfflineFirst({
        editingCheckinId: targetCheckinId,
        athlete_id: athleteId,
        checkin_date: checkinDate,
        session_type: sessionType,
        photo_url: finalPhotoUrl ?? null,
        notes: notes.trim() || null,
      });

      setIsSubmitting(false);

      if (error || !data) {
        setErrorMessage(error ?? "Falha ao registar check-in.");
        return;
      }

      onSaved(data, isEditing);
      onClose();
    } catch (err) {
      setIsSubmitting(false);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Erro ao processar a foto ou salvar o check-in."
      );
    }
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkin-modal-title"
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
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <h2
                      id="checkin-modal-title"
                      className="text-base font-bold text-zinc-100 sm:text-lg"
                    >
                      {isEditing ? "Editar Check-in" : "Registrar Check-in"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Constância de treinos sincronizada Offline-First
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

                {/* Aluno */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="chk-athlete"
                    className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Aluno
                  </label>
                  <select
                    id="chk-athlete"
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

                {/* Data + Tipo de Sessão */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <LpsInput
                    id="chk-date"
                    type="date"
                    label="Data do Treino"
                    icon={Calendar}
                    value={checkinDate}
                    onChange={(e) => setCheckinDate(e.target.value)}
                    required
                  />

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Tipo de Sessão
                    </span>
                    <div className="grid h-12 grid-cols-2 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
                      <button
                        type="button"
                        onClick={() => setSessionType("with_trainer")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors",
                          sessionType === "with_trainer"
                            ? "bg-gold text-zinc-950"
                            : "text-zinc-400 hover:text-zinc-200"
                        )}
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Com Personal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSessionType("solo")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors",
                          sessionType === "solo"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        )}
                      >
                        <User className="h-3.5 w-3.5" />
                        <span>Solo</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Foto Opcional do Check-in */}
                <div className="space-y-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <Camera className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Foto do Check-in (Opcional)</span>
                  </span>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {photoPreviewUrl ? (
                    <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photoPreviewUrl}
                        alt="Pré-visualização do check-in"
                        className="h-44 w-full object-cover"
                      />
                      <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/90 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="text-xs font-semibold text-gold hover:underline"
                        >
                          Trocar foto
                        </button>
                        <button
                          type="button"
                          onClick={handleClearPhoto}
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-400 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remover</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-5 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold"
                    >
                      <Camera className="h-4 w-4 text-gold" />
                      <span>Anexar foto do treino (câmera ou galeria)</span>
                    </button>
                  )}
                </div>

                {/* Observações */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="chk-notes"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    <FileText className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Observações (Opcional)</span>
                  </label>
                  <textarea
                    id="chk-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: Treino de superiores concluído com ótima disposição..."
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
                    {isEditing ? "Salvar Alterações" : "Confirmar Check-in"}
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
