export type ImagePreviewDimensions = { width: number; height: number };

type DecodedImage = {
  image: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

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

async function decodeWithImageElement(source: Blob): Promise<DecodedImage> {
  if (typeof Image === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("Image preview decoding is not supported in this browser.");
  }

  const objectUrl = URL.createObjectURL(source);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("The browser could not decode this image."));
      element.src = objectUrl;
    });
    if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
      throw new Error("The decoded image has invalid dimensions.");
    }
    let closed = false;
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => {
        if (closed) return;
        closed = true;
        image.src = "";
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

async function decodeWithAvailableBrowserApi(source: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(source);
      return {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Some browser decoders reject formats that the HTMLImageElement path can still display.
      // Try the native image element before loading the larger HEIC conversion fallback.
    }
  }
  return decodeWithImageElement(source);
}

async function decodeImageWithHeicFallback(source: Blob): Promise<{ decoded: DecodedImage; displayBlob: Blob }> {
  try {
    return { decoded: await decodeWithAvailableBrowserApi(source), displayBlob: source };
  } catch (nativeError) {
    const mimeType = source.type.toLowerCase();
    const isHeic = mimeType.startsWith("image/heic") || mimeType.startsWith("image/heif");
    if (!isHeic) throw nativeError;

    // Keep the decoder out of the initial bundle; load it only after native HEIC decoding fails.
    const { heicTo } = await import("heic-to/csp");
    const convertedBlob = await heicTo({ blob: source, type: "image/jpeg", quality: 0.9 });
    return { decoded: await decodeWithAvailableBrowserApi(convertedBlob), displayBlob: convertedBlob };
  }
}

export async function decodeImageDimensionsWithHeicFallback(source: Blob): Promise<DecodedImage> {
  const { decoded } = await decodeImageWithHeicFallback(source);
  return decoded;
}

export async function createImagePreview(
  source: Blob,
  maxEdge = 1600,
): Promise<{ blob: Blob; width: number; height: number }> {
  const { decoded, displayBlob } = await decodeImageWithHeicFallback(source);
  try {
    const dimensions = getImagePreviewDimensions(decoded.width, decoded.height, maxEdge);
    if (dimensions.width === decoded.width && dimensions.height === decoded.height) {
      return { blob: displayBlob, ...dimensions };
    }

    let preview: Blob;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create an image preview context.");
      context.drawImage(decoded.image, 0, 0, dimensions.width, dimensions.height);
      preview = await canvas.convertToBlob({ type: "image/webp", quality: 0.84 });
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create an image preview context.");
      context.drawImage(decoded.image, 0, 0, dimensions.width, dimensions.height);
      preview = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(result => result ? resolve(result) : reject(new Error("Could not encode the image preview.")), "image/webp", 0.84);
      });
    }
    return { blob: preview, ...dimensions };
  } finally {
    decoded.close();
  }
}
