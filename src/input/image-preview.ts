export type ImagePreviewDimensions = { width: number; height: number };

export function getImagePreviewDimensions(
  width: number,
  height: number,
  maxEdge = 1600,
): ImagePreviewDimensions {
  if (![width, height, maxEdge].every(Number.isFinite) || width <= 0 || height <= 0 || maxEdge <= 0) {
    throw new Error("Image dimensions and preview limit must be positive finite numbers.");
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decodeImageWithHeicFallback(source: Blob): Promise<{ bitmap: ImageBitmap; displayBlob: Blob }> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("Image preview decoding is not supported in this browser.");
  }
  try {
    return { bitmap: await createImageBitmap(source), displayBlob: source };
  } catch (nativeError) {
    const mimeType = source.type.toLowerCase();
    const isHeic = mimeType.startsWith("image/heic") || mimeType.startsWith("image/heif");
    if (!isHeic) throw nativeError;

    // Keep the decoder out of the initial bundle; load it only after native HEIC decoding fails.
    const { heicTo } = await import("heic-to/csp");
    const convertedBlob = await heicTo({ blob: source, type: "image/jpeg", quality: 0.9 });
    return { bitmap: await createImageBitmap(convertedBlob), displayBlob: convertedBlob };
  }
}

export async function createImageBitmapWithHeicFallback(source: Blob): Promise<ImageBitmap> {
  const decoded = await decodeImageWithHeicFallback(source);
  return decoded.bitmap;
}

export async function createImagePreview(
  source: Blob,
  maxEdge = 1600,
): Promise<{ blob: Blob; width: number; height: number }> {
  const { bitmap, displayBlob } = await decodeImageWithHeicFallback(source);
  try {
    const dimensions = getImagePreviewDimensions(bitmap.width, bitmap.height, maxEdge);
    if (dimensions.width === bitmap.width && dimensions.height === bitmap.height) {
      return { blob: displayBlob, ...dimensions };
    }

    let preview: Blob;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create an image preview context.");
      context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
      preview = await canvas.convertToBlob({ type: "image/webp", quality: 0.84 });
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create an image preview context.");
      context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
      preview = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(result => result ? resolve(result) : reject(new Error("Could not encode the image preview.")), "image/webp", 0.84);
      });
    }
    return { blob: preview, ...dimensions };
  } finally {
    bitmap.close();
  }
}
