import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AppShell } from "@/components/features/navigation/app-shell";
import { PwaManager } from "@/components/features/pwa/pwa-manager";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "LPS Personal | Plataforma de Alta Performance para Personal Trainers",
  description:
    "SaaS premium Offline-First para prescrição biomecânica na Sala de Comando, CRM de alunos, cargas e execução ágil no Chão de Fábrica.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LPS Personal",
  },
  icons: {
    icon: "/icons/icon-192.svg",
    apple: "/icons/icon-192.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="dark">
      <body
        className={`${inter.className} min-h-screen bg-zinc-950 bg-onyx-radial text-zinc-100 selection:bg-gold/25 selection:text-gold`}
      >
        <PwaManager />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
