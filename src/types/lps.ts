import type { LucideIcon } from "lucide-react";

export interface NavItem {
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  isPrimaryAction?: boolean;
}

export type AthleteStatus = "ativo" | "inativo";

export interface AthleteRecord {
  id: string;
  trainer_id: string;
  name: string;
  email: string;
  status: AthleteStatus;
  created_at: string;
  telefone?: string | null;
  objetivo?: string | null;
  tags?: string[];
  observacoes_medicas?: string | null;
  inativado_em?: string | null;
}

export interface WorkoutRecord {
  id: string;
  athlete_id: string;
  trainer_id: string;
  title: string;
  status: "ativo" | "arquivado";
  created_at: string;
}

export type WorkoutBlockType = "strength" | "interval";

export interface IntervalBlockConfig {
  id: string;
  workTime: number;
  restTime: number;
  cycleRestTime: number;
  rounds: number;
}

export interface ExercisePrescription {
  id: string;
  workoutId?: string;
  athleteId?: string;
  order: number;
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string;
  loadKg: number;
  restSeconds: number;
  cadence: string;
  rpeTarget: number;
  completedInGym?: boolean;
  supersetId?: string | null;
  blockType?: WorkoutBlockType;
  workTime?: number;
  restTime?: number;
  cycleRestTime?: number;
  rounds?: number;
  videoId?: string | null;
  imageUrl?: string | null;
}

export interface ExerciseLogRecord {
  id: string;
  trainer_id?: string;
  athlete_id: string;
  workout_id?: string | null;
  exercise_id?: string | null;
  exercise_name: string;
  load_kg: number;
  sets: number;
  reps: string;
  volume_kg: number;
  performed_date: string;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type AppointmentModality = "presencial" | "online";

export type AppointmentStatus =
  | "scheduled"
  | "completed"
  | "missed"
  | "rescheduled";

export interface AppointmentRecord {
  id: string;
  trainer_id?: string;
  athlete_id?: string | null;
  title?: string | null;
  is_block: boolean;
  appointment_date: string;
  start_time: string;
  end_time: string;
  modality: AppointmentModality;
  status: AppointmentStatus;
  recurrence_group_id?: string | null;
  recurrence_days?: number[] | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type CheckinSessionType = "with_trainer" | "solo";

export interface TrainingCheckinRecord {
  id: string;
  trainer_id?: string;
  athlete_id: string;
  appointment_id?: string | null;
  workout_id?: string | null;
  checkin_date: string;
  session_type: CheckinSessionType;
  photo_url?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TrainerProfileRecord {
  user_id: string;
  full_name?: string | null;
  brand_name: string;
  avatar_url?: string | null;
  cref?: string | null;
  bio?: string | null;
  whatsapp?: string | null;
  instagram?: string | null;
  default_rest_seconds: number;
  load_step_kg: number;
  default_session_minutes: number;
  default_hourly_rate?: number | null;
  inactive_alert_days: number;
  whatsapp_confirm_template: string;
  whatsapp_reengage_template: string;
  created_at: string;
  updated_at: string;
}

export interface YouTubeSearchVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationHint?: string;
  durationSeconds?: number;
  videoUrl?: string;
  isShort?: boolean;
}

export interface WebImageSearchResultItem {
  id: string;
  title: string;
  sourceLabel: string;
  thumbnailUrl: string;
  imageUrl: string;
}

export interface StudentTelemetry {
  id: string;
  name: string;
  email?: string;
  status?: AthleteStatus;
  tier: "Black" | "Gold" | "Performance";
  goal: string;
  readinessScore: number;
  weeklyCompliance: number;
  activeSplit: string;
  lastSessionNote: string;
}

export interface CommandCenterSnapshot {
  user: {
    id: string;
    email: string;
  } | null;
  trainerName: string;
  trainerEmail: string;
  trainerInitials: string;
  athletes: AthleteRecord[];
  athletesCount: number;
  todaySessionsCount: number;
  activeWorkoutsCount: number;
  complianceRate: number | null;
  complianceLabel?: string;
  activeStudent: StudentTelemetry | null;
  initialExercises: ExercisePrescription[];
}
