"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const CORE_APP_SHELL_ROUTES = [
  "/",
  "/athletes",
  "/factory-floor",
  "/loads",
  "/agenda",
  "/settings",
];

export function PwaManager() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Pré-aquece o Router Cache em memória do Next.js (e o RSC_CACHE do Service Worker) quando online
    function warmNextRouterCache() {
      if (!navigator.onLine) return;
      for (const route of CORE_APP_SHELL_ROUTES) {
        try {
          router.prefetch(route);
        } catch {
          // Ignore prefetch warnings
        }
      }
    }

    warmNextRouterCache();

    // 2. Regista o Service Worker do App Shell Offline
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }

          if (navigator.onLine) {
            void navigator.serviceWorker.ready.then((readyReg) => {
              readyReg.active?.postMessage({
                type: "WARM_APP_SHELL",
                routes: CORE_APP_SHELL_ROUTES,
              });
              // Reexecuta o prefetch após o SW assumir o controle para garantir populamento do RSC_CACHE
              setTimeout(warmNextRouterCache, 600);
            });
          }
        })
        .catch((err) => {
          console.warn("[LPS PWA] Falha ao registar Service Worker:", err);
        });
    }

    window.addEventListener("online", warmNextRouterCache);
    return () => {
      window.removeEventListener("online", warmNextRouterCache);
    };
  }, [router]);

  return null;
}
