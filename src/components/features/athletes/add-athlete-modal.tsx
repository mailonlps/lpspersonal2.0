"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import { createAthleteInSupabase } from "@/lib/supabase/athletes";
import type { AthleteRecord } from "@/types/lps";

interface AddAthleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAthleteCreated: (athlete: AthleteRecord) => void;
}

export function AddAthleteModal({
  isOpen,
  onClose,
  onAthleteCreated,
}: AddAthleteModalProps) {
  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setName("");
      setEmail("");
      setErrorMessage(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    }

    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMessage("Informe o nome completo do atleta (mínimo 2 caracteres).");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      setErrorMessage("Informe um endereço de e-mail válido para o atleta.");
      return;
    }

    setIsSubmitting(true);

    const { data, error } = await createAthleteInSupabase({
      name: trimmedName,
      email: trimmedEmail,
    });

    if (error || !data) {
      setErrorMessage(
        error ?? "Não foi possível concluir o registo do atleta."
      );
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    onAthleteCreated(data);
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-athlete-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          {/* Dark Translucent Backdrop with Blur */}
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

          {/* Glassmorphism Floating Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative z-10 w-full max-w-md"
          >
            <GlassCard
              variant="gold-accent"
              padding="lg"
              className="relative overflow-hidden space-y-6"
            >
              {/* Ambient Gold Top Glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-gold/15 blur-3xl"
              />

              {/* Modal Header */}
              <div className="relative flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-zinc-950 text-gold shadow-gold-sm">
                    <UserPlus className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                      Gestão de Alunos • RLS Ativo
                    </span>
                    <h2
                      id="add-athlete-modal-title"
                      className="mt-0.5 text-lg font-bold text-zinc-100"
                    >
                      Cadastrar Novo Atleta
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
                <LpsInput
                  id="athlete-name-input"
                  label="Nome Completo do Atleta"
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
                  id="athlete-email-input"
                  label="E-mail do Atleta"
                  type="email"
                  placeholder="atleta@email.com.br"
                  icon={Mail}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                  hasError={Boolean(errorMessage)}
                  required
                />

                {/* Status Badge Preview */}
                <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 text-xs">
                  <span className="text-zinc-400">Status Inicial</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-gold">
                    <CheckCircle2 className="h-3 w-3" />
                    Ativo
                  </span>
                </div>

                {/* Error Alert */}
                <AnimatePresence mode="wait">
                  {errorMessage ? (
                    <motion.div
                      key="add-athlete-error"
                      role="alert"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="flex items-start gap-2.5 rounded-xl border border-red-900/70 bg-red-950/45 px-3.5 py-3 text-xs text-red-200"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <span>{errorMessage}</span>
                    </motion.div>
                  ) : null}
                </AnimatePresence>

                {/* Actions */}
                <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
                  <GoldButton
                    type="button"
                    variant="secondary"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto"
                  >
                    Cancelar
                  </GoldButton>

                  <GoldButton
                    type="submit"
                    variant="primary"
                    isLoading={isSubmitting}
                    loadingLabel="A gravar no Supabase"
                    icon={<UserPlus className="h-4 w-4" />}
                    className="w-full sm:w-auto"
                  >
                    Confirmar Cadastro
                  </GoldButton>
                </div>
              </form>

              {/* RLS Footer Note */}
              <div className="flex items-center justify-center gap-2 border-t border-zinc-800/80 pt-3.5 text-[11px] text-zinc-500">
                <ShieldCheck className="h-3.5 w-3.5 text-gold" />
                <span>
                  Vinculado exclusivamente à sua conta via Row Level Security
                </span>
              </div>
            </GlassCard>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
