export interface OptimizedImageResult {
  dataUrl: string;
  originalBytes: number;
  optimizedBytes: number;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  format: 'webp' | 'jpeg';
  savedPercent: number;
}

/**
 * Site product visuals are displayed in square cards (~280px, 2x retina ~560px),
 * product detail main stage (~600px, 2x retina ~1200px), and zoom lightbox.
 * 1200px max edge keeps retina sharpness while shrinking phone photos by 90%+.
 */
export const SITE_IMAGE_MAX_EDGE = 1200;
export const SITE_IMAGE_TARGET_BYTES = 220 * 1024; // ~220 KB target budget
export const BANNER_IMAGE_MAX_EDGE = 1600;
export const BANNER_IMAGE_TARGET_BYTES = 380 * 1024; // ~380 KB wide banner budget
export const MAX_INPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB input guard

export function formatBytesTR(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1).replace('.', ',')} MB`;
}

async function decodeImageFile(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement decoding
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Görsel dosyası okunamadı. Lütfen geçerli bir JPG, PNG veya WebP dosyası seçin.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Görsel verisi hazırlanamadı.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Resizes and compresses a product image in-browser to match storefront dimensions
 * (max 1200px edge, WebP with JPEG fallback, adaptive quality targeting <= 220 KB).
 */
export async function optimizeProductImage(
  file: File,
  options?: { maxEdge?: number; targetBytes?: number },
): Promise<OptimizedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Yalnızca görsel dosyaları (JPG, PNG, WebP) yüklenebilir.');
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error('Dosya boyutu 25 MB sınırını aşıyor. Daha küçük bir görsel seçin.');
  }

  const maxEdge = options?.maxEdge ?? SITE_IMAGE_MAX_EDGE;
  const targetBytes = options?.targetBytes ?? SITE_IMAGE_TARGET_BYTES;

  const decoded = await decodeImageFile(file);
  try {
    const originalWidth = decoded.width;
    const originalHeight = decoded.height;
    if (originalWidth <= 0 || originalHeight <= 0) {
      throw new Error('Görsel boyutları algılanamadı.');
    }

    const longestEdge = Math.max(originalWidth, originalHeight);
    const scale = longestEdge > maxEdge ? maxEdge / longestEdge : 1;
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tarayıcı görsel işleme motoru başlatılamadı.');
    }

    // Fill crisp white background so transparent PNGs compress cleanly to WebP/JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight);

    // Probe WebP support; fall back to JPEG if unsupported
    let mime: 'image/webp' | 'image/jpeg' = 'image/webp';
    const qualitySteps = [0.84, 0.76, 0.68, 0.6, 0.52];
    let bestBlob: Blob | null = null;

    for (let i = 0; i < qualitySteps.length; i += 1) {
      const q = qualitySteps[i];
      let candidate = await canvasToBlob(canvas, mime, q);
      if (i === 0 && (!candidate || candidate.type !== 'image/webp')) {
        mime = 'image/jpeg';
        candidate = await canvasToBlob(canvas, mime, q);
      }
      if (!candidate) continue;
      bestBlob = candidate;
      if (candidate.size <= targetBytes) {
        break;
      }
    }

    if (!bestBlob) {
      throw new Error('Görsel sıkıştırılamadı.');
    }

    const dataUrl = await blobToDataUrl(bestBlob);
    const savedPercent =
      file.size > 0
        ? Math.max(0, Math.round(((file.size - bestBlob.size) / file.size) * 100))
        : 0;

    return {
      dataUrl,
      originalBytes: file.size,
      optimizedBytes: bestBlob.size,
      originalWidth,
      originalHeight,
      width: targetWidth,
      height: targetHeight,
      format: mime === 'image/webp' ? 'webp' : 'jpeg',
      savedPercent,
    };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Resizes and compresses a wide storefront hero banner image in-browser
 * (max 1600px edge, WebP with JPEG fallback, adaptive quality targeting <= 380 KB).
 */
export async function optimizeBannerImage(file: File): Promise<OptimizedImageResult> {
  return optimizeProductImage(file, {
    maxEdge: BANNER_IMAGE_MAX_EDGE,
    targetBytes: BANNER_IMAGE_TARGET_BYTES,
  });
}
