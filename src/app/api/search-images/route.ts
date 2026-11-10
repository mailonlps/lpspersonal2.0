import { NextResponse, type NextRequest } from "next/server";
import type { WebImageSearchResultItem } from "@/types/lps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface GoogleCustomSearchImageItem {
  title?: string;
  link?: string;
  displayLink?: string;
  image?: {
    thumbnailLink?: string;
    contextLink?: string;
  };
}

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

interface UnsplashPhotoItem {
  id: string;
  alt_description?: string | null;
  description?: string | null;
  urls?: {
    small?: string;
    regular?: string;
  };
}

function buildProxiedThumbnailUrl(rawUrl: string): string {
  return `/api/search-images?proxyUrl=${encodeURIComponent(rawUrl)}`;
}

async function fetchRemoteImageAsBinary(targetUrl: string): Promise<{
  bytes: Uint8Array;
  contentType: string;
}> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    throw new Error("URL de imagem inválida.");
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("Protocolo de imagem não suportado.");
  }

  const response = await fetch(parsedUrl.toString(), {
    method: "GET",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "image/jpeg,image/png,image/webp,image/gif,image/*;q=0.8",
      Referer: `${parsedUrl.protocol}//${parsedUrl.host}/`,
    },
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(
      `Servidor remoto recusou o download da imagem (HTTP ${response.status}).`
    );
  }

  const rawContentType = (
    response.headers.get("content-type")?.split(";")[0] ?? ""
  )
    .trim()
    .toLowerCase();

  const contentType = rawContentType.startsWith("image/")
    ? rawContentType
    : "image/jpeg";

  if (
    rawContentType &&
    !rawContentType.startsWith("image/") &&
    rawContentType !== "application/octet-stream" &&
    rawContentType !== "binary/octet-stream"
  ) {
    throw new Error(
      `O recurso remoto não retornou uma imagem válida (Content-Type: ${rawContentType}).`
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  if (bytes.byteLength < 64) {
    throw new Error("O buffer da imagem remota está vazio ou corrompido.");
  }

  return {
    bytes,
    contentType,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  // 1. Same-Origin Binary Image Proxy for <img> tags (prevents third-party hotlink 403s in Vercel)
  const proxyUrl = searchParams.get("proxyUrl")?.trim();
  if (proxyUrl) {
    try {
      const { bytes, contentType } = await fetchRemoteImageAsBinary(proxyUrl);
      const bodyBuffer = Buffer.from(bytes);

      return new NextResponse(bodyBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(bodyBuffer.byteLength),
          "Cache-Control": "public, max-age=3600, s-maxage=3600",
        },
      });
    } catch (err) {
      console.error("[LPS Image Proxy GET] Falha ao carregar miniatura:", err);
      return NextResponse.json(
        { error: "Falha ao carregar imagem via proxy." },
        { status: 502 }
      );
    }
  }

  // 2. Official Web Image Search API
  const rawQuery = (searchParams.get("q") ?? "").trim();
  if (!rawQuery) {
    return NextResponse.json({ items: [] });
  }

  // Strictly use GOOGLE_SEARCH_API_KEY (never fallback to YOUTUBE_API_KEY)
  const googleApiKey = (process.env.GOOGLE_SEARCH_API_KEY ?? "").trim();
  const googleCx = (process.env.GOOGLE_SEARCH_CX ?? "").trim();
  const pexelsKey = (process.env.PEXELS_API_KEY ?? "").trim();
  const unsplashKey = (process.env.UNSPLASH_ACCESS_KEY ?? "").trim();

  const hasGoogleSearch = googleApiKey.length > 0 && googleCx.length > 0;
  const hasPexels = pexelsKey.length > 0;
  const hasUnsplash = unsplashKey.length > 0;

  if (!hasGoogleSearch && !hasPexels && !hasUnsplash) {
    return NextResponse.json(
      {
        error:
          "Variáveis de ambiente de busca de imagens ausentes. Configure GOOGLE_SEARCH_API_KEY e GOOGLE_SEARCH_CX.",
        items: [],
      },
      { status: 500 }
    );
  }

  const collected: WebImageSearchResultItem[] = [];
  let upstreamErrorDetail: string | null = null;

  // Provider A: Official Google Custom Search JSON API (searchType=image)
  if (hasGoogleSearch) {
    try {
      const googleUrl = new URL("https://www.googleapis.com/customsearch/v1");
      googleUrl.searchParams.set("key", googleApiKey);
      googleUrl.searchParams.set("cx", googleCx);
      googleUrl.searchParams.set("searchType", "image");
      googleUrl.searchParams.set("num", "10");
      googleUrl.searchParams.set(
        "q",
        `${rawQuery} execução exercício musculação`
      );

      console.log(
        `[LPS Image Search] Google Custom Search -> endpoint: https://www.googleapis.com/customsearch/v1 | GOOGLE_SEARCH_API_KEY: ${googleApiKey.slice(
          0,
          4
        )}... | GOOGLE_SEARCH_CX: ${googleCx.slice(0, 4)}...`
      );

      const googleRes = await fetch(googleUrl.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });

      if (googleRes.ok) {
        const googleData = (await googleRes.json()) as {
          items?: GoogleCustomSearchImageItem[];
        };

        const items = googleData.items ?? [];
        for (let idx = 0; idx < items.length; idx += 1) {
          const item = items[idx];
          const fullUrl = item.link?.trim();
          const thumbUrl = item.image?.thumbnailLink?.trim() || fullUrl;
          if (fullUrl && thumbUrl) {
            collected.push({
              id: `google-img-${idx}-${Date.now()}`,
              title: item.title ?? `${rawQuery} — Execução`,
              sourceLabel: item.displayLink ?? "Google Images",
              thumbnailUrl: buildProxiedThumbnailUrl(thumbUrl),
              imageUrl: fullUrl,
            });
          }
        }
      } else {
        const errBody = await googleRes.text().catch(() => "");
        console.error(
          "[LPS Image Search] Erro na Google Custom Search API:",
          googleRes.status,
          errBody
        );
        upstreamErrorDetail = `Google Custom Search API retornou HTTP ${googleRes.status}.`;
      }
    } catch (err) {
      console.error(
        "[LPS Image Search] Exceção na Google Custom Search API:",
        err
      );
      upstreamErrorDetail =
        err instanceof Error
          ? err.message
          : "Exceção ao consultar Google Custom Search API.";
    }
  }

  // Provider B: Official Pexels API
  if (hasPexels && collected.length < 12) {
    try {
      const pexelsUrl = new URL("https://api.pexels.com/v1/search");
      pexelsUrl.searchParams.set("query", `${rawQuery} gym exercise`);
      pexelsUrl.searchParams.set("per_page", "12");
      pexelsUrl.searchParams.set("locale", "pt-BR");

      const pexelsRes = await fetch(pexelsUrl.toString(), {
        headers: {
          Authorization: pexelsKey,
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (pexelsRes.ok) {
        const pexelsData = (await pexelsRes.json()) as {
          photos?: PexelsPhotoItem[];
        };
        for (const photo of pexelsData.photos ?? []) {
          const fullImg = photo.src?.large ?? photo.src?.medium;
          const thumbImg = photo.src?.medium ?? fullImg;
          if (fullImg && thumbImg) {
            collected.push({
              id: `pexels-${photo.id}`,
              title: photo.alt || `${rawQuery} — Execução`,
              sourceLabel: "Pexels API",
              thumbnailUrl: buildProxiedThumbnailUrl(thumbImg),
              imageUrl: fullImg,
            });
          }
        }
      } else {
        const errBody = await pexelsRes.text().catch(() => "");
        console.error(
          "[LPS Image Search] Erro na Pexels API:",
          pexelsRes.status,
          errBody
        );
      }
    } catch (err) {
      console.error("[LPS Image Search] Exceção na Pexels API:", err);
    }
  }

  // Provider C: Official Unsplash API
  if (hasUnsplash && collected.length < 12) {
    try {
      const unsplashUrl = new URL("https://api.unsplash.com/search/photos");
      unsplashUrl.searchParams.set("query", `${rawQuery} gym workout`);
      unsplashUrl.searchParams.set("per_page", "12");
      unsplashUrl.searchParams.set("lang", "pt");

      const unsplashRes = await fetch(unsplashUrl.toString(), {
        headers: {
          Authorization: `Client-ID ${unsplashKey}`,
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (unsplashRes.ok) {
        const unsplashData = (await unsplashRes.json()) as {
          results?: UnsplashPhotoItem[];
        };
        for (const photo of unsplashData.results ?? []) {
          const fullImg = photo.urls?.regular ?? photo.urls?.small;
          const thumbImg = photo.urls?.small ?? fullImg;
          if (fullImg && thumbImg) {
            collected.push({
              id: `unsplash-${photo.id}`,
              title:
                photo.alt_description ||
                photo.description ||
                `${rawQuery} — Execução`,
              sourceLabel: "Unsplash API",
              thumbnailUrl: buildProxiedThumbnailUrl(thumbImg),
              imageUrl: fullImg,
            });
          }
        }
      } else {
        const errBody = await unsplashRes.text().catch(() => "");
        console.error(
          "[LPS Image Search] Erro na Unsplash API:",
          unsplashRes.status,
          errBody
        );
      }
    } catch (err) {
      console.error("[LPS Image Search] Exceção na Unsplash API:", err);
    }
  }

  if (collected.length === 0 && upstreamErrorDetail) {
    return NextResponse.json(
      {
        error: upstreamErrorDetail,
        items: [],
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    items: collected.slice(0, 15),
  });
}

/**
 * Anti-Hotlink Serverless Proxy (Vercel Node.js Runtime):
 * Downloads an external web image into a clean binary Buffer, validates its MIME header,
 * and returns either a binary image stream or a validated Base64 Data URI for Blob ingestion.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      imageUrl?: string;
      responseType?: "binary" | "json";
    };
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

    // Unwrap if the client passed an already-proxied relative URL
    let resolvedUrl = targetUrl;
    if (targetUrl.startsWith("/api/search-images")) {
      const internalParams = new URL(targetUrl, "http://localhost").searchParams;
      resolvedUrl = internalParams.get("proxyUrl") ?? targetUrl;
    }

    const { bytes, contentType } = await fetchRemoteImageAsBinary(resolvedUrl);
    const bodyBuffer = Buffer.from(bytes);

    if (body.responseType === "binary") {
      return new NextResponse(bodyBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(bodyBuffer.byteLength),
          "Cache-Control": "no-store",
        },
      });
    }

    const base64 = bodyBuffer.toString("base64");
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
      { status: 502 }
    );
  }
}
