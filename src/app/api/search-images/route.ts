import { NextResponse, type NextRequest } from "next/server";
import { getCuratedWebExerciseImages } from "@/lib/media-catalog";
import type { WebImageSearchResultItem } from "@/types/lps";

interface PexelsPhotoItem {
  id: number;
  alt?: string;
  photographer?: string;
  src?: {
    medium?: string;
    large?: string;
    original?: string;
  };
}

interface WikimediaPageItem {
  pageid?: number;
  title?: string;
  imageinfo?: {
    url?: string;
    thumburl?: string;
  }[];
}

async function searchDuckDuckGoImages(
  query: string
): Promise<WebImageSearchResultItem[]> {
  try {
    const tokenPageRes = await fetch(
      `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        cache: "no-store",
      }
    );

    if (!tokenPageRes.ok) return [];
    const html = await tokenPageRes.text();
    const vqdMatch =
      html.match(/vqd=['"]([^'"]+)['"]/) ??
      html.match(/vqd=([0-9-]+)&/);
    const vqd = vqdMatch?.[1];
    if (!vqd) return [];

    const ddgJsonUrl = `https://duckduckgo.com/i.js?l=br-pt&o=json&q=${encodeURIComponent(
      query
    )}&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`;

    const ddgRes = await fetch(ddgJsonUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Referer: "https://duckduckgo.com/",
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!ddgRes.ok) return [];
    const ddgData = (await ddgRes.json()) as {
      results?: {
        title?: string;
        image?: string;
        thumbnail?: string;
        source?: string;
      }[];
    };

    return (ddgData.results ?? [])
      .slice(0, 12)
      .map((item, idx): WebImageSearchResultItem | null => {
        if (!item.image || !item.thumbnail) return null;
        return {
          id: `ddg-${idx}-${Date.now()}`,
          title: item.title ?? query,
          sourceLabel: "DuckDuckGo Images",
          thumbnailUrl: item.thumbnail,
          imageUrl: item.image,
        };
      })
      .filter((x): x is WebImageSearchResultItem => x !== null);
  } catch {
    return [];
  }
}

async function searchWikimediaExerciseImages(
  query: string
): Promise<WebImageSearchResultItem[]> {
  try {
    const wikiUrl = new URL("https://commons.wikimedia.org/w/api.php");
    wikiUrl.searchParams.set("action", "query");
    wikiUrl.searchParams.set("generator", "search");
    wikiUrl.searchParams.set(
      "gsrsearch",
      `filetype:bitmap|drawing ${query} exercise gym`
    );
    wikiUrl.searchParams.set("gsrnamespace", "6");
    wikiUrl.searchParams.set("gsrlimit", "10");
    wikiUrl.searchParams.set("prop", "imageinfo");
    wikiUrl.searchParams.set("iiprop", "url");
    wikiUrl.searchParams.set("iiurlwidth", "640");
    wikiUrl.searchParams.set("format", "json");
    wikiUrl.searchParams.set("origin", "*");

    const res = await fetch(wikiUrl.toString(), { cache: "no-store" });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: { pages?: Record<string, WikimediaPageItem> };
    };
    const pages = Object.values(data.query?.pages ?? {});

    return pages
      .map((page): WebImageSearchResultItem | null => {
        const info = page.imageinfo?.[0];
        const imgUrl = info?.thumburl ?? info?.url;
        if (!imgUrl) return null;

        const cleanTitle = (page.title ?? query)
          .replace(/^File:/i, "")
          .replace(/\.[a-z0-9]+$/i, "")
          .replace(/[_-]+/g, " ");

        return {
          id: `wiki-${page.pageid ?? Math.random()}`,
          title: cleanTitle,
          sourceLabel: "Web Commons",
          thumbnailUrl: imgUrl,
          imageUrl: imgUrl,
        };
      })
      .filter((x): x is WebImageSearchResultItem => x !== null);
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get("q") ?? "").trim() || "musculação execução";

  const pexelsKey = (process.env.PEXELS_API_KEY ?? "").trim();
  const collected: WebImageSearchResultItem[] = [];

  // 1. Optional Pexels API if configured
  if (pexelsKey) {
    try {
      const pexelsRes = await fetch(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(
          `${rawQuery} gym exercise`
        )}&per_page=12&locale=pt-BR`,
        {
          headers: {
            Authorization: pexelsKey,
          },
          cache: "no-store",
        }
      );

      if (pexelsRes.ok) {
        const pexelsData = (await pexelsRes.json()) as {
          photos?: PexelsPhotoItem[];
        };
        for (const photo of pexelsData.photos ?? []) {
          const img = photo.src?.large ?? photo.src?.medium;
          if (img) {
            collected.push({
              id: `pexels-${photo.id}`,
              title: photo.alt || `${rawQuery} — Execução`,
              sourceLabel: "Pexels Fitness",
              thumbnailUrl: photo.src?.medium ?? img,
              imageUrl: img,
            });
          }
        }
      }
    } catch (err) {
      console.error("[LPS Image Search] Aviso Pexels API:", err);
    }
  }

  // 2. Try DuckDuckGo Images
  if (collected.length < 6) {
    const ddgItems = await searchDuckDuckGoImages(
      `${rawQuery} execução musculação`
    );
    collected.push(...ddgItems);
  }

  // 3. Try Wikimedia Commons Exercise Images
  if (collected.length < 8) {
    const wikiItems = await searchWikimediaExerciseImages(rawQuery);
    collected.push(...wikiItems);
  }

  // 4. Always append Curated Biomechanical Diagrams & HD Frames
  const curated = getCuratedWebExerciseImages(rawQuery);
  const combined = [...collected, ...curated].slice(0, 16);

  return NextResponse.json({
    items: combined,
  });
}

/**
 * Anti-Hotlink Server Proxy:
 * Downloads an external web image on the server (bypassing CORS & hotlink blocks)
 * and returns a clean Base64 Data URI so the client can convert it to a `Blob`,
 * upload it to Supabase Storage (`exercise-media`), and cache it in `Dexie.js`.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { imageUrl?: string };
    const targetUrl = (body.imageUrl ?? "").trim();

    if (!targetUrl) {
      return NextResponse.json(
        { error: "URL da imagem não informada." },
        { status: 400 }
      );
    }

    if (targetUrl.startsWith("data:image/")) {
      return NextResponse.json({
        dataUrl: targetUrl,
        contentType: "image/svg+xml",
      });
    }

    const response = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          error: `Falha ao descarregar imagem remota (HTTP ${response.status}).`,
        },
        { status: 502 }
      );
    }

    const contentType =
      response.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    const arrayBuffer = await response.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const dataUrl = `data:${contentType};base64,${base64}`;

    return NextResponse.json({
      dataUrl,
      contentType,
    });
  } catch (err) {
    console.error("[LPS Anti-Hotlink Proxy] Erro ao processar imagem:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao processar o Blob da imagem.",
      },
      { status: 500 }
    );
  }
}
