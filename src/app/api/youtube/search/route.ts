import { NextResponse, type NextRequest } from "next/server";
import type { YouTubeSearchVideoItem } from "@/types/lps";

export const dynamic = "force-dynamic";

const MAX_VIDEOS_RESULTS = 10;
const MAX_SHORTS_RESULTS = 8;

interface YouTubeApiSearchItem {
  id?: {
    videoId?: string;
  };
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface YouTubeSearchResponsePayload {
  nextPageToken?: string;
  items?: YouTubeApiSearchItem[];
}

function parseIso8601Duration(duration: string): number {
  if (!duration) return 0;
  const match = duration.match(
    /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/
  );
  if (!match) return 0;
  const days = parseInt(match[1] || "0", 10);
  const hours = parseInt(match[2] || "0", 10);
  const minutes = parseInt(match[3] || "0", 10);
  const seconds = parseInt(match[4] || "0", 10);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

function formatDurationSecondsToHint(
  seconds: number,
  fallback: string
): string {
  if (!seconds || seconds <= 0) return fallback;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

async function fetchYouTubeVideoDetails(params: {
  apiKey: string;
  videoIds: string[];
}): Promise<Map<string, { durationSeconds: number; durationIso: string }>> {
  const result = new Map<
    string,
    { durationSeconds: number; durationIso: string }
  >();
  if (params.videoIds.length === 0) return result;

  try {
    const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    videosUrl.searchParams.set("part", "contentDetails");
    videosUrl.searchParams.set("id", params.videoIds.slice(0, 50).join(","));
    videosUrl.searchParams.set("key", params.apiKey);

    const res = await fetch(videosUrl.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });

    if (res.ok) {
      const data = (await res.json()) as {
        items?: Array<{
          id?: string;
          contentDetails?: { duration?: string };
        }>;
      };

      for (const item of data.items ?? []) {
        if (item.id && item.contentDetails?.duration) {
          const durationSeconds = parseIso8601Duration(
            item.contentDetails.duration
          );
          result.set(item.id, {
            durationSeconds,
            durationIso: item.contentDetails.duration,
          });
        }
      }
    }
  } catch (err) {
    console.error("[LPS YouTube API] Erro ao buscar contentDetails:", err);
  }

  return result;
}

function mapYouTubeSearchItem(
  item: YouTubeApiSearchItem,
  forceShort: boolean,
  detailsMap: Map<string, { durationSeconds: number; durationIso: string }>
): YouTubeSearchVideoItem | null {
  const videoId = item.id?.videoId;
  if (!videoId) return null;

  const detail = detailsMap.get(videoId);
  const durationSeconds = detail?.durationSeconds;

  const title = item.snippet?.title ?? `Vídeo (${videoId})`;
  const description = item.snippet?.description ?? "";
  const combinedText = `${title} ${description}`.toLowerCase();

  const isUnder60Seconds =
    typeof durationSeconds === "number" &&
    durationSeconds > 0 &&
    durationSeconds < 60;
  const hasShortText =
    combinedText.includes("#shorts") ||
    combinedText.includes("#short") ||
    /\bshorts\b/i.test(title);

  const isShort = forceShort || isUnder60Seconds || hasShortText;

  const thumb =
    item.snippet?.thumbnails?.high?.url ??
    item.snippet?.thumbnails?.medium?.url ??
    item.snippet?.thumbnails?.default?.url ??
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const videoUrl = isShort
    ? `https://www.youtube.com/shorts/${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;

  return {
    videoId,
    title,
    channelTitle: item.snippet?.channelTitle ?? "YouTube",
    thumbnailUrl: thumb,
    durationSeconds,
    durationHint: durationSeconds
      ? formatDurationSecondsToHint(
          durationSeconds,
          isShort ? "Shorts" : "Vídeo"
        )
      : isShort
        ? "Shorts"
        : "Vídeo",
    videoUrl,
    isShort,
  };
}

async function fetchYouTubeSearchPage(params: {
  apiKey: string;
  query: string;
  maxResults: number;
  pageToken?: string;
  videoDuration?: "short" | "medium" | "long" | "any";
}): Promise<{
  ok: boolean;
  status: number;
  nextPageToken: string | null;
  items: YouTubeApiSearchItem[];
  errorBody?: string;
}> {
  const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  searchUrl.searchParams.set("part", "snippet");
  searchUrl.searchParams.set("type", "video");
  searchUrl.searchParams.set("videoEmbeddable", "true");
  searchUrl.searchParams.set("maxResults", String(params.maxResults));
  searchUrl.searchParams.set("q", params.query);
  searchUrl.searchParams.set("key", params.apiKey);

  if (params.videoDuration && params.videoDuration !== "any") {
    searchUrl.searchParams.set("videoDuration", params.videoDuration);
  }

  if (params.pageToken && params.pageToken.length > 0) {
    searchUrl.searchParams.set("pageToken", params.pageToken);
  }

  const response = await fetch(searchUrl.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    return {
      ok: false,
      status: response.status,
      nextPageToken: null,
      items: [],
      errorBody: errBody,
    };
  }

  const payload = (await response.json()) as YouTubeSearchResponsePayload;
  return {
    ok: true,
    status: 200,
    nextPageToken: payload.nextPageToken ?? null,
    items: payload.items ?? [],
  };
}

export async function GET(request: NextRequest) {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        error: "A variável de ambiente YOUTUBE_API_KEY não está configurada.",
        videos: [],
        shorts: [],
        items: [],
        nextPageToken: null,
        nextShortsPageToken: null,
      },
      { status: 500 }
    );
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const pageToken = (searchParams.get("pageToken") ?? "").trim();
  const shortsPageToken = (searchParams.get("shortsPageToken") ?? "").trim();

  if (!q) {
    return NextResponse.json({
      source: "empty_query",
      videos: [],
      shorts: [],
      items: [],
      nextPageToken: null,
      nextShortsPageToken: null,
    });
  }

  const isLoadMoreCall = pageToken.length > 0 || shortsPageToken.length > 0;
  const shouldFetchVideos = !isLoadMoreCall || pageToken.length > 0;
  const shouldFetchShorts = !isLoadMoreCall || shortsPageToken.length > 0;

  try {
    const [videosResult, shortsResult] = await Promise.all([
      shouldFetchVideos
        ? fetchYouTubeSearchPage({
            apiKey,
            query: q,
            maxResults: MAX_VIDEOS_RESULTS,
            pageToken: pageToken || undefined,
          })
        : Promise.resolve({
            ok: true,
            status: 200,
            nextPageToken: null,
            items: [] as YouTubeApiSearchItem[],
            errorBody: undefined as string | undefined,
          }),
      shouldFetchShorts
        ? fetchYouTubeSearchPage({
            apiKey,
            query: `${q} shorts`,
            maxResults: MAX_SHORTS_RESULTS,
            pageToken: shortsPageToken || undefined,
            videoDuration: "short",
          })
        : Promise.resolve({
            ok: true,
            status: 200,
            nextPageToken: null,
            items: [] as YouTubeApiSearchItem[],
            errorBody: undefined as string | undefined,
          }),
    ]);

    if (!videosResult.ok && !shortsResult.ok) {
      console.error(
        "[LPS YouTube API v3] Erro retornado pela API oficial do Google:",
        videosResult.status,
        videosResult.errorBody
      );
      return NextResponse.json(
        {
          error: `Falha na YouTube Data API v3 (HTTP ${videosResult.status}).`,
          videos: [],
          shorts: [],
          items: [],
          nextPageToken: null,
          nextShortsPageToken: null,
        },
        { status: videosResult.status }
      );
    }

    const allCandidateIds = Array.from(
      new Set(
        [
          ...shortsResult.items.map((i) => i.id?.videoId),
          ...videosResult.items.map((i) => i.id?.videoId),
        ].filter(Boolean) as string[]
      )
    );

    const detailsMap = await fetchYouTubeVideoDetails({
      apiKey,
      videoIds: allCandidateIds,
    });

    const shortsList: YouTubeSearchVideoItem[] = [];
    const videosList: YouTubeSearchVideoItem[] = [];
    const seenShortsIds = new Set<string>();
    const seenVideoIds = new Set<string>();

    // 1. Populate Shorts from the dedicated videoDuration="short" query
    for (const rawItem of shortsResult.items) {
      const mapped = mapYouTubeSearchItem(rawItem, true, detailsMap);
      if (mapped && !seenShortsIds.has(mapped.videoId)) {
        seenShortsIds.add(mapped.videoId);
        shortsList.push(mapped);
      }
    }

    // 2. Populate Videos (and move any items meeting short conditions into Shorts)
    for (const rawItem of videosResult.items) {
      const mapped = mapYouTubeSearchItem(rawItem, false, detailsMap);
      if (!mapped) continue;

      if (mapped.isShort) {
        if (!seenShortsIds.has(mapped.videoId)) {
          seenShortsIds.add(mapped.videoId);
          shortsList.push({
            ...mapped,
            videoUrl: `https://www.youtube.com/shorts/${mapped.videoId}`,
            durationHint: mapped.durationHint ?? "Shorts",
            isShort: true,
          });
        }
      } else if (
        !seenVideoIds.has(mapped.videoId) &&
        !seenShortsIds.has(mapped.videoId)
      ) {
        seenVideoIds.add(mapped.videoId);
        videosList.push({
          ...mapped,
          videoUrl: `https://www.youtube.com/watch?v=${mapped.videoId}`,
          durationHint: mapped.durationHint ?? "Vídeo",
          isShort: false,
        });
      }
    }

    return NextResponse.json({
      source: "youtube_api_v3",
      query: q,
      videos: videosList.slice(0, MAX_VIDEOS_RESULTS),
      shorts: shortsList.slice(0, MAX_SHORTS_RESULTS),
      items: [...videosList, ...shortsList],
      nextPageToken: videosResult.nextPageToken,
      nextShortsPageToken: shortsResult.nextPageToken,
    });
  } catch (err) {
    console.error(
      "[LPS YouTube API v3] Exceção ao consultar a YouTube Data API v3:",
      err
    );
    return NextResponse.json(
      {
        error: "Erro interno ao consultar a YouTube Data API v3.",
        videos: [],
        shorts: [],
        items: [],
        nextPageToken: null,
        nextShortsPageToken: null,
      },
      { status: 500 }
    );
  }
}
