"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Tag,
  Target,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import {
  createAthleteInSupabase,
  updateAthleteInSupabase,
} from "@/lib/supabase/athletes";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

interface AthleteFormModalProps {
  isOpen: boolean;
  editingAthlete?: AthleteRecord | null;
  onClose: () => void;
  onSaved: (athlete: AthleteRecord, mode: "create" | "edit") => void;
}

const SUGGESTED_TAGS = [
  "VIP",
  "Presencial",
  "Online",
  "Hipertrofia",
  "Emagrecimento",
  "Reabilitação",
  "Atleta",
];

export function AthleteFormModal({
  isOpen,
  editingAthlete = null,
  onClose,
  onSaved,
}: AthleteFormModalProps) {
  const isEditing = Boolean(editingAthlete);

  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [telefone, setTelefone] = useState<string>("");
  const [objetivo, setObjetivo] = useState<string>("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState<string>("");
  const [observacoesMedicas, setObservacoesMedicas] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setIsSubmitting(false);
      setTagDraft("");
      return;
    }

    if (editingAthlete) {
      setName(editingAthlete.name ?? "");
      setEmail(editingAthlete.email ?? "");
      setTelefone(editingAthlete.telefone ?? "");
      setObjetivo(editingAthlete.objetivo ?? "");
      setTags(editingAthlete.tags ?? []);
      setObservacoesMedicas(editingAthlete.observacoes_medicas ?? "");
    } else {
      setName("");
      setEmail("");
      setTelefone("");
      setObjetivo("");
      setTags([]);
      setObservacoesMedicas("");
    }
    setTagDraft("");
    setErrorMessage(null);
  }, [isOpen, editingAthlete]);

  useEffect(() => {
    function handleWindowKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    }

    if (isOpen) {
      window.addEventListener("keydown", handleWindowKeyDown);
    }
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  function addTag(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    setTags((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean]
    );
    setTagDraft("");
  }

  function removeTag(tagToRemove: string) {
    setTags((prev) => prev.filter((item) => item !== tagToRemove));
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagDraft);
    } else if (event.key === "Backspace" && !tagDraft && tags.length > 0) {
      setTags((prev) => prev.slice(0, -1));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMessage(
        "Informe o nome completo do aluno (mínimo 2 caracteres)."
      );
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      setErrorMessage("Informe um endereço de e-mail válido para o aluno.");
      return;
    }

    // Incorpora eventual tag pendente digitada sem Enter
    const finalTags = tagDraft.trim()
      ? Array.from(new Set([...tags, tagDraft.trim()]))
      : tags;

    setIsSubmitting(true);

    if (isEditing && editingAthlete) {
      const { data, error } = await updateAthleteInSupabase(editingAthlete.id, {
        name: trimmedName,
        email: trimmedEmail,
        telefone: telefone.trim() || null,
        objetivo: objetivo.trim() || null,
        tags: finalTags,
        observacoes_medicas: observacoesMedicas.trim() || null,
      });

      if (error || !data) {
        setErrorMessage(
          error ?? "Não foi possível atualizar os dados do aluno."
        );
        setIsSubmitting(false);
        return;
      }

      setIsSubmitting(false);
      onSaved(data, "edit");
      onClose();
      return;
    }

    const { data, error } = await createAthleteInSupabase({
      name: trimmedName,
      email: trimmedEmail,
      telefone: telefone.trim() || null,
      objetivo: objetivo.trim() || null,
      tags: finalTags,
      observacoes_medicas: observacoesMedicas.trim() || null,
    });

    if (error || !data) {
      setErrorMessage(error ?? "Não foi possível concluir o registo do aluno.");
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    onSaved(data, "create");
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="athlete-form-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            className="fixed inset-0 bg-zinc-950/80 backdrop-blur-md"
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative z-10 max-h-[92vh] w-full max-w-xl overflow-y-auto"
          >
            <GlassCard
              variant="gold-accent"
              padding="lg"
              className="relative overflow-hidden space-y-5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 left-1/2 h-48 w-64 -translate-x-1/2 rounded-full bg-gold/15 blur-3xl"
              />

              {/* Header */}
              <div className="relative flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
                    {isEditing ? (
                      <Pencil className="h-5 w-5" />
                    ) : (
                      <UserPlus className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                      CRM Atletas & Alunos • Supabase
                    </span>
                    <h2
                      id="athlete-form-modal-title"
                      className="mt-0.5 text-lg font-bold text-zinc-100"
                    >
                      {isEditing ? "Editar Perfil do Aluno" : "Novo Aluno"}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  aria-label="Fechar modal"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/80 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <LpsInput
                    id="crm-athlete-name"
                    label="Nome Completo"
                    type="text"
                    placeholder="Ex: Lucas Ferreira"
                    icon={User}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={isSubmitting}
                    hasError={Boolean(errorMessage && name.trim().length < 2)}
                    autoFocus
                    required
                  />

                  <LpsInput
                    id="crm-athlete-email"
                    label="E-mail"
                    type="email"
                    placeholder="aluno@email.com.br"
                    icon={Mail}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={isSubmitting}
                    hasError={Boolean(errorMessage && !email.includes("@"))}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <LpsInput
                    id="crm-athlete-phone"
                    label="Telefone / WhatsApp"
                    type="tel"
                    placeholder="(11) 99999-8888"
                    icon={Phone}
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    disabled={isSubmitting}
                  />

                  <LpsInput
                    id="crm-athlete-goal"
                    label="Objetivo Principal"
                    type="text"
                    placeholder="Ex: Hipertrofia, Recomposição..."
                    icon={Target}
                    value={objetivo}
                    onChange={(e) => setObjetivo(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>

                {/* Tags Builder */}
                <div className="space-y-2">
                  <label
                    htmlFor="crm-athlete-tags"
                    className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Tags de Segmentação
                  </label>

                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-2.5 focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/20 transition-all">
                    {tags.length > 0 ? (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded-lg border border-gold/35 bg-gold/10 px-2.5 py-1 text-xs font-semibold text-gold"
                          >
                            <span>{tag}</span>
                            <button
                              type="button"
                              onClick={() => removeTag(tag)}
                              disabled={isSubmitting}
                              aria-label={`Remover tag ${tag}`}
                              className="rounded-full p-0.5 text-gold/75 transition-colors hover:bg-gold/20 hover:text-zinc-100"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex items-center gap-2">
                      <Tag className="h-4 w-4 shrink-0 text-zinc-500" />
                      <input
                        id="crm-athlete-tags"
                        type="text"
                        value={tagDraft}
                        onChange={(e) => setTagDraft(e.target.value)}
                        onKeyDown={handleTagKeyDown}
                        disabled={isSubmitting}
                        placeholder="Digite uma tag e pressione Enter..."
                        className="h-7 flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => addTag(tagDraft)}
                        disabled={isSubmitting || !tagDraft.trim()}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar
                      </button>
                    </div>
                  </div>

                  {/* Sugestões rápidas */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Sugestões:
                    </span>
                    {SUGGESTED_TAGS.filter(
                      (item) =>
                        !tags.some(
                          (existing) =>
                            existing.toLowerCase() === item.toLowerCase()
                        )
                    ).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => addTag(suggestion)}
                        disabled={isSubmitting}
                        className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
                      >
                        + {suggestion}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Observações Médicas */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="crm-athlete-medical"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    <AlertTriangle
                      className={cn(
                        "h-3.5 w-3.5",
                        observacoesMedicas.trim()
                          ? "text-red-400"
                          : "text-zinc-500"
                      )}
                    />
                    <span>Observações Médicas / Restrições</span>
                  </label>
                  <textarea
                    id="crm-athlete-medical"
                    rows={3}
                    value={observacoesMedicas}
                    onChange={(e) => setObservacoesMedicas(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="Ex: Condromalácia patelar grau II no joelho esquerdo; evitar flexão profunda com carga alta."
                    className={cn(
                      "w-full rounded-xl border bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition-all focus:outline-none focus:ring-2",
                      observacoesMedicas.trim()
                        ? "border-red-500/40 focus:border-red-400 focus:ring-red-500/20"
                        : "border-zinc-800/90 hover:border-zinc-700/90 focus:border-gold focus:ring-gold/20"
                    )}
                  />
                  <p className="text-[11px] text-zinc-500">
                    Quando preenchido, um ícone de alerta vermelho com tooltip
                    será destacado automaticamente nos cards e na tabela.
                  </p>
                </div>

                {errorMessage ? (
                  <div className="flex items-start gap-2 rounded-xl border border-red-900/80 bg-red-950/60 px-3.5 py-2.5 text-xs text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span>{errorMessage}</span>
                  </div>
                ) : null}

                {/* Footer Actions */}
                <div className="flex flex-col-reverse gap-2.5 border-t border-zinc-800/80 pt-4 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-5 text-xs font-semibold text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
                  >
                    Cancelar
                  </button>

                  <GoldButton
                    type="submit"
                    variant="primary"
                    isLoading={isSubmitting}
                    loadingLabel={
                      isEditing ? "Salvando alterações" : "Cadastrando aluno"
                    }
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    className="h-11 px-6 text-xs"
                  >
                    {isEditing ? "Salvar Alterações" : "Cadastrar Aluno"}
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
