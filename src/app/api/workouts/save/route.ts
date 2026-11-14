import { NextResponse } from "next/server";
import { createClient } from "@/lib/server";
import type { ExercisePrescription } from "@/types/lps";

interface SaveWorkoutPayload {
  workoutId?: string;
  selectedAthleteId?: string;
  name?: string;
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

    // 1. Check if a workout record already exists for this athlete_id
    const { data: existingRows, error: lookupError } = await supabase
      .from("workouts")
      .select("id, athlete_id, name, content, created_at")
      .eq("athlete_id", selectedAthleteId)
      .order("created_at", { ascending: false })
      .limit(1);

    if (lookupError) {
      return NextResponse.json(
        {
          error: `Erro ao consultar tabela workouts no Supabase (${lookupError.message}). Execute o script SQL de preparação da tabela workouts no painel do Supabase.`,
          code: lookupError.code,
        },
        { status: 500 }
      );
    }

    const existingWorkoutId = existingRows?.[0]?.id
      ? String(existingRows[0].id)
      : body.workoutId && UUID_REGEX.test(body.workoutId)
        ? body.workoutId
        : undefined;

    if (existingWorkoutId && existingRows && existingRows.length > 0) {
      // Update existing workout for the athlete
      const { data: updatedRow, error: updateError } = await supabase
        .from("workouts")
        .update({
          athlete_id: selectedAthleteId,
          name: workoutName,
          content: jsonbContent,
        })
        .eq("id", existingWorkoutId)
        .select("id, athlete_id, name, content, created_at")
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

    // Insert (or Upsert) new workout row for this athlete
    const insertPayload: Record<string, unknown> = {
      athlete_id: selectedAthleteId,
      name: workoutName,
      content: jsonbContent,
    };

    if (existingWorkoutId) {
      insertPayload.id = existingWorkoutId;
    }

    const { data: insertedRow, error: insertError } = await supabase
      .from("workouts")
      .upsert(insertPayload, { onConflict: "id" })
      .select("id, athlete_id, name, content, created_at")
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
