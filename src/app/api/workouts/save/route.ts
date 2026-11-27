import { NextResponse } from "next/server";
import { createClient } from "@/lib/server";
import type { ExercisePrescription } from "@/types/lps";

interface SaveWorkoutPayload {
  workoutId?: string;
  selectedAthleteId?: string;
  name?: string;
  createNewCopy?: boolean;
  content?: {
    workoutTitle?: string;
    athleteId?: string;
    athleteName?: string;
    blocks?: unknown[];
    exercises?: ExercisePrescription[];
    updatedAt?: string;
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as SaveWorkoutPayload;
    const selectedAthleteId = (
      body.selectedAthleteId ??
      body.content?.athleteId ??
      ""
    ).trim();

    if (!selectedAthleteId) {
      return NextResponse.json(
        {
          error:
            "Nenhum atleta selecionado. Selecione um atleta ativo no Flyout Menu antes de salvar a prescrição.",
        },
        { status: 400 }
      );
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        {
          error:
            "Cliente Supabase não configurado no servidor. Verifique as variáveis de ambiente.",
        },
        { status: 500 }
      );
    }

    // Validação estrita da sessão autenticada a partir dos cookies SSR
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    let trainerId = authUser?.id ?? null;
    if (!trainerId) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      trainerId = session?.user?.id ?? null;
    }

    if (!trainerId) {
      return NextResponse.json(
        {
          error:
            "Sessão não autenticada. Faça login novamente para salvar a prescrição.",
        },
        { status: 401 }
      );
    }

    const workoutName =
      (body.name ?? body.content?.workoutTitle ?? "").trim() ||
      "Microciclo A • Hipertrofia & Força";

    const jsonbContent = {
      workoutTitle: workoutName,
      athleteId: selectedAthleteId,
      athleteName: body.content?.athleteName ?? "",
      blocks: Array.isArray(body.content?.blocks) ? body.content.blocks : [],
      exercises: Array.isArray(body.content?.exercises)
        ? body.content.exercises
        : [],
      updatedAt: body.content?.updatedAt ?? new Date().toISOString(),
    };

    const createNewCopy = Boolean(body.createNewCopy);

    // 1. Consulta se já existe treino ativo para este atleta vinculado ao trainer_id autenticado
    const { data: existingRows, error: lookupError } = await supabase
      .from("workouts")
      .select("id, trainer_id, athlete_id, name, content, created_at")
      .eq("athlete_id", selectedAthleteId)
      .eq("trainer_id", trainerId)
      .order("created_at", { ascending: false })
      .limit(1);

    if (lookupError) {
      return NextResponse.json(
        {
          error: `Erro ao consultar tabela workouts no Supabase (${lookupError.message}).`,
          code: lookupError.code,
        },
        { status: 500 }
      );
    }

    const existingWorkoutId =
      !createNewCopy && existingRows?.[0]?.id
        ? String(existingRows[0].id)
        : !createNewCopy && body.workoutId && UUID_REGEX.test(body.workoutId)
          ? body.workoutId
          : undefined;

    if (!createNewCopy && existingWorkoutId && existingRows && existingRows.length > 0) {
      // Atualiza prescrição existente sob RLS estrito (trainer_id = auth.uid())
      const { data: updatedRow, error: updateError } = await supabase
        .from("workouts")
        .update({
          trainer_id: trainerId,
          athlete_id: selectedAthleteId,
          name: workoutName,
          content: jsonbContent,
        })
        .eq("id", existingWorkoutId)
        .eq("trainer_id", trainerId)
        .select("id, trainer_id, athlete_id, name, content, created_at")
        .single();

      if (updateError) {
        return NextResponse.json(
          {
            error: `Erro ao atualizar prescrição no Supabase: ${updateError.message}`,
            code: updateError.code,
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: "Treino salvo com sucesso!",
        workout: updatedRow,
      });
    }

    // Insere ou faz Upsert com trainer_id explícito
    const insertPayload: Record<string, unknown> = {
      trainer_id: trainerId,
      athlete_id: selectedAthleteId,
      name: workoutName,
      content: jsonbContent,
    };

    if (existingWorkoutId && !createNewCopy) {
      insertPayload.id = existingWorkoutId;
    }

    const { data: insertedRow, error: insertError } = await supabase
      .from("workouts")
      .upsert(insertPayload, { onConflict: "id" })
      .select("id, trainer_id, athlete_id, name, content, created_at")
      .single();

    if (insertError) {
      return NextResponse.json(
        {
          error: `Erro ao inserir prescrição no Supabase: ${insertError.message}`,
          code: insertError.code,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Treino salvo com sucesso!",
      workout: insertedRow,
    });
  } catch (err) {
    console.error("[API /api/workouts/save] Exceção ao salvar treino:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro inesperado ao salvar a prescrição de treino.",
      },
      { status: 500 }
    );
  }
}
