import type { WebImageSearchResultItem } from "@/types/lps";

const YOUTUBE_URL_REGEX =
  /(?:youtube(?:-nocookie)?\.com\/(?:[^/\n\s]+\/\S+\/|(?:v|e(?:mbed)?|shorts|live)\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;

/**
 * Extracts a clean 11-character YouTube video_id via Regex from any YouTube URL
 * (watch?v=, youtu.be/, youtube.com/shorts/, embed/, live/) or raw 11-char ID.
 */
export function extractYouTubeVideoId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  const regexMatch = input.match(YOUTUBE_URL_REGEX);
  if (regexMatch?.[1]) {
    return regexMatch[1];
  }

  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  return null;
}

/**
 * Generates an Onyx/Gold self-contained SVG Data URI diagram for an exercise.
 * Because it is a `data:image/svg+xml;utf8,...` URI stored directly inside Dexie.js,
 * it renders instantaneously in 100% Offline Mode (zero network needed in underground gyms).
 */
export function buildOfflineBiomechanicsSvgDataUrl(
  exerciseName: string,
  muscleGroup: string,
  cadence = "3010"
): string {
  const safeName = exerciseName
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const safeMuscle = muscleGroup
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#09090b"/>
      <stop offset="55%" stop-color="#121216"/>
      <stop offset="100%" stop-color="#18181b"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#D4AF37"/>
      <stop offset="100%" stop-color="#F3E5AB"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" rx="18" fill="url(#bg)"/>
  <rect x="8" y="8" width="624" height="344" rx="14" fill="none" stroke="#D4AF37" stroke-opacity="0.35" stroke-width="1.5"/>
  <g stroke="#27272a" stroke-width="1" opacity="0.65">
    <line x1="40" y1="90" x2="600" y2="90"/>
    <line x1="40" y1="180" x2="600" y2="180"/>
    <line x1="40" y1="270" x2="600" y2="270"/>
    <line x1="160" y1="40" x2="160" y2="320"/>
    <line x1="320" y1="40" x2="320" y2="320"/>
    <line x1="480" y1="40" x2="480" y2="320"/>
  </g>
  <circle cx="515" cy="175" r="78" fill="#D4AF37" fill-opacity="0.06" stroke="#D4AF37" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="6 4"/>
  <circle cx="515" cy="175" r="46" fill="#D4AF37" fill-opacity="0.1" stroke="#D4AF37" stroke-opacity="0.6" stroke-width="1.5"/>
  <path d="M475 210 L500 155 L535 182 L555 130" fill="none" stroke="url(#goldGrad)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="475" cy="210" r="5" fill="#D4AF37"/>
  <circle cx="500" cy="155" r="5" fill="#D4AF37"/>
  <circle cx="535" cy="182" r="5" fill="#D4AF37"/>
  <circle cx="555" cy="130" r="6" fill="#F3E5AB"/>
  <rect x="34" y="34" width="218" height="28" rx="8" fill="#D4AF37" fill-opacity="0.15" stroke="#D4AF37" stroke-opacity="0.5"/>
  <text x="48" y="52" fill="#D4AF37" font-family="system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="1.6">PLANO B • IMAGEM OFFLINE DEXIE</text>
  <text x="34" y="128" fill="#f4f4f5" font-family="system-ui, sans-serif" font-size="22" font-weight="800">${safeName}</text>
  <text x="34" y="160" fill="#D4AF37" font-family="system-ui, sans-serif" font-size="14" font-weight="600" letter-spacing="0.8">VETOR: ${safeMuscle.toUpperCase()}</text>
  <rect x="34" y="205" width="360" height="1" fill="#27272a"/>
  <text x="34" y="238" fill="#a1a1aa" font-family="system-ui, sans-serif" font-size="13" font-weight="600">CADÊNCIA PRESCRITA: ${cadence} • CONTROLE EXCÊNTRICO</text>
  <text x="34" y="264" fill="#71717a" font-family="system-ui, sans-serif" font-size="12">Estabilidade escapular e alinhamento articular sob tensão contínua.</text>
  <rect x="34" y="292" width="265" height="30" rx="8" fill="#18181b" stroke="#3f3f46"/>
  <text x="48" y="311" fill="#e4e4e7" font-family="system-ui, sans-serif" font-size="11" font-weight="600">LPS PERSONAL • CACHE LOCAL ATIVO</text>
</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function getCuratedWebExerciseImages(
  rawQuery: string
): WebImageSearchResultItem[] {
  const queryTitle = rawQuery.trim() || "Execução Biomecânica";

  return [
    {
      id: "curated-diagram-primary",
      title: `${queryTitle} — Diagrama Vetorial Onyx/Gold`,
      sourceLabel: "LPS Biomechanics Lab",
      thumbnailUrl: buildOfflineBiomechanicsSvgDataUrl(
        queryTitle,
        "Vetor Primário & Estabilidade",
        "3010"
      ),
      imageUrl: buildOfflineBiomechanicsSvgDataUrl(
        queryTitle,
        "Vetor Primário & Estabilidade",
        "3010"
      ),
    },
    {
      id: "curated-diagram-eccentric",
      title: `${queryTitle} — Fase Excêntrica & Controle Articular`,
      sourceLabel: "LPS Biomechanics Lab",
      thumbnailUrl: buildOfflineBiomechanicsSvgDataUrl(
        queryTitle,
        "Controle Excêntrico Estrito",
        "4010"
      ),
      imageUrl: buildOfflineBiomechanicsSvgDataUrl(
        queryTitle,
        "Controle Excêntrico Estrito",
        "4010"
      ),
    },
  ];
}
