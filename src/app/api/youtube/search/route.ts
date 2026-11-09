import { NextResponse, type NextRequest } from "next/server";
import { extractYouTubeVideoId } from "@/lib/media-catalog";
import type { YouTubeSearchVideoItem } from "@/types/lps";

export const dynamic = "force-dynamic";

const MAX_RESULTS = 15;

interface YouTubeApiSearchItem {
  id?: {
    videoId?: string;
  };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface InnerTubeTextRun {
  text?: string;
}

interface InnerTubeTextObject {
  simpleText?: string;
  runs?: InnerTubeTextRun[];
}

interface InnerTubeVideoRenderer {
  videoId?: string;
  title?: InnerTubeTextObject;
  headline?: InnerTubeTextObject;
  ownerText?: InnerTubeTextObject;
  longBylineText?: InnerTubeTextObject;
  shortBylineText?: InnerTubeTextObject;
  lengthText?: InnerTubeTextObject;
  thumbnail?: {
    thumbnails?: Array<{ url?: string }>;
  };
}

function readInnerTubeText(obj?: InnerTubeTextObject): string {
  if (!obj) return "";
  if (typeof obj.simpleText === "string" && obj.simpleText.trim().length > 0) {
    return obj.simpleText.trim();
  }
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => r.text ?? "")
      .join("")
      .trim();
  }
  return "";
}

function collectInnerTubeRenderers(
  node: unknown,
  collected: YouTubeSearchVideoItem[],
  seenIds: Set<string>
): void {
  if (!node || typeof node !== "object" || collected.length >= MAX_RESULTS) {
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      if (collected.length >= MAX_RESULTS) break;
      collectInnerTubeRenderers(item, collected, seenIds);
    }
    return;
  }

  const record = node as Record<string, unknown>;

  const rendererCandidate = (record.videoRenderer ??
    record.reelItemRenderer ??
    record.compactVideoRenderer) as InnerTubeVideoRenderer | undefined;

  if (rendererCandidate && typeof rendererCandidate.videoId === "string") {
    const videoId = rendererCandidate.videoId.trim();
    if (videoId.length === 11 && !seenIds.has(videoId)) {
      const title =
        readInnerTubeText(rendererCandidate.title) ||
        readInnerTubeText(rendererCandidate.headline);
      const channelTitle =
        readInnerTubeText(rendererCandidate.ownerText) ||
        readInnerTubeText(rendererCandidate.longBylineText) ||
        readInnerTubeText(rendererCandidate.shortBylineText) ||
        "YouTube Brasil";
      const durationText = readInnerTubeText(rendererCandidate.lengthText);

      if (title.length > 0) {
        seenIds.add(videoId);
        collected.push({
          videoId,
          title,
          channelTitle,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          durationHint: durationText ? durationText : "YouTube PT-BR",
        });
      }
    }
  }

  // Also support YouTube's newer shortsLockupViewModel structure
  const shortsLockup = record.shortsLockupViewModel as
    | Record<string, unknown>
    | undefined;
  if (shortsLockup && collected.length < MAX_RESULTS) {
    const onTap = shortsLockup.onTap as Record<string, unknown> | undefined;
    const innertubeCommand = onTap?.innertubeCommand as
      | Record<string, unknown>
      | undefined;
    const reelWatchEndpoint = innertubeCommand?.reelWatchEndpoint as
      | Record<string, unknown>
      | undefined;
    const videoId =
      typeof reelWatchEndpoint?.videoId === "string"
        ? reelWatchEndpoint.videoId.trim()
        : "";
    const overlayMetadata = shortsLockup.overlayMetadata as
      | Record<string, unknown>
      | undefined;
    const primaryText = overlayMetadata?.primaryText as
      | Record<string, unknown>
      | undefined;
    const title =
      typeof primaryText?.content === "string"
        ? primaryText.content.trim()
        : "";

    if (videoId.length === 11 && title.length > 0 && !seenIds.has(videoId)) {
      seenIds.add(videoId);
      collected.push({
        videoId,
        title,
        channelTitle: "YouTube Shorts PT-BR",
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        durationHint: "Shorts PT-BR",
      });
    }
  }

  for (const value of Object.values(record)) {
    if (collected.length >= MAX_RESULTS) break;
    collectInnerTubeRenderers(value, collected, seenIds);
  }
}

