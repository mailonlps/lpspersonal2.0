import { NextResponse, type NextRequest } from "next/server";

/**
 * Middleware leve compatível com App Shell PWA Offline-First:
 * Não bloqueia nem redireciona as rotas estáticas do App Shell (/, /athletes, /factory-floor, /loads)
 * no servidor, permitindo precache integral pelo Service Worker e navegação 100% offline.
 * A proteção de sessão ocorre de forma resiliente no cliente (AppShell + offline-auth.ts).
 */
export function middleware(_request: NextRequest) {
  return NextResponse.next();
}

export const config = {
  matcher: ["/auth/callback"],
};
