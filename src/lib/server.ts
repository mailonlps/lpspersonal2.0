import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type {
  AthleteRecord,
  CommandCenterSnapshot,
  ExercisePrescription,
  StudentTelemetry,
} from "@/types/lps";

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const cookieStore = cookies();

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[]
      ) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Ignored when called from a Server Component render pass
        }
      },
    },
  });
}

function formatTrainerName(user: User): string {
  const metaName =
    user.user_metadata?.full_name ??
    user.user_metadata?.name ??
    user.user_metadata?.display_name;

  if (typeof metaName === "string" && metaName.trim().length > 0) {
    return metaName.trim();
  }

  if (user.email) {
    const localPart = user.email.split("@")[0] ?? "Treinador";
    return localPart
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  }

  return "Treinador LPS";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number
): Promise<T | null> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

export async function fetchActiveAthletesServer(): Promise<AthleteRecord[]> {
  const supabase = createClient();
  if (!supabase) return [];

  try {
    const sessionRes = await withTimeout(supabase.auth.getSession(), 1500);
    let user: User | null = sessionRes?.data?.session?.user ?? null;
    if (!user) {
      const userRes = await withTimeout(supabase.auth.getUser(), 1500);
      user = userRes?.data?.user ?? null;
    }
    if (!user) return [];

    const queryResult = await withTimeout(
      supabase
        .from("athletes")
        .select("id, trainer_id, name, email, status, created_at")
        .eq("status", "ativo")
        .order("created_at", { ascending: false }),
      2000
    );

    if (queryResult && !queryResult.error && Array.isArray(queryResult.data)) {
      return queryResult.data.map((row) => ({
        id: String(row.id),
        trainer_id: String(
          (row as Record<string, unknown>).trainer_id ?? user?.id ?? ""
        ),
        name: String(row.name ?? "Atleta LPS"),
        email: String(row.email ?? ""),
        status: row.status === "inativo" ? "inativo" : "ativo",
        created_at: String(row.created_at ?? new Date().toISOString()),
      }));
    }
  } catch (err) {
    console.error("[LPS Server] Erro ao buscar atletas ativos:", err);
  }

  return [];
}

export async function fetchAllAthletesServer(): Promise<{
  user: { id: string; email: string } | null;
  trainerName: string;
  athletes: AthleteRecord[];
}> {
  const supabase = createClient();
  if (!supabase) {
    return { user: null, trainerName: "Treinador LPS", athletes: [] };
  }

  const sessionRes = await withTimeout(supabase.auth.getSession(), 1500);
  let user: User | null = sessionRes?.data?.session?.user ?? null;

  if (!user) {
    const userRes = await withTimeout(supabase.auth.getUser(), 1500);
    user = userRes?.data?.user ?? null;
  }

  if (!user) {
    return { user: null, trainerName: "Treinador LPS", athletes: [] };
  }

  const trainerName = formatTrainerName(user);

  const parseServerTags = (rawTags: unknown): string[] => {
    if (Array.isArray(rawTags)) {
      return rawTags.map((item) => String(item ?? "").trim()).filter(Boolean);
    }
    if (typeof rawTags === "string" && rawTags.trim().length > 0) {
      const trimmed = rawTags.trim();
      const unwrapped =
        trimmed.startsWith("{") && trimmed.endsWith("}")
          ? trimmed.slice(1, -1)
          : trimmed;
      return unwrapped
        .split(",")
        .map((item) => item.trim().replace(/^"|"$/g, ""))
        .filter(Boolean);
    }
    return [];
  };

  const mapServerRow = (row: Record<string, unknown>): AthleteRecord => ({
    id: String(row.id),
    trainer_id: String(row.trainer_id ?? user?.id ?? ""),
    name: String(row.name ?? "Atleta LPS"),
    email: String(row.email ?? ""),
    status: row.status === "inativo" ? "inativo" : "ativo",
    created_at: String(row.created_at ?? new Date().toISOString()),
    telefone: row.telefone ? String(row.telefone) : null,
    objetivo: row.objetivo ? String(row.objetivo) : null,
    tags: parseServerTags(row.tags),
    observacoes_medicas: row.observacoes_medicas
      ? String(row.observacoes_medicas)
      : null,
    inativado_em: row.inativado_em ? String(row.inativado_em) : null,
  });

  try {
    const fullQuery = await withTimeout(
      supabase
        .from("athletes")
        .select(
          "id, name, email, status, telefone, objetivo, tags, observacoes_medicas, inativado_em, created_at"
        )
        .order("created_at", { ascending: false }),
      2500
    );

    if (fullQuery && !fullQuery.error && Array.isArray(fullQuery.data)) {
      return {
        user: { id: user.id, email: user.email ?? "" },
        trainerName,
        athletes: fullQuery.data.map((row) =>
          mapServerRow(row as Record<string, unknown>)
        ),
      };
    }

    const coreQuery = await withTimeout(
      supabase
        .from("athletes")
        .select("id, name, email, status, created_at")
        .order("created_at", { ascending: false }),
      2500
    );

    if (coreQuery && !coreQuery.error && Array.isArray(coreQuery.data)) {
      return {
        user: { id: user.id, email: user.email ?? "" },
        trainerName,
        athletes: coreQuery.data.map((row) =>
          mapServerRow(row as Record<string, unknown>)
        ),
      };
    }
  } catch (err) {
    console.error("[LPS Server] Erro ao buscar todos os atletas:", err);
  }

  return {
    user: { id: user.id, email: user.email ?? "" },
    trainerName,
    athletes: [],
  };
}

