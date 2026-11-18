"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Calendar,
  ClipboardCheck,
  Clock,
  Dumbbell,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  RotateCcw,
  Tag,
  Target,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { GoldButton } from "@/components/ui/gold-button";
import {
  buildCleanWhatsAppUrl,
  calculateInactiveDaysRemaining,
  calculateDaysUntilPermanentDeletion,
  formatDatePtBr,
  formatInactiveCountdown,
} from "@/lib/supabase/athletes";
import type { AthleteRecord } from "@/types/lps";
import { cn } from "@/lib/utils";

type ProfileSectionTab = "historico" | "evolucao" | "avaliacao";

interface AthleteProfileSlideoverProps {
  athlete: AthleteRecord | null;
  onClose: () => void;
  onEdit: (athlete: AthleteRecord) => void;
  onArchive: (athlete: AthleteRecord) => void;
  onRestore: (athlete: AthleteRecord) => void;
  onDeletePermanent: (athlete: AthleteRecord) => void;
  onOpenCommandCenter: (athlete: AthleteRecord) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AthleteProfileSlideover({
  athlete,
  onClose,
  onEdit,
  onArchive,
  onRestore,
  onDeletePermanent,
  onOpenCommandCenter,
}: AthleteProfileSlideoverProps) {
  const [activeTab, setActiveTab] = useState<ProfileSectionTab>("historico");

  useEffect(() => {
    setActiveTab("historico");
  }, [athlete?.id]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && athlete) {
        onClose();
      }
    }
    if (athlete) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [athlete, onClose]);

  const whatsappUrl = athlete ? buildCleanWhatsAppUrl(athlete.telefone) : null;
  const allTags = athlete?.tags ?? [];
  const hasMedicalAlert = Boolean(athlete?.observacoes_medicas?.trim());
  const isInactive = athlete?.status === "inativo";
  const archivedDate = athlete?.inativado_em ?? athlete?.created_at ?? null;
  const daysRemaining = isInactive
    ? calculateInactiveDaysRemaining(archivedDate)
    : null;
  const countdownText = isInactive
    ? formatInactiveCountdown(archivedDate)
    : "";

  return (
    <AnimatePresence>
      {athlete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="athlete-slideover-title"
          className="fixed inset-0 z-50 flex justify-end"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-zinc-950/75 backdrop-blur-sm"
          />

          {/* Right Slide-over Panel */}
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-zinc-800/90 bg-zinc-950/95 shadow-2xl backdrop-blur-2xl"
          >
            {/* Header */}
            <div className="border-b border-zinc-800/80 px-6 py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4">
                  <div
                    className={cn(
                      "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border text-base font-extrabold tracking-wider",
                      isInactive
                        ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                        : "border-gold/50 bg-gold/10 text-gold shadow-gold-sm"
                    )}
                  >
                    {getInitials(athlete.name)}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                          isInactive
                            ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                            : "border-gold/40 bg-gold/15 text-gold"
                        )}
                      >
                        {isInactive ? "Inativo / Arquivado" : "Ativo"}
                      </span>

                      {hasMedicalAlert ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">
                          <AlertTriangle className="h-3 w-3" />
                          Alerta Médico
                        </span>
                      ) : null}
                    </div>

                    <h2
                      id="athlete-slideover-title"
                      className="mt-1.5 truncate text-xl font-bold text-zinc-100"
                    >
                      {athlete.name}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-zinc-400">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate">{athlete.email}</span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar painel do aluno"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-gold/40 hover:text-gold"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Action Strip */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!isInactive ? (
                  <GoldButton
                    type="button"
                    variant="primary"
                    icon={<ArrowUpRight className="h-3.5 w-3.5" />}
                    onClick={() => onOpenCommandCenter(athlete)}
                    className="h-9 px-3.5 text-xs"
                  >
                    Prescrever Treino
                  </GoldButton>
                ) : null}

                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </a>
                ) : null}

                <button
                  type="button"
                  onClick={() => onEdit(athlete)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-gold/40 hover:text-gold"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Editar</span>
                </button>

                {!isInactive ? (
                  <button
                    type="button"
                    onClick={() => onArchive(athlete)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-400 transition-colors hover:border-amber-500/40 hover:text-amber-300"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    <span>Arquivar</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onRestore(athlete)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-gold/10 px-3.5 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reativar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeletePermanent(athlete)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Excluir Definitivamente</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {/* Banner de Contagem Regressiva se Inativo */}
              {isInactive ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="space-y-0.5 text-xs">
                      <p className="font-semibold text-amber-200">
                        Arquivado em {formatDatePtBr(archivedDate)} •{" "}
                        <span
                          className={cn(
                            daysRemaining !== null && daysRemaining <= 0
                              ? "text-red-400 font-bold"
                              : "text-amber-200"
                          )}
                        >
                          {countdownText}
                        </span>
                      </p>
                      <p className="text-amber-300/80">
                        Política de retenção: alunos inativos há mais de 160
                        dias são removidos definitivamente pela rotina
                        automatizada.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Alerta Médico Completo */}
              {hasMedicalAlert ? (
                <div className="rounded-xl border border-red-500/40 bg-red-950/40 p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-red-400">
                      <AlertTriangle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-red-300">
                        Observações Médicas & Restrições
                      </h3>
                      <p className="whitespace-pre-line text-sm leading-relaxed text-red-100/90">
                        {athlete.observacoes_medicas}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Ficha Resumo (Telefone, Objetivo, Cadastro) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3.5">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <Phone className="h-3 w-3 text-gold" />
                    Telefone
                  </span>
                  <p className="mt-1 text-sm font-semibold text-zinc-100">
                    {athlete.telefone || "Não informado"}
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3.5">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <Calendar className="h-3 w-3 text-gold" />
                    Cadastrado em
                  </span>
                  <p className="mt-1 text-sm font-semibold text-zinc-100">
                    {formatDatePtBr(athlete.created_at)}
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 sm:col-span-2">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <Target className="h-3 w-3 text-gold" />
                    Objetivo Principal
                  </span>
                  <p className="mt-1 text-sm font-medium text-zinc-200">
                    {athlete.objetivo || "Nenhum objetivo registado."}
                  </p>
                </div>
              </div>

              {/* TODAS as Tags (sem limite de 2) */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                    <Tag className="h-3.5 w-3.5 text-gold" />
                    Todas as Tags ({allTags.length})
                  </span>
                </div>

                {allTags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {allTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-lg border border-gold/35 bg-gold/10 px-2.5 py-1 text-xs font-semibold text-gold"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    Nenhuma tag atribuída a este aluno.
                  </p>
                )}
              </div>

              {/* Placeholders Estruturados: Histórico de Treinos | Evolução | Avaliação */}
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab("historico")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all",
                      activeTab === "historico"
                        ? "bg-gold text-zinc-950 shadow-gold-sm"
                        : "text-zinc-400 hover:text-zinc-100"
                    )}
                  >
                    <Dumbbell className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Histórico de Treinos</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("evolucao")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all",
                      activeTab === "evolucao"
                        ? "bg-gold text-zinc-950 shadow-gold-sm"
                        : "text-zinc-400 hover:text-zinc-100"
                    )}
                  >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Evolução</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("avaliacao")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all",
                      activeTab === "avaliacao"
                        ? "bg-gold text-zinc-950 shadow-gold-sm"
                        : "text-zinc-400 hover:text-zinc-100"
                    )}
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Avaliação</span>
                  </button>
                </div>

                {/* Conteúdo dos Placeholders */}
                {activeTab === "historico" ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/35 p-6 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
                      <Dumbbell className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-zinc-100">
                      Histórico de Treinos
                    </h3>
                    <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
                      A linha do tempo de microciclos, sessões executadas no
                      Chão de Fábrica e cargas por exercício de{" "}
                      <strong className="text-zinc-200">{athlete.name}</strong>{" "}
                      será exibida aqui.
                    </p>
                    {!isInactive ? (
                      <div className="mt-4">
                        <button
                          type="button"
                          onClick={() => onOpenCommandCenter(athlete)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-gold/40 bg-gold/10 px-4 py-2 text-xs font-semibold text-gold transition-colors hover:bg-gold hover:text-zinc-950"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          <span>Abrir Engenharia de Treino</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {activeTab === "evolucao" ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/35 p-6 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-zinc-100">
                      Evolução & Progressão de Carga
                    </h3>
                    <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
                      Gráficos de tonelagem semanal, curva de RPE médio,
                      aderência aos treinos e evolução de composição corporal
                      ficarão disponíveis nesta seção.
                    </p>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-left">
                      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                          Volume Semanal
                        </span>
                        <p className="mt-1 text-sm font-bold text-zinc-300">
                          Em breve
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                          Aderência
                        </span>
                        <p className="mt-1 text-sm font-bold text-zinc-300">
                          Em breve
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                          RPE Médio
                        </span>
                        <p className="mt-1 text-sm font-bold text-zinc-300">
                          Em breve
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}

                {activeTab === "avaliacao" ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/35 p-6 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
                      <Activity className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-zinc-100">
                      Avaliação Física & Anamnese
                    </h3>
                    <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
                      Espaço reservado para dobras cutâneas, perimetria, fotos
                      comparativas posturais e protocolo de anamnese clínica.
                    </p>
                    <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-[11px] font-medium text-zinc-400">
                      <ClipboardCheck className="h-3.5 w-3.5 text-gold" />
                      <span>Módulo de Avaliação pronto para integração</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
