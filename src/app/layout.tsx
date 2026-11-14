import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AppShell } from "@/components/features/navigation/app-shell";
import { fetchActiveAthletesServer } from "@/lib/server";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "LPS Personal | Plataforma de Alta Performance para Personal Trainers",
  description:
    "SaaS premium para prescrição biomecânica na Sala de Comando e execução ágil no Chão de Fábrica.",
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialAthletes = await fetchActiveAthletesServer();

  return (
    <html lang="pt-BR" className="dark">
      <body
        className={`${inter.className} min-h-screen bg-zinc-950 bg-onyx-radial text-zinc-100 selection:bg-gold/25 selection:text-gold`}
      >
        <AppShell initialAthletes={initialAthletes}>{children}</AppShell>
      </body>
    </html>
  );
}
