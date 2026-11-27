import {
  cacheExerciseMediaBlobLocally,
  getCachedExerciseMediaOffline,
  lpsOfflineDb,
} from "@/lib/dexie";
import { createClient } from "@/lib/supabase/client";
import {
  getActiveSupabaseSessionUserId,
  readCachedTrainerProfile,
} from "@/lib/supabase/offline-auth";

const EXERCISE_MEDIA_BUCKET = "exercise-media";

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const [header, payload] = dataUrl.split(",");
  const mimeMatch = header?.match(/data:([^;,]+)/);
  const mimeType = mimeMatch?.[1] || "image/jpeg";

  if (header?.includes(";base64")) {
    const binary = atob(payload ?? "");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return {
      blob: new Blob([bytes], { type: mimeType }),
      mimeType,
    };
  }

  const decoded = decodeURIComponent(payload ?? "");
  return {
    blob: new Blob([decoded], { type: mimeType }),
    mimeType,
  };
}

/**
 * Normalizes and compresses an image Blob/File or Data URL in the browser via `<canvas>`
 * so it uploads fast to Supabase Storage and caches cleanly in Dexie.js IndexedDB.
 */
async function normalizeImageToBlobAndDataUrl(
  rawSource: Blob | string
): Promise<{
  blob: Blob;
  blobDataUrl: string;
  mimeType: string;
  extension: string;
}> {
  if (typeof rawSource === "string" && rawSource.startsWith("data:image/svg")) {
    const { blob, mimeType } = dataUrlToBlob(rawSource);
    return {
      blob,
      blobDataUrl: rawSource,
      mimeType,
      extension: "svg",
    };
  }

  if (rawSource instanceof Blob && rawSource.type === "image/svg+xml") {
    const text = await rawSource.text();
    const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(text)}`;
    return {
      blob: rawSource,
      blobDataUrl: svgDataUrl,
      mimeType: "image/svg+xml",
      extension: "svg",
    };
  }

  const objectUrl =
    typeof rawSource === "string"
      ? rawSource
      : URL.createObjectURL(rawSource);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      if (/^https?:\/\//i.test(objectUrl)) {
        element.crossOrigin = "anonymous";
      }
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error("Não foi possível decodificar a imagem selecionada."));
      element.src = objectUrl;
    });

    const maxDimension = 960;
    let width = img.naturalWidth || 640;
    let height = img.naturalHeight || 360;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Contexto 2D indisponível para processar o Blob.");
    }

    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blobDataUrl = canvas.toDataURL("image/jpeg", 0.84);
    const { blob } = dataUrlToBlob(blobDataUrl);

    return {
      blob,
      blobDataUrl,
      mimeType: "image/jpeg",
      extension: "jpg",
    };
  } finally {
    if (typeof rawSource !== "string") {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Anti-Hotlink & Offline-First Pipeline:
 * 1. If the source is an external Web URL, proxies it through `/api/search-images` (POST)
 *    to obtain a clean local Blob (never saving raw external hotlinks).
 * 2. Normalizes the Blob via `<canvas>`.
 * 3. Uploads the Blob to the `exercise-media` bucket in Supabase Storage and gets the secure public URL.
 * 4. Simultaneously caches the `blobDataUrl` in Dexie.js (`mediaCache` + `exercises`) for instant Offline Mode.
 */
export async function processAndUploadExerciseImage(params: {
  exerciseId: string;
  source: File | Blob | string;
}): Promise<{
  safeImageUrl: string;
  offlineDataUrl: string;
  uploadedToStorageBucket: boolean;
}> {
  const { exerciseId, source } = params;

  let normalizedSource: Blob | string = source;

  // Step 1: If source is an external HTTP(S) URL or proxied path, download binary Blob via our serverless proxy (Anti-Hotlink)
  if (
    typeof source === "string" &&
    (/^https?:\/\//i.test(source) || source.startsWith("/api/search-images"))
  ) {
    const proxyRes = await fetch("/api/search-images", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        imageUrl: source,
        responseType: "binary",
      }),
    });

    if (!proxyRes.ok) {
      const errJson = (await proxyRes.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(
        errJson?.error ||
          "Não foi possível descarregar o Blob da imagem externa com segurança."
      );
    }

    const contentType = proxyRes.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const proxyPayload = (await proxyRes.json()) as {
        dataUrl?: string;
        error?: string;
      };
      if (!proxyPayload.dataUrl) {
        throw new Error(
          proxyPayload.error || "Resposta inválida ao processar Blob da imagem."
        );
      }
      normalizedSource = proxyPayload.dataUrl;
    } else {
      normalizedSource = await proxyRes.blob();
    }
  }

  // Step 2: Normalize to clean Blob + Base64 Data URI for Dexie.js
  const { blob, blobDataUrl, mimeType, extension } =
    await normalizeImageToBlobAndDataUrl(normalizedSource);

  let safeImageUrl = blobDataUrl;
  let uploadedToStorageBucket = false;

  // Step 3: Upload Blob to Supabase Storage bucket (`exercise-media`)
  const supabase = createClient();
  if (supabase) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const ownerPrefix = user?.id ?? "trainer";
      const filePath = `${ownerPrefix}/${exerciseId}/media-${Date.now()}.${extension}`;

      let { error: uploadErr } = await supabase.storage
        .from(EXERCISE_MEDIA_BUCKET)
        .upload(filePath, blob, {
          upsert: true,
          contentType: mimeType,
          cacheControl: "31536000",
        });

      // If bucket does not exist yet on remote Supabase, attempt to create it and retry
      if (uploadErr) {
        await supabase.storage
          .createBucket(EXERCISE_MEDIA_BUCKET, { public: true })
          .catch(() => null);

        const retryRes = await supabase.storage
          .from(EXERCISE_MEDIA_BUCKET)
          .upload(filePath, blob, {
            upsert: true,
            contentType: mimeType,
            cacheControl: "31536000",
          });
        uploadErr = retryRes.error;
      }

      if (!uploadErr) {
        const { data: publicUrlData } = supabase.storage
          .from(EXERCISE_MEDIA_BUCKET)
          .getPublicUrl(filePath);

        if (publicUrlData?.publicUrl) {
          safeImageUrl = publicUrlData.publicUrl;
          uploadedToStorageBucket = true;
        }
      } else {
        console.warn(
          "[LPS Media Storage] Bucket 'exercise-media' requer migração no painel Supabase; utilizando Data URI Anti-Hotlink seguro:",
          uploadErr.message
        );
      }
    } catch (storageEx) {
      console.error(
        "[LPS Media Storage] Exceção no upload para Supabase Storage:",
        storageEx
      );
    }
  }

  // Step 4: Simultaneously cache the Blob Data URI in Dexie.js for 100% Offline-First operation
  await cacheExerciseMediaBlobLocally({
    exerciseId,
    remoteUrl: safeImageUrl,
    blobDataUrl,
    mimeType,
  });

  return {
    safeImageUrl,
    offlineDataUrl: blobDataUrl,
    uploadedToStorageBucket,
  };
}

/**
 * Pipeline Offline-First para fotos de Check-in (Agenda & Frequência):
 * - Normaliza e comprime a imagem no navegador via <canvas>.
 * - Guarda imediatamente o Data URI no mediaCache do Dexie (`checkin-${checkinId}`).
 * - Quando online, envia para o bucket `exercise-media` na pasta `checkins/`.
 */
export async function processAndUploadCheckinPhoto(params: {
  checkinId: string;
  source: File | Blob | string;
}): Promise<{
  photoUrl: string;
  offlineDataUrl: string;
  uploadedToStorageBucket: boolean;
}> {
  const { checkinId, source } = params;
  const { blob, blobDataUrl, mimeType, extension } =
    await normalizeImageToBlobAndDataUrl(source);

  let photoUrl = blobDataUrl;
  let uploadedToStorageBucket = false;
  const cacheKey = `checkin-${checkinId}`;

  // 1. Guarda imediatamente no mediaCache local para exibição instantânea sem rede
  try {
    await lpsOfflineDb.mediaCache.put({
      exerciseId: cacheKey,
      remoteUrl: photoUrl,
      blobDataUrl,
      mimeType,
      updatedAt: Date.now(),
    });
  } catch (cacheErr) {
    console.error(
      "[LPS Media Storage] Erro ao guardar foto de check-in no mediaCache:",
      cacheErr
    );
  }

  // 2. Se online e com sessão autenticada ativa, faz upload na pasta checkins/ do Supabase Storage
  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;
  const supabase = createClient();

  if (isOnline && supabase) {
    try {
      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (authUserId) {
        const filePath = `checkins/${authUserId}/${checkinId}/photo-${Date.now()}.${extension}`;

        let { error: uploadErr } = await supabase.storage
          .from(EXERCISE_MEDIA_BUCKET)
          .upload(filePath, blob, {
            upsert: true,
            contentType: mimeType,
            cacheControl: "31536000",
          });

        if (uploadErr) {
          await supabase.storage
            .createBucket(EXERCISE_MEDIA_BUCKET, { public: true })
            .catch(() => null);

          const retryRes = await supabase.storage
            .from(EXERCISE_MEDIA_BUCKET)
            .upload(filePath, blob, {
              upsert: true,
              contentType: mimeType,
              cacheControl: "31536000",
            });
          uploadErr = retryRes.error;
        }

        if (!uploadErr) {
          const { data: publicUrlData } = supabase.storage
            .from(EXERCISE_MEDIA_BUCKET)
            .getPublicUrl(filePath);

          if (publicUrlData?.publicUrl) {
            photoUrl = publicUrlData.publicUrl;
            uploadedToStorageBucket = true;

            await lpsOfflineDb.mediaCache
              .put({
                exerciseId: cacheKey,
                remoteUrl: photoUrl,
                blobDataUrl,
                mimeType,
                updatedAt: Date.now(),
              })
              .catch(() => {});
          }
        } else {
          console.warn(
            "[LPS Media Storage] Falha ao enviar foto para checkins/ no Storage; mantendo Data URI seguro:",
            uploadErr.message
          );
        }
      }
    } catch (err) {
      console.error(
        "[LPS Media Storage] Exceção no upload de foto de check-in:",
        err
      );
    }
  }

  return {
    photoUrl,
    offlineDataUrl: blobDataUrl,
    uploadedToStorageBucket,
  };
}

export async function getCachedCheckinPhotoOffline(
  checkinId: string
): Promise<string | null> {
  if (!checkinId) return null;
  return getCachedExerciseMediaOffline(`checkin-${checkinId}`);
}

/**
 * Pipeline Offline-First para foto/logo do treinador (Configurações & Perfil):
 * - Normaliza e comprime a imagem no navegador via <canvas>.
 * - Guarda imediatamente o Data URI no mediaCache do Dexie (`avatar-${userId}`).
 * - Quando online, envia para o bucket `exercise-media` na pasta `avatars/`.
 */
export async function processAndUploadTrainerAvatar(params: {
  userId: string;
  source: File | Blob | string;
}): Promise<{
  avatarUrl: string;
  offlineDataUrl: string;
  uploadedToStorageBucket: boolean;
}> {
  const { userId, source } = params;
  const effectiveUserId = userId || readCachedTrainerProfile()?.id || "trainer";
  const { blob, blobDataUrl, mimeType, extension } =
    await normalizeImageToBlobAndDataUrl(source);

  let avatarUrl = blobDataUrl;
  let uploadedToStorageBucket = false;
  const cacheKey = `avatar-${effectiveUserId}`;

  try {
    await lpsOfflineDb.mediaCache.put({
      exerciseId: cacheKey,
      remoteUrl: avatarUrl,
      blobDataUrl,
      mimeType,
      updatedAt: Date.now(),
    });
  } catch (cacheErr) {
    console.error(
      "[LPS Media Storage] Erro ao guardar avatar do treinador no mediaCache:",
      cacheErr
    );
  }

  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;
  const supabase = createClient();

  if (isOnline && supabase) {
    try {
      const authUserId = await getActiveSupabaseSessionUserId(supabase);
      if (authUserId) {
        const filePath = `avatars/${authUserId}/avatar-${Date.now()}.${extension}`;

        let { error: uploadErr } = await supabase.storage
          .from(EXERCISE_MEDIA_BUCKET)
          .upload(filePath, blob, {
            upsert: true,
            contentType: mimeType,
            cacheControl: "31536000",
          });

        if (uploadErr) {
          await supabase.storage
            .createBucket(EXERCISE_MEDIA_BUCKET, { public: true })
            .catch(() => null);

          const retryRes = await supabase.storage
            .from(EXERCISE_MEDIA_BUCKET)
            .upload(filePath, blob, {
              upsert: true,
              contentType: mimeType,
              cacheControl: "31536000",
            });
          uploadErr = retryRes.error;
        }

        if (!uploadErr) {
          const { data: publicUrlData } = supabase.storage
            .from(EXERCISE_MEDIA_BUCKET)
            .getPublicUrl(filePath);

          if (publicUrlData?.publicUrl) {
            avatarUrl = publicUrlData.publicUrl;
            uploadedToStorageBucket = true;

            await lpsOfflineDb.mediaCache
              .put({
                exerciseId: cacheKey,
                remoteUrl: avatarUrl,
                blobDataUrl,
                mimeType,
                updatedAt: Date.now(),
              })
              .catch(() => {});
          }
        } else {
          console.warn(
            "[LPS Media Storage] Falha ao enviar foto para avatars/ no Storage; mantendo Data URI seguro:",
            uploadErr.message
          );
        }
      }
    } catch (err) {
      console.error(
        "[LPS Media Storage] Exceção no upload de avatar do treinador:",
        err
      );
    }
  }

  return {
    avatarUrl,
    offlineDataUrl: blobDataUrl,
    uploadedToStorageBucket,
  };
}

export async function getCachedTrainerAvatarOffline(
  userId: string
): Promise<string | null> {
  if (!userId) return null;
  return getCachedExerciseMediaOffline(`avatar-${userId}`);
}