async function searchYouTubeLiveInnerTube(
  finalQuery: string
): Promise<YouTubeSearchVideoItem[]> {
  const response = await fetch(
    "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB",
            clientVersion: "2.20241101.00.00",
            hl: "pt",
            gl: "BR",
          },
        },
        query: finalQuery,
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`YouTube InnerTube search HTTP ${response.status}`);
  }

  const payload = (await response.json()) as unknown;
  const collected: YouTubeSearchVideoItem[] = [];
  const seenIds = new Set<string>();
  collectInnerTubeRenderers(payload, collected, seenIds);
  return collected.slice(0, MAX_RESULTS);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();

  if (!q) {
    return NextResponse.json({
      source: "empty_query",
      items: [],
    });
  }

  const directVideoId = extractYouTubeVideoId(q);
  const finalQuery = directVideoId
    ? directVideoId
    : q + " execução exercício português";

  const apiKey = (
    process.env.YOUTUBE_API_KEY ??
    process.env.NEXT_PUBLIC_YOUTUBE_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    ""
  ).trim();

  // 1. Primary path: Official YouTube Data API v3 when key is configured in .env.local
  if (apiKey.length > 0) {
    try {
      const searchUrl = new URL(
        "https://www.googleapis.com/youtube/v3/search"
      );
      searchUrl.searchParams.set("part", "snippet");
      searchUrl.searchParams.set("type", "video");
      searchUrl.searchParams.set("videoEmbeddable", "true");
      searchUrl.searchParams.set("maxResults", String(MAX_RESULTS));
      searchUrl.searchParams.set("q", finalQuery);
      searchUrl.searchParams.set("key", apiKey);

      const response = await fetch(searchUrl.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          items?: YouTubeApiSearchItem[];
        };

        const mapped: YouTubeSearchVideoItem[] = (payload.items ?? [])
          .map((item): YouTubeSearchVideoItem | null => {
            const videoId = item.id?.videoId;
            if (!videoId) return null;

            const thumb =
              item.snippet?.thumbnails?.high?.url ??
              item.snippet?.thumbnails?.medium?.url ??
              item.snippet?.thumbnails?.default?.url ??
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

            return {
              videoId,
              title: item.snippet?.title ?? `Execução (${videoId})`,
              channelTitle: item.snippet?.channelTitle ?? "YouTube Brasil",
              thumbnailUrl: thumb,
              durationHint: "Execução PT-BR",
            };
          })
          .filter((v): v is YouTubeSearchVideoItem => v !== null)
          .slice(0, MAX_RESULTS);

        if (mapped.length > 0) {
          return NextResponse.json({
            source: "youtube_api_v3",
            query: finalQuery,
            items: mapped,
          });
        }
      } else {
        const errBody = await response.text().catch(() => "");
        console.error(
          "[LPS YouTube API v3] Resposta não-OK da API v3, acionando busca direta YouTube:",
          response.status,
          errBody
        );
      }
    } catch (err) {
      console.error(
        "[LPS YouTube API v3] Exceção ao consultar YouTube Data API v3:",
        err
      );
    }
  }

  // 2. Live YouTube Search (InnerTube) — 100% real dynamic YouTube results matching finalQuery (zero mock data)
  try {
    const liveItems = await searchYouTubeLiveInnerTube(finalQuery);
    return NextResponse.json({
      source: "youtube_live_ptbr",
      query: finalQuery,
      items: liveItems,
    });
  } catch (err) {
    console.error(
      "[LPS YouTube Search] Falha ao realizar busca ao vivo no YouTube:",
      err
    );
    return NextResponse.json(
      {
        source: "error",
        query: finalQuery,
        items: [],
      },
      { status: 502 }
    );
  }
}
