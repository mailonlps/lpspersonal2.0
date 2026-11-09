import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;
let legacyMetadataCleaned = false;

export function createClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  if (!browserClient) {
    browserClient = createBrowserClient(supabaseUrl, supabaseAnonKey);
  }

  return browserClient;
}

/**
 * Safely strips legacy `lps_workouts` / `lps_athletes` from `user.user_metadata`
 * AFTER the user is already authenticated on the dashboard, keeping the JWT and
 * cookies lightweight (< 1.5 KB) without contending with `signInWithPassword` locks.
 */
export async function cleanupLegacyUserMetadataIfNeeded(): Promise<void> {
  if (typeof window === "undefined" || legacyMetadataCleaned) return;
  legacyMetadataCleaned = true;

  const client = createClient();
  if (!client) return;

  try {
    const {
      data: { user },
    } = await client.auth.getUser();

    const meta = user?.user_metadata;
    if (meta && ("lps_workouts" in meta || "lps_athletes" in meta)) {
      try {
        if (meta.lps_athletes) {
          window.localStorage.setItem(
            "lps_fallback_athletes",
            JSON.stringify(meta.lps_athletes)
          );
        }
      } catch {
        // Ignore localStorage quota warnings
      }

      await client.auth.updateUser({
        data: {
          lps_workouts: null,
          lps_athletes: null,
        },
      });
    }
  } catch {
    // Non-blocking background cleanup
  }
}
