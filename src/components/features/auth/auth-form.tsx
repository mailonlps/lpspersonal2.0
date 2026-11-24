"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsInput } from "@/components/ui/lps-input";
import { createClient } from "@/lib/supabase/client";
import {
  resolveOfflineSafeTrainerSession,
  saveCachedTrainerProfileFromUser,
} from "@/lib/supabase/offline-auth";
import { cn } from "@/lib/utils";

type AuthMode = "login" | "register";

async function withAuthTimeout<T>(
  promise: PromiseLike<T>,
  timeoutMs = 12000
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          "Tempo limite excedido ao comunicar com o servidor de autenticação. Tente novamente."
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([Promise.resolve(promise), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function translateSupabaseError(rawMessage: string): string {
  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes("invalid login credentials") ||
    normalized.includes("invalid_credentials")
  ) {
    return "Palavra-passe incorreta ou e-mail não registado. Verifique as suas credenciais.";
  }

  if (normalized.includes("email not confirmed")) {
    return "E-mail pendente de confirmação. Verifique a sua caixa de entrada para ativar o acesso.";
  }

  if (
    normalized.includes("user already registered") ||
    normalized.includes("already exists")
  ) {
    return "Este endereço de e-mail já está registado no LPS Personal.";
  }

  if (normalized.includes("password should be at least")) {
    return "A palavra-passe deve conter no mínimo 6 caracteres.";
  }

  if (
    normalized.includes("rate limit") ||
    normalized.includes("for security purposes")
  ) {
    return "Limite de tentativas excedido por segurança. Aguarde alguns segundos e tente novamente.";
  }

  if (normalized.includes("tempo limite")) {
    return rawMessage;
  }

  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Falha de ligação ao servidor de autenticação. Verifique a sua ligação à internet.";
  }

  return "Não foi possível concluir a autenticação. Verifique os dados informados e tente novamente.";
}

export function AuthForm() {
  const router = useRouter();

  const [mode, setMode] = useState<AuthMode>("login");
  const [fullName, setFullName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void resolveOfflineSafeTrainerSession().then(({ isAuthenticated }) => {
      if (active && isAuthenticated) {
        router.replace("/");
      }
    });

    return () => {
      active = false;
    };
  }, [router]);

  function handleModeChange(nextMode: AuthMode) {
    if (isLoading || nextMode === mode) return;
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();

    if (!trimmedEmail || !password) {
      setErrorMessage("Preencha o seu e-mail profissional e a palavra-passe.");
      return;
    }

    if (mode === "register" && trimmedName.length < 2) {
      setErrorMessage(
        "Informe o seu nome completo para identificação profissional."
      );
      return;
    }

    if (password.length < 6) {
      setErrorMessage("A palavra-passe deve possuir pelo menos 6 caracteres.");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrorMessage(
        "Dispositivo sem ligação à Internet. Conecte-se uma primeira vez para iniciar sessão no LPS Personal."
      );
      return;
    }

    const supabase = createClient();

    if (!supabase) {
      setErrorMessage(
        "Cliente Supabase não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no ficheiro .env.local."
      );
      return;
    }

    setIsLoading(true);

    try {
      if (mode === "login") {
        const { data, error } = await withAuthTimeout(
          supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          })
        );

        if (error) {
          setErrorMessage(translateSupabaseError(error.message));
          return;
        }

        if (data.session) {
          if (data.session.user) {
            saveCachedTrainerProfileFromUser(data.session.user);
          }
          router.push("/");
          return;
        }

        setErrorMessage(
          "Não foi possível iniciar a sessão. Verifique as suas credenciais."
        );
        return;
      }

      const { data, error } = await withAuthTimeout(
        supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
            },
          },
        })
      );

      if (error) {
        setErrorMessage(translateSupabaseError(error.message));
        return;
      }

      if (data.session) {
        if (data.session.user) {
          saveCachedTrainerProfileFromUser(data.session.user);
        }
        router.push("/");
        return;
      }

      setSuccessMessage(
        "Conta criada com sucesso. Confirme o link enviado para o seu e-mail antes de aceder à Sala de Comando."
      );
      setPassword("");
      setMode("login");
    } catch (err) {
      const fallbackMsg =
        err instanceof Error
          ? translateSupabaseError(err.message)
          : translateSupabaseError("");
      setErrorMessage(fallbackMsg);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md space-y-6">
      {/* Top Brand Header */}
      <div className="flex flex-col items-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/50 bg-gold/10 text-gold shadow-gold-sm">
          <Sparkles className="h-6 w-6" />
        </div>

        <div className="mt-4 flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
            LPS Personal
          </h1>
          <span className="rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-gold">
            PRO
          </span>
        </div>

        <p className="mt-1.5 text-sm text-zinc-400">
          Acesso exclusivo à Sala de Comando e Prescrição de Elite
        </p>
      </div>

      {/* Main GlassCard Container */}
      <GlassCard variant="gold-accent" padding="lg" className="space-y-6">
        {/* Segmented Mode Toggle ("Login" vs "Criar Conta") */}
        <div
          role="tablist"
          aria-label="Modo de Autenticação"
          className="grid grid-cols-2 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1"
        >
          {(
            [
              { id: "login", label: "Login" },
              { id: "register", label: "Criar Conta" },
            ] as const
          ).map((tab) => {
            const isActive = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleModeChange(tab.id)}
                className={cn(
                  "relative z-10 h-10 rounded-lg text-xs font-semibold uppercase tracking-wider transition-colors",
                  isActive
                    ? "text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="lps-auth-mode-pill"
                    className="absolute inset-0 -z-10 rounded-lg bg-gold shadow-gold-sm"
                    transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  />
                ) : null}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <AnimatePresence initial={false} mode="popLayout">
            {mode === "register" ? (
              <motion.div
                key="register-name-field"
                initial={{ opacity: 0, height: 0, y: -6 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0, y: -6 }}
                transition={{ duration: 0.2 }}
              >
                <LpsInput
                  id="auth-full-name"
                  label="Nome do Treinador"
                  type="text"
                  autoComplete="name"
                  placeholder="Ex: Coach Rodrigo Silva"
                  icon={User}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isLoading}
                  hasError={Boolean(errorMessage && !fullName.trim())}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>

          <LpsInput
            id="auth-email"
            label="E-mail Profissional"
            type="email"
            autoComplete="email"
            placeholder="treinador@lpspersonal.com.br"
            icon={Mail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
            hasError={Boolean(errorMessage)}
            required
          />

          <LpsInput
            id="auth-password"
            label="Palavra-passe"
            type={showPassword ? "text" : "password"}
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            placeholder="Mínimo de 6 caracteres"
            icon={Lock}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            hasError={Boolean(errorMessage)}
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                tabIndex={-1}
                aria-label={
                  showPassword
                    ? "Ocultar palavra-passe"
                    : "Mostrar palavra-passe"
                }
                className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:text-gold focus:outline-none"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
          />

          {/* Discreet Dark-Red Error Feedback */}
          <AnimatePresence mode="wait">
            {errorMessage ? (
              <motion.div
                key="auth-error-alert"
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="flex items-start gap-3 rounded-xl border border-red-900/70 bg-red-950/45 px-3.5 py-3 text-xs leading-relaxed text-red-200/95"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{errorMessage}</span>
              </motion.div>
            ) : null}

            {successMessage ? (
              <motion.div
                key="auth-success-alert"
                role="status"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="flex items-start gap-3 rounded-xl border border-gold/40 bg-gold/10 px-3.5 py-3 text-xs leading-relaxed text-zinc-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                <span>{successMessage}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Primary Gold Submit Button with LpsPulse Heartbeat Loader */}
          <div className="pt-2">
            <GoldButton
              type="submit"
              variant="primary"
              size="fat-finger"
              isLoading={isLoading}
              loadingLabel={
                mode === "login"
                  ? "A validar credenciais"
                  : "A registar treinador"
              }
              icon={<ArrowRight className="h-4 w-4" />}
              className="w-full"
            >
              {mode === "login"
                ? "Entrar na Sala de Comando"
                : "Criar Conta Profissional"}
            </GoldButton>
          </div>
        </form>

        {/* Footer Security Badge */}
        <div className="flex items-center justify-center gap-2 border-t border-zinc-800/80 pt-4 text-[11px] text-zinc-500">
          <ShieldCheck className="h-3.5 w-3.5 text-gold" />
          <span>Autenticação encriptada via Supabase Auth</span>
        </div>
      </GlassCard>
    </div>
  );
}