export async function getCommandCenterSnapshot(): Promise<CommandCenterSnapshot> {
  const supabase = createClient();

  if (!supabase) {
    return {
      user: null,
      trainerName: "Treinador LPS",
      trainerEmail: "",
      trainerInitials: "LP",
      athletes: [],
      athletesCount: 0,
      todaySessionsCount: 0,
      activeWorkoutsCount: 0,
      complianceRate: null,
      activeStudent: null,
      initialExercises: [],
    };
  }

  const sessionRes = await withTimeout(supabase.auth.getSession(), 1500);
  let user: User | null = sessionRes?.data?.session?.user ?? null;

  if (!user) {
    const userRes = await withTimeout(supabase.auth.getUser(), 1500);
    user = userRes?.data?.user ?? null;
  }

  if (!user) {
    return {
      user: null,
      trainerName: "Treinador LPS",
      trainerEmail: "",
      trainerInitials: "LP",
      athletes: [],
      athletesCount: 0,
      todaySessionsCount: 0,
      activeWorkoutsCount: 0,
      complianceRate: null,
      activeStudent: null,
      initialExercises: [],
    };
  }

  const trainerName = formatTrainerName(user);
  let athletes: AthleteRecord[] = [];

  try {
    const queryResult = await withTimeout(
      supabase
        .from("athletes")
        .select("id, name, email, status, created_at")
        .eq("status", "ativo")
        .order("created_at", { ascending: false }),
      2000
    );

    if (queryResult && !queryResult.error && Array.isArray(queryResult.data)) {
      athletes = queryResult.data.map((row) => ({
        id: String(row.id),
        trainer_id: String(
          (row as Record<string, unknown>).trainer_id ?? user.id
        ),
        name: String(row.name ?? "Atleta LPS"),
        email: String(row.email ?? ""),
        status: row.status === "inativo" ? "inativo" : "ativo",
        created_at: String(row.created_at ?? new Date().toISOString()),
      }));
    }
  } catch (err) {
    console.error("[LPS Server] Erro ao buscar atletas no snapshot:", err);
  }

  const activeAthletes = athletes.filter((item) => item.status === "ativo");
  const athletesCount = activeAthletes.length;
  const firstActive = activeAthletes[0] ?? null;

  const activeStudent: StudentTelemetry | null = firstActive
    ? {
        id: firstActive.id,
        name: firstActive.name,
        email: firstActive.email,
        status: firstActive.status,
        tier: "Gold",
        goal: "Hipertrofia & Performance",
        readinessScore: 100,
        weeklyCompliance: 100,
        activeSplit: "Microciclo A • Hipertrofia & Força",
        lastSessionNote: `Atleta ${firstActive.name} (${firstActive.email}) registado e ativo sob a sua gestão.`,
      }
    : null;

  let initialExercises: ExercisePrescription[] = [];
  let activeWorkoutsCount = 0;

  if (
    firstActive &&
    user.user_metadata?.lps_workouts &&
    typeof user.user_metadata.lps_workouts === "object"
  ) {
    const workoutsMap = user.user_metadata.lps_workouts as Record<
      string,
      { exercises?: ExercisePrescription[] }
    >;
    activeWorkoutsCount = Object.keys(workoutsMap).length;
    const bundle = workoutsMap[firstActive.id];
    if (bundle && Array.isArray(bundle.exercises)) {
      initialExercises = [...bundle.exercises].sort(
        (a, b) => a.order - b.order
      );
    }
  }

  return {
    user: {
      id: user.id,
      email: user.email ?? "",
    },
    trainerName,
    trainerEmail: user.email ?? "",
    trainerInitials: getInitials(trainerName),
    athletes,
    athletesCount,
    todaySessionsCount: 0,
    activeWorkoutsCount,
    complianceRate: null,
    activeStudent,
    initialExercises,
  };
}
