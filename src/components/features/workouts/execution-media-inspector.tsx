"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  Database,
  Eye,
  Film,
  Globe,
  Image as ImageIcon,
  Link2,
  Play,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { GoldButton } from "@/components/ui/gold-button";
import { LpsPulse } from "@/components/ui/lps-pulse";
import { getCachedExerciseMediaOffline } from "@/lib/dexie";
import {
  buildOfflineBiomechanicsSvgDataUrl,
  extractYouTubeVideoId,
} from "@/lib/media-catalog";
import { processAndUploadExerciseImage } from "@/lib/media-storage";
import type {
  ExercisePrescription,
  WebImageSearchResultItem,
  YouTubeSearchVideoItem,
} from "@/types/lps";
import { cn } from "@/lib/utils";

interface ExecutionMediaInspectorProps {
  exercise: ExercisePrescription;
  onUpdateMedia: (patch: {
    videoId?: string | null;
    imageUrl?: string | null;
  }) => void;
}

type ImageSourceTab = "upload" | "web";

function parseDurationStringToSeconds(str?: string): number | null {
  if (!str) return null;
  const clean = str.trim().toLowerCase();
  if (clean.endsWith("s") && !clean.includes(":")) {
    const s = parseInt(clean.replace("s", ""), 10);
    return isNaN(s) ? null : s;
  }
  if (clean.includes(":")) {
    const parts = clean.split(":").map((p) => parseInt(p, 10));
    if (parts.some(isNaN)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

/**
 * Regra Absoluta de Filtragem:
 * Condição A: Se o item possuir a identificação explícita de 'short' na URL, classifique-o como Vídeo curto.
 * Condição B: Se a duração do vídeo for inferior a 60 segundos, classifique-o como Vídeo curto.
 * Condição C: Qualquer item que não caia nas regras A ou B deve ser classificado obrigatoriamente como Vídeo longo.
 */
export function isYouTubeShortVideo(item: YouTubeSearchVideoItem): boolean {
  const candidateUrl = (
    item.videoUrl ||
    (item.isShort
      ? `https://www.youtube.com/shorts/${item.videoId}`
      : `https://www.youtube.com/watch?v=${item.videoId}`)
  ).toLowerCase();

  // Condição A: Se o item possuir a identificação explícita de 'short' na URL, classifique-o como Vídeo curto.
  if (candidateUrl.includes("short")) {
    return true;
  }

  // Condição B: Se a duração do vídeo for inferior a 60 segundos, classifique-o como Vídeo curto.
  if (
    typeof item.durationSeconds === "number" &&
    item.durationSeconds > 0 &&
    item.durationSeconds < 60
  ) {
    return true;
  }
  if (item.durationHint) {
    const parsedSecs = parseDurationStringToSeconds(item.durationHint);
    if (parsedSecs !== null && parsedSecs < 60) {
      return true;
    }
  }

  // Condição C: Qualquer item que não caia nas regras A ou B deve ser classificado obrigatoriamente como Vídeo longo.
  return false;
}

export function ExecutionMediaInspector({
  exercise,
  onUpdateMedia,
}: ExecutionMediaInspectorProps) {
  // YouTube Search & Manual URL State
  const [manualYoutubeUrl, setManualYoutubeUrl] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>(exercise.name);
  const [activeSearchQuery, setActiveSearchQuery] = useState<string>(
    exercise.name
  );
  const [videoResults, setVideoResults] = useState<YouTubeSearchVideoItem[]>(
    []
  );
  const [shortsResults, setShortsResults] = useState<YouTubeSearchVideoItem[]>(
    []
  );
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [nextShortsPageToken, setNextShortsPageToken] = useState<string | null>(
    null
  );
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [apiSource, setApiSource] = useState<string>("youtube_api_v3");
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(
    exercise.videoId ?? null
  );

  const extractedManualId = extractYouTubeVideoId(manualYoutubeUrl);

  // Dual Image Tabs State ("Upload/Galeria" vs "Pesquisar na Web")
  const [activeImageTab, setActiveImageTab] =
    useState<ImageSourceTab>("upload");
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [webImageQuery, setWebImageQuery] = useState<string>(exercise.name);
  const [webImageResults, setWebImageResults] = useState<
    WebImageSearchResultItem[]
  >([]);
  const [isSearchingWebImages, setIsSearchingWebImages] =
    useState<boolean>(false);
  const [isProcessingBlob, setIsProcessingBlob] = useState<boolean>(false);
  const [mediaFeedback, setMediaFeedback] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [cachedPreviewDataUrl, setCachedPreviewDataUrl] = useState<
    string | null
  >(null);
  const [showStaticPreview, setShowStaticPreview] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const executeYouTubeSearch = useCallback(async (queryText: string) => {
    const clean = queryText.trim();
    if (!clean) {
      setVideoResults([]);
      setShortsResults([]);
      setNextPageToken(null);
      setNextShortsPageToken(null);
      return;
    }

    setIsSearching(true);
    setVideoResults([]);
    setShortsResults([]);
    setNextPageToken(null);
    setNextShortsPageToken(null);
    setActiveSearchQuery(clean);
    try {
      const response = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      if (response.ok) {
        const data = (await response.json()) as {
          source?: string;
          videos?: YouTubeSearchVideoItem[];
          shorts?: YouTubeSearchVideoItem[];
          items?: YouTubeSearchVideoItem[];
          nextPageToken?: string | null;
          nextShortsPageToken?: string | null;
        };

        const incomingAll = [
          ...(data.items ?? []),
          ...(data.shorts ?? []),
          ...(data.videos ?? []),
        ];

        const seenIds = new Set<string>();
        const uniqueItems: YouTubeSearchVideoItem[] = [];
        for (const item of incomingAll) {
          if (item?.videoId && !seenIds.has(item.videoId)) {
            seenIds.add(item.videoId);
            uniqueItems.push(item);
          }
        }

        const separatedShorts: YouTubeSearchVideoItem[] = [];
        const separatedVideos: YouTubeSearchVideoItem[] = [];

        for (const item of uniqueItems) {
          if (isYouTubeShortVideo(item)) {
            separatedShorts.push({
              ...item,
              isShort: true,
              videoUrl:
                item.videoUrl ||
                `https://www.youtube.com/shorts/${item.videoId}`,
            });
          } else {
            separatedVideos.push({
              ...item,
              isShort: false,
              videoUrl:
                item.videoUrl ||
                `https://www.youtube.com/watch?v=${item.videoId}`,
            });
          }
        }

        setShortsResults(separatedShorts);
        setVideoResults(separatedVideos);
        setNextPageToken(data.nextPageToken ?? null);
        setNextShortsPageToken(data.nextShortsPageToken ?? null);
        setApiSource(data.source ?? "youtube_api_v3");
      } else {
        setVideoResults([]);
        setShortsResults([]);
        setNextPageToken(null);
        setNextShortsPageToken(null);
      }
    } catch (err) {
      console.error(
        "[LPS Media Inspector] Erro ao pesquisar vídeos no YouTube:",
        err
      );
      setVideoResults([]);
      setShortsResults([]);
      setNextPageToken(null);
      setNextShortsPageToken(null);
    } finally {
      setIsSearching(false);
    }
  }, []);

  const handleLoadMoreYouTubeVideos = useCallback(async () => {
    const queryToUse = (activeSearchQuery || searchQuery).trim();
    if (
      !queryToUse ||
      (!nextPageToken && !nextShortsPageToken) ||
      isLoadingMore
    ) {
      return;
    }

    setIsLoadingMore(true);
    try {
      const params = new URLSearchParams({ q: queryToUse });
      if (nextPageToken) {
        params.set("pageToken", nextPageToken);
      }
      if (nextShortsPageToken) {
        params.set("shortsPageToken", nextShortsPageToken);
      }

      const response = await fetch(
        `/api/youtube/search?${params.toString()}`,
        { cache: "no-store" }
      );
      if (response.ok) {
        const data = (await response.json()) as {
          source?: string;
          videos?: YouTubeSearchVideoItem[];
          shorts?: YouTubeSearchVideoItem[];
          items?: YouTubeSearchVideoItem[];
          nextPageToken?: string | null;
          nextShortsPageToken?: string | null;
        };

        const incomingAll = [
          ...(data.items ?? []),
          ...(data.shorts ?? []),
          ...(data.videos ?? []),
        ];

        setShortsResults((prevShorts) => {
          const currentShortIds = new Set(prevShorts.map((i) => i.videoId));
          const newShorts: YouTubeSearchVideoItem[] = [];

          for (const item of incomingAll) {
            if (
              item?.videoId &&
              !currentShortIds.has(item.videoId) &&
              isYouTubeShortVideo(item)
            ) {
              currentShortIds.add(item.videoId);
              newShorts.push({
                ...item,
                isShort: true,
                videoUrl:
                  item.videoUrl ||
                  `https://www.youtube.com/shorts/${item.videoId}`,
              });
            }
          }

          return [...prevShorts, ...newShorts];
        });

        setVideoResults((prevVideos) => {
          const currentVideoIds = new Set(prevVideos.map((i) => i.videoId));
          const newVideos: YouTubeSearchVideoItem[] = [];

          for (const item of incomingAll) {
            if (
              item?.videoId &&
              !currentVideoIds.has(item.videoId) &&
              !isYouTubeShortVideo(item)
            ) {
              currentVideoIds.add(item.videoId);
              newVideos.push({
                ...item,
                isShort: false,
                videoUrl:
                  item.videoUrl ||
                  `https://www.youtube.com/watch?v=${item.videoId}`,
              });
            }
          }

          return [...prevVideos, ...newVideos];
        });

        setNextPageToken(data.nextPageToken ?? null);
        setNextShortsPageToken(data.nextShortsPageToken ?? null);
      }
    } catch (err) {
      console.error(
        "[LPS Media Inspector] Erro ao carregar mais vídeos do YouTube:",
        err
      );
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    activeSearchQuery,
    searchQuery,
    nextPageToken,
    nextShortsPageToken,
    isLoadingMore,
  ]);

  const executeWebImageSearch = useCallback(async (queryText: string) => {
    const clean = queryText.trim();
    if (!clean) {
      setWebImageResults([]);
      return;
    }
    setIsSearchingWebImages(true);
    setMediaError(null);
    try {
      const response = await fetch(
        `/api/search-images?q=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const data = (await response.json()) as {
        items?: WebImageSearchResultItem[];
        error?: string;
      };
      if (response.ok) {
        setWebImageResults(data.items ?? []);
      } else {
        setWebImageResults([]);
        if (data.error) {
          setMediaError(data.error);
        }
      }
    } catch (err) {
      console.error(
        "[LPS Media Inspector] Erro ao pesquisar imagens na web:",
        err
      );
      setWebImageResults([]);
    } finally {
      setIsSearchingWebImages(false);
    }
  }, []);

  // Sync search inputs, initial results, and local Dexie cache ONLY when switching focused exercise
  const previousExerciseIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (previousExerciseIdRef.current === exercise.id) {
      return;
    }
    previousExerciseIdRef.current = exercise.id;

    setManualYoutubeUrl("");
    setSearchQuery(exercise.name);
    setWebImageQuery(exercise.name);
    setPreviewVideoId(exercise.videoId ?? null);
    setMediaError(null);
    setMediaFeedback(null);
    void executeYouTubeSearch(exercise.name);

    void getCachedExerciseMediaOffline(exercise.id).then((cached) => {
      setCachedPreviewDataUrl(cached);
    });
  }, [exercise.id, exercise.name, exercise.videoId, executeYouTubeSearch]);

  // Auto-load web images when switching to "Pesquisar na Web" tab
  useEffect(() => {
    if (activeImageTab === "web" && webImageResults.length === 0) {
      void executeWebImageSearch(exercise.name);
    }
  }, [
    activeImageTab,
    exercise.name,
    webImageResults.length,
    executeWebImageSearch,
  ]);

  function handleSelectVideo(videoId: string) {
    setPreviewVideoId(videoId);
    onUpdateMedia({ videoId });
  }

  function handleManualYoutubeUrlInput(nextValue: string) {
    setManualYoutubeUrl(nextValue);
    const id = extractYouTubeVideoId(nextValue);
    if (
      id &&
      (nextValue.includes("youtube.com") ||
        nextValue.includes("youtu.be") ||
        nextValue.trim().length === 11)
    ) {
      setPreviewVideoId(id);
      onUpdateMedia({ videoId: id });
    }
  }

  function handleSaveManualYoutubeUrl() {
    if (!extractedManualId) return;
    handleSelectVideo(extractedManualId);
  }

  function handleClearVideo() {
    setManualYoutubeUrl("");
    setPreviewVideoId(null);
    onUpdateMedia({ videoId: null });
  }

  async function handleIngestImageSource(
    source: File | Blob | string,
    originLabel: string
  ) {
    setIsProcessingBlob(true);
    setMediaError(null);
    setMediaFeedback(null);

    try {
      const { safeImageUrl, offlineDataUrl, uploadedToStorageBucket } =
        await processAndUploadExerciseImage({
          exerciseId: exercise.id,
          source,
        });

      setCachedPreviewDataUrl(offlineDataUrl);
      onUpdateMedia({ imageUrl: safeImageUrl });
      setShowStaticPreview(true);

      setMediaFeedback(
        uploadedToStorageBucket
          ? `${originLabel}: Blob enviado para Supabase Storage (exercise-media) e gravado no cache Dexie.js.`
          : `${originLabel}: Blob Anti-Hotlink processado e gravado no Supabase + cache Dexie.js.`
      );
    } catch (err) {
      console.error("[LPS Media Inspector] Erro ao processar Blob:", err);
      setMediaError(
        err instanceof Error
          ? err.message
          : "Falha ao processar o Blob da imagem."
      );
    } finally {
      setIsProcessingBlob(false);
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    void handleIngestImageSource(file, "Galeria / Upload");
    event.target.value = "";
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDraggingFile) {
      setIsDraggingFile(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingFile(false);
  }

  function handleDropFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingFile(false);

    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      void handleIngestImageSource(file, "Drag & Drop");
    } else {
      setMediaError(
        "Formato inválido. Arraste um ficheiro de imagem (JPG, PNG, WebP ou SVG)."
      );
    }
  }

  function handleGenerateOfflineDiagram() {
    const svgDataUrl = buildOfflineBiomechanicsSvgDataUrl(
      exercise.name,
      exercise.muscleGroup,
      exercise.cadence
    );
    void handleIngestImageSource(svgDataUrl, "Diagrama Vetorial");
  }

  const effectiveStaticPreviewSrc =
    cachedPreviewDataUrl || exercise.imageUrl || null;

  return (
    <div className="space-y-4 rounded-2xl border border-gold/30 bg-zinc-950/90 p-4">
      {/* Module Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 text-gold">
            <Film className="h-4 w-4" />
          </div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gold">
              Mídia de Execução • YouTube PT-BR & Anti-Hotlink
            </span>
            <p className="text-[11px] text-zinc-400">
              Busca direta YouTube PT-BR (maxResults=15) + Link Manual + Cache
              Dexie.js
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {exercise.videoId ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase text-gold">
              <Video className="h-3 w-3" />
              video_id: {exercise.videoId}
            </span>
          ) : (
            <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-500">
              Sem vídeo
            </span>
          )}

          {exercise.imageUrl ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-gold/40 bg-zinc-900 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-200">
              <Database className="h-3 w-3 text-gold" />
              Blob Offline Ativo
            </span>
          ) : null}
        </div>
      </div>

      {/* 1. YouTube Direct URL Input & Internal PT-BR Search Engine (Scrollable 15-20 Results) */}
      <div className="space-y-3">
        {/* Manual YouTube Link Input (Regex ID Extraction & Direct Save) */}
        <div className="space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-2.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gold" />
              <input
                type="text"
                value={manualYoutubeUrl}
                onChange={(e) => handleManualYoutubeUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && extractedManualId) {
                    e.preventDefault();
                    handleSaveManualYoutubeUrl();
                  }
                }}
                placeholder="Colar link do YouTube..."
                aria-label="Colar link do YouTube"
                className="h-9 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-gold focus:outline-none"
              />
            </div>

            <GoldButton
              type="button"
              variant="primary"
              disabled={!extractedManualId}
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={handleSaveManualYoutubeUrl}
              className="h-9 shrink-0 px-3.5 text-xs"
            >
              {extractedManualId && exercise.videoId === extractedManualId
                ? `ID Guardado (${extractedManualId})`
                : "Salvar Link Direto"}
            </GoldButton>
          </div>

          {manualYoutubeUrl.trim().length > 0 ? (
            <div className="flex items-center justify-between px-1 text-[11px]">
              {extractedManualId ? (
                <span className="font-semibold text-gold">
                  ID extraído via Regex: <code>{extractedManualId}</code> •
                  Vinculado diretamente ao Supabase
                </span>
              ) : (
                <span className="text-red-300/90">
                  Cole um link válido do YouTube (watch?v=, youtu.be/ ou
                  /shorts/)
                </span>
              )}
            </div>
          ) : null}
        </div>

        {/* Internal YouTube Search Bar */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void executeYouTubeSearch(searchQuery);
                }
              }}
              placeholder="Ou pesquisar vídeo no YouTube..."
              aria-label="Pesquisar vídeo de execução no YouTube"
              className="h-9 w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-gold focus:outline-none"
            />
          </div>

          <GoldButton
            type="button"
            variant="secondary"
            isLoading={isSearching}
            loadingLabel="A buscar"
            icon={<Search className="h-3.5 w-3.5" />}
            onClick={() => void executeYouTubeSearch(searchQuery)}
            className="h-9 shrink-0 px-3.5 text-xs"
          >
            Buscar no YouTube
          </GoldButton>

          {exercise.videoId ? (
            <button
              type="button"
              onClick={handleClearVideo}
              title="Desvincular vídeo atual"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-400 transition-colors hover:border-red-900/60 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Remover</span>
            </button>
          ) : null}
        </div>

        {/* Inline YouTube Video Preview Player */}
        <AnimatePresence>
          {previewVideoId ? (
            <motion.div
              key={previewVideoId}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden rounded-2xl border border-gold/40 bg-zinc-900/95 p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gold">
                  <Play className="h-3.5 w-3.5 fill-gold" />
                  Pré-visualização Rápida • ID: {previewVideoId}
                </span>

                <div className="flex items-center gap-2">
                  {exercise.videoId !== previewVideoId ? (
                    <GoldButton
                      type="button"
                      variant="primary"
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => handleSelectVideo(previewVideoId)}
                      className="h-7 px-3 text-[11px]"
                    >
                      Selecionar para a Ficha
                    </GoldButton>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-gold/20 px-2.5 py-1 text-[11px] font-bold text-gold">
                      <CheckCircle2 className="h-3 w-3" />
                      Guardado no Exercício
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setPreviewVideoId(null)}
                    aria-label="Fechar pré-visualização"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-gold/40 hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${previewVideoId}?rel=0&modestbranding=1&playsinline=1`}
                  title={`Pré-visualização ${exercise.name}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* YouTube Results Container: Split-View em 2 Colunas + Paginação Dupla Fixa */}
        {isSearching ? (
          <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
            <LpsPulse
              size="sm"
              label="A buscar Vídeos e Shorts no YouTube..."
            />
          </div>
        ) : videoResults.length > 0 || shortsResults.length > 0 ? (
          <div className="space-y-3.5">
            {/* Header resumo */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
              <span>
                {shortsResults.length} Shorts (Coluna Esquerda) •{" "}
                {videoResults.length} Vídeos Longos (Coluna Direita) • Clique em{" "}
                <strong className="text-zinc-300">Selecionar</strong>
              </span>
              <span className="uppercase tracking-wider text-gold/80">
                {apiSource === "youtube_api_v3"
                  ? "YouTube Data API v3"
                  : "Busca YouTube"}
              </span>
            </div>

            {/* BOTÃO 1 (TOPO): Centralizado logo abaixo da barra de pesquisa (antes de iniciar as colunas) */}
            {nextPageToken || nextShortsPageToken ? (
              <div className="flex justify-center pt-0.5 pb-1">
                <GoldButton
                  type="button"
                  variant="secondary"
                  isLoading={isLoadingMore}
                  loadingLabel="A carregar mais resultados..."
                  icon={<ChevronDown className="h-3.5 w-3.5" />}
                  onClick={() => void handleLoadMoreYouTubeVideos()}
                  className="h-9 w-full sm:w-auto px-6 text-xs shadow-gold-sm"
                >
                  Carregar Mais Resultados
                </GoldButton>
              </div>
            ) : null}

            {/* 1. Layout Estrito em Colunas (Split-View): Grid principal de 2 colunas no desktop */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Coluna da Esquerda (Vídeos curtos): Exiba EXCLUSIVAMENTE Shorts em grade de 2 colunas */}
              <div className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-3">
                <div className="mb-3 flex items-center justify-between border-b border-zinc-800/80 pb-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Vídeos Curtos (Shorts)</span>
                  </div>
                  <span className="rounded-md border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-semibold text-gold">
                    {shortsResults.length}{" "}
                    {shortsResults.length === 1 ? "Short" : "Shorts"}
                  </span>
                </div>

                {/* Rolagem natural de cima para baixo */}
                <div className="max-h-[620px] flex-1 overflow-y-auto pr-1">
                  {shortsResults.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      {shortsResults.map((shortVideo) => {
                        const isSelected =
                          exercise.videoId === shortVideo.videoId;
                        const isPreviewing =
                          previewVideoId === shortVideo.videoId;

                        return (
                          <div
                            key={`short-${shortVideo.videoId}`}
                            className={cn(
                              "group flex flex-col justify-between overflow-hidden rounded-xl border bg-zinc-900/90 transition-all",
                              isSelected
                                ? "border-gold ring-1 ring-gold/50 shadow-gold-sm"
                                : isPreviewing
                                  ? "border-gold/60"
                                  : "border-zinc-800/90 hover:border-zinc-700"
                            )}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewVideoId(shortVideo.videoId)
                              }
                              className="relative aspect-[9/16] max-h-[220px] w-full overflow-hidden bg-zinc-950 text-left"
                            >
                              <img
                                src={shortVideo.thumbnailUrl}
                                alt={shortVideo.title}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/45 opacity-0 transition-opacity group-hover:opacity-100">
                                <span className="inline-flex items-center gap-1 rounded-full border border-gold bg-zinc-950/90 px-2.5 py-1 text-[10px] font-bold text-gold shadow-gold-sm">
                                  <Play className="h-3 w-3 fill-gold" />
                                  Ver Short
                                </span>
                              </div>

                              <span className="absolute left-1.5 top-1.5 rounded bg-zinc-950/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-gold">
                                {shortVideo.durationHint ?? "Shorts"}
                              </span>

                              {isSelected ? (
                                <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-gold px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-zinc-950 shadow">
                                  <CheckCircle2 className="h-2.5 w-2.5 stroke-[2.5]" />
                                  Ativo
                                </span>
                              ) : null}
                            </button>

                            <div className="flex flex-1 flex-col justify-between space-y-2 p-2">
                              <div>
                                <p
                                  title={shortVideo.title}
                                  className="line-clamp-2 text-[11px] font-semibold leading-snug text-zinc-100"
                                >
                                  {shortVideo.title}
                                </p>
                                <p className="mt-0.5 truncate text-[10px] text-zinc-400">
                                  {shortVideo.channelTitle}
                                </p>
                              </div>

                              <div className="flex flex-col gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewVideoId(shortVideo.videoId)
                                  }
                                  className="flex h-7 w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold"
                                >
                                  <Eye className="h-3 w-3 shrink-0" />
                                  <span>Ver</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectVideo(shortVideo.videoId)
                                  }
                                  className={cn(
                                    "flex h-7 w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-bold transition-all active:scale-95",
                                    isSelected
                                      ? "bg-gold text-zinc-950 shadow-gold-sm"
                                      : "border border-gold/40 bg-gold/15 text-gold hover:bg-gold hover:text-zinc-950"
                                  )}
                                >
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  <span>
                                    {isSelected ? "Selecionado" : "Selecionar"}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800/80 bg-zinc-900/30 p-4 text-center text-xs text-zinc-500">
                      Nenhum vídeo curto encontrado nesta pesquisa.
                    </div>
                  )}
                </div>
              </div>

              {/* Coluna da Direita (Vídeos longos): Exiba EXCLUSIVAMENTE vídeos horizontais em lista vertical de 1 coluna */}
              <div className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-3">
                <div className="mb-3 flex items-center justify-between border-b border-zinc-800/80 pb-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-200">
                    <Video className="h-3.5 w-3.5 text-gold" />
                    <span>Vídeos Longos (Horizontais)</span>
                  </div>
                  <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
                    {videoResults.length}{" "}
                    {videoResults.length === 1 ? "Vídeo" : "Vídeos"}
                  </span>
                </div>

                {/* Rolagem natural de cima para baixo */}
                <div className="max-h-[620px] flex-1 overflow-y-auto pr-1">
                  {videoResults.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3">
                      {videoResults.map((video) => {
                        const isSelected = exercise.videoId === video.videoId;
                        const isPreviewing = previewVideoId === video.videoId;

                        return (
                          <div
                            key={`video-${video.videoId}`}
                            className={cn(
                              "group flex flex-col justify-between overflow-hidden rounded-xl border bg-zinc-900/85 transition-all",
                              isSelected
                                ? "border-gold ring-1 ring-gold/50 shadow-gold-sm"
                                : isPreviewing
                                  ? "border-gold/60"
                                  : "border-zinc-800/90 hover:border-zinc-700"
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => setPreviewVideoId(video.videoId)}
                              className="relative aspect-video w-full overflow-hidden bg-zinc-950 text-left"
                            >
                              <img
                                src={video.thumbnailUrl}
                                alt={video.title}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/45 opacity-0 transition-opacity group-hover:opacity-100">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold bg-zinc-950/90 px-3 py-1 text-[11px] font-bold text-gold shadow-gold-sm">
                                  <Play className="h-3 w-3 fill-gold" />
                                  Pré-visualizar
                                </span>
                              </div>

                              <span className="absolute left-2 top-2 rounded bg-zinc-950/85 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-gold">
                                {video.durationHint ?? "Vídeo"}
                              </span>

                              {isSelected ? (
                                <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-gold px-2 py-0.5 text-[10px] font-extrabold uppercase text-zinc-950 shadow">
                                  <CheckCircle2 className="h-3 w-3 stroke-[2.5]" />
                                  Ativo
                                </span>
                              ) : null}
                            </button>

                            <div className="flex flex-1 flex-col justify-between space-y-2.5 p-3">
                              <div>
                                <p
                                  title={video.title}
                                  className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-100"
                                >
                                  {video.title}
                                </p>
                                <p className="mt-0.5 truncate text-[10px] text-zinc-400">
                                  {video.channelTitle}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewVideoId(video.videoId)
                                  }
                                  className="flex h-8 min-w-[72px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-gold/40 hover:text-gold"
                                >
                                  <Eye className="h-3.5 w-3.5 shrink-0" />
                                  <span>Ver</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectVideo(video.videoId)
                                  }
                                  className={cn(
                                    "flex h-8 min-w-[110px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold transition-all active:scale-95",
                                    isSelected
                                      ? "bg-gold text-zinc-950 shadow-gold-sm"
                                      : "border border-gold/40 bg-gold/15 text-gold hover:bg-gold hover:text-zinc-950"
                                  )}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    {isSelected ? "Selecionado" : "Selecionar"}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800/80 bg-zinc-900/30 p-4 text-center text-xs text-zinc-500">
                      Nenhum vídeo longo encontrado nesta pesquisa.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* BOTÃO 2 (FUNDO): Centralizado no final do container principal */}
            {nextPageToken || nextShortsPageToken ? (
              <div className="flex justify-center pt-2">
                <GoldButton
                  type="button"
                  variant="secondary"
                  isLoading={isLoadingMore}
                  loadingLabel="A carregar mais resultados..."
                  icon={<ChevronDown className="h-3.5 w-3.5" />}
                  onClick={() => void handleLoadMoreYouTubeVideos()}
                  className="h-9 w-full sm:w-auto px-6 text-xs shadow-gold-sm"
                >
                  Carregar Mais Resultados
                </GoldButton>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 2. Dual Image Interface (Onyx/Gold Tabs: "Upload/Galeria" & "Pesquisar na Web") */}
      <div className="space-y-3 border-t border-zinc-800/80 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
            <ImageIcon className="h-3.5 w-3.5 text-gold" />
            <span>Imagem Estática Offline-First (Anti-Hotlink Blob)</span>
          </div>

          {/* Onyx/Gold Tab Switcher */}
          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/90 p-1">
            <button
              type="button"
              onClick={() => setActiveImageTab("upload")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                activeImageTab === "upload"
                  ? "bg-gold text-zinc-950 shadow-gold-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload/Galeria</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveImageTab("web")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                activeImageTab === "web"
                  ? "bg-gold text-zinc-950 shadow-gold-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Pesquisar na Web</span>
            </button>
          </div>
        </div>

        {/* Processing / Feedback / Error Alerts */}
        {isProcessingBlob ? (
          <div className="flex items-center justify-center rounded-xl border border-gold/40 bg-gold/10 px-4 py-4">
            <LpsPulse
              size="sm"
              label="A processar Blob -> Upload Supabase Storage + Cache Dexie.js"
            />
          </div>
        ) : null}

        {mediaFeedback ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
            <span className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {mediaFeedback}
            </span>
            <button
              type="button"
              onClick={() => setShowStaticPreview((prev) => !prev)}
              className="shrink-0 underline hover:text-zinc-100"
            >
              {showStaticPreview ? "Ocultar" : "Ver imagem"}
            </button>
          </div>
        ) : null}

        {mediaError ? (
          <div className="flex items-center gap-2 rounded-xl border border-red-900/80 bg-red-950/60 px-3 py-2 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{mediaError}</span>
          </div>
        ) : null}

        {/* TAB 1: UPLOAD / GALERIA (Desktop Drag & Drop + Mobile Native Gallery) */}
        {activeImageTab === "upload" ? (
          <div className="space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div
              role="button"
              tabIndex={0}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDropFile}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-all",
                isDraggingFile
                  ? "border-gold bg-gold/15 shadow-gold-sm"
                  : "border-zinc-800 bg-zinc-900/50 hover:border-gold/50 hover:bg-zinc-900/90"
              )}
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-gold/40 bg-gold/10 text-gold">
                <CloudUpload className="h-5 w-5" />
              </div>
              <p className="mt-2.5 text-xs font-bold text-zinc-100">
                Arraste e solte uma imagem aqui (Desktop) ou toque para abrir a
                Galeria (Mobile)
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">
                O ficheiro é convertido em Blob, enviado para o Supabase Storage
                e guardado em cache no Dexie.js
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleGenerateOfflineDiagram}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gold/30 bg-gold/10 px-3 py-1.5 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/20"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Gerar Diagrama Biomecânico Vetorial</span>
              </button>

              {effectiveStaticPreviewSrc ? (
                <button
                  type="button"
                  onClick={() => setShowStaticPreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-zinc-300 hover:border-gold/40 hover:text-gold"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>
                    {showStaticPreview
                      ? "Ocultar Imagem Atual"
                      : "Visualizar Imagem Guardada"}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          /* TAB 2: PESQUISAR NA WEB (/api/search-images + Anti-Hotlink Blob Ingestion) */
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={webImageQuery}
                  onChange={(e) => setWebImageQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void executeWebImageSearch(webImageQuery);
                    }
                  }}
                  placeholder="Pesquisar imagem biomecânica ou execução na web..."
                  aria-label="Pesquisar imagem na web"
                  className="h-9 w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-gold focus:outline-none"
                />
              </div>

              <GoldButton
                type="button"
                variant="secondary"
                isLoading={isSearchingWebImages}
                loadingLabel="A pesquisar"
                icon={<Globe className="h-3.5 w-3.5" />}
                onClick={() => void executeWebImageSearch(webImageQuery)}
                className="h-9 shrink-0 px-3.5 text-xs"
              >
                Pesquisar Imagens
              </GoldButton>
            </div>

            {isSearchingWebImages ? (
              <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
                <LpsPulse
                  size="sm"
                  label="A pesquisar imagens de execução na Web"
                />
              </div>
            ) : webImageResults.length > 0 ? (
              <div className="max-h-[340px] overflow-y-auto rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 pr-1.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {webImageResults.map((imgItem) => (
                    <div
                      key={imgItem.id}
                      className="group flex flex-col justify-between overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/85 transition-all hover:border-gold/50"
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                        <img
                          src={imgItem.thumbnailUrl}
                          alt={imgItem.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <span className="absolute left-2 top-2 rounded bg-zinc-950/85 px-1.5 py-0.5 text-[9px] font-bold uppercase text-gold">
                          {imgItem.sourceLabel}
                        </span>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-2.5 space-y-2">
                        <p
                          title={imgItem.title}
                          className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-100"
                        >
                          {imgItem.title}
                        </p>

                        <button
                          type="button"
                          disabled={isProcessingBlob}
                          onClick={() =>
                            void handleIngestImageSource(
                              imgItem.imageUrl,
                              "Web Anti-Hotlink"
                            )
                          }
                          className="flex h-7 w-full items-center justify-center gap-1 rounded-lg border border-gold/40 bg-gold/15 px-2 text-[11px] font-bold text-gold transition-all hover:bg-gold hover:text-zinc-950 active:scale-95 disabled:opacity-50"
                        >
                          <CloudUpload className="h-3 w-3" />
                          <span>Clonar Blob & Guardar</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Required Subtle Microcopy */}
        <p className="text-[11px] leading-relaxed text-zinc-400/75">
          Recomendado: Adicione uma imagem estática como plano B para garantir a
          visualização em ginásios sem rede.
        </p>

        {/* Static Image Preview */}
        <AnimatePresence>
          {showStaticPreview && effectiveStaticPreviewSrc ? (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden rounded-xl border border-gold/30 bg-zinc-950 p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-gold">
                <span>
                  Imagem Offline-First Guardada (Supabase Storage + Dexie.js)
                </span>
                <button
                  type="button"
                  onClick={() => setShowStaticPreview(false)}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  Fechar
                </button>
              </div>
              <img
                src={effectiveStaticPreviewSrc}
                alt={`Plano B Offline — ${exercise.name}`}
                className="max-h-52 w-full rounded-lg object-contain"
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
