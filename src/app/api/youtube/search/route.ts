import { NextResponse, type NextRequest } from "next/server";
import type { YouTubeSearchVideoItem } from "@/types/lps";

export const dynamic = "force-dynamic";

const MAX_RESULTS = 10;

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

export async function GET(request: NextRequest) {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        error: "A variável de ambiente YOUTUBE_API_KEY não está configurada.",
        items: [],
        nextPageToken: null,
      },
      { status: 500 }
    );
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const pageToken = (searchParams.get("pageToken") ?? "").trim();

  if (!q) {
    return NextResponse.json({
      source: "empty_query",
      items: [],
      nextPageToken: null,
    });
  }

  try {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("videoEmbeddable", "true");
    searchUrl.searchParams.set("maxResults", String(MAX_RESULTS));
    searchUrl.searchParams.set("q", q);
    searchUrl.searchParams.set("key", apiKey);

    if (pageToken.length > 0) {
      searchUrl.searchParams.set("pageToken", pageToken);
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
      console.error(
        "[LPS YouTube API v3] Erro retornado pela API oficial do Google:",
        response.status,
        errBody
      );
      return NextResponse.json(
        {
          error: `Falha na YouTube Data API v3 (HTTP ${response.status}).`,
          items: [],
          nextPageToken: null,
        },
        { status: response.status }
      );
    }

    const payload = (await response.json()) as {
      nextPageToken?: string;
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
          title: item.snippet?.title ?? `Vídeo (${videoId})`,
          channelTitle: item.snippet?.channelTitle ?? "YouTube",
          thumbnailUrl: thumb,
          durationHint: "YouTube",
        };
      })
      .filter((v): v is YouTubeSearchVideoItem => v !== null)
      .slice(0, MAX_RESULTS);

    return NextResponse.json({
      source: "youtube_api_v3",
      query: q,
      items: mapped,
      nextPageToken: payload.nextPageToken ?? null,
    });
  } catch (err) {
    console.error(
      "[LPS YouTube API v3] Exceção ao consultar a YouTube Data API v3:",
      err
    );
    return NextResponse.json(
      {
        error: "Erro interno ao consultar a YouTube Data API v3.",
        items: [],
        nextPageToken: null,
      },
      { status: 500 }
    );
  }
}
