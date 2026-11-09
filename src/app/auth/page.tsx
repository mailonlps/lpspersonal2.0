import type { Metadata } from "next";
import { AuthForm } from "@/components/features/auth/auth-form";

export const metadata: Metadata = {
  title: "Autenticação | LPS Personal",
  description:
    "Acesso exclusivo para Personal Trainers à Sala de Comando e Chão de Fábrica do LPS Personal.",
};

export default function AuthPage() {
  return (
    <section
      aria-label="Autenticação LPS Personal"
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-950 bg-onyx-radial px-4 py-12"
    >
      {/* Subtle ambient Gold glow in background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-gold/10 blur-[120px]"
      />

      <div className="relative z-10 flex w-full justify-center">
        <AuthForm />
      </div>
    </section>
  );
}
