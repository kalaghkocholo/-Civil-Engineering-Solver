export type ParisaOcrOfflineStatus = {
  ready: boolean;
  cached: string[];
  missing: string[];
  packageVersion?: string;
};

export type ParisaOcrOfflineProgress = {
  completed: number;
  total: number;
  asset: string;
};

type WorkerReply = {
  type?: string;
  requestId?: string;
  ready?: boolean;
  cached?: string[];
  missing?: string[];
  completed?: number;
  total?: number;
  asset?: string;
  message?: string;
  packageVersion?: string;
};

const REQUEST_TIMEOUT_MS = 15 * 60 * 1000;

function getController(): ServiceWorker {
  if (!("serviceWorker" in navigator)) {
    throw new Error("این مرورگر از ذخیره‌سازی آفلاین OCR پشتیبانی نمی‌کند.");
  }
  const controller = navigator.serviceWorker.controller;
  if (!controller) {
    throw new Error("Service Worker هنوز کنترل صفحه را در دست نگرفته است؛ صفحه را یک‌بار تازه‌سازی کنید.");
  }
  return controller;
}

function requestWorker(
  type: "CIVIL_OCR_GET_STATUS" | "CIVIL_OCR_PRECACHE",
  onProgress?: (progress: ParisaOcrOfflineProgress) => void,
): Promise<ParisaOcrOfflineStatus> {
  const controller = getController();
  if (typeof MessageChannel === "undefined") {
    return Promise.reject(new Error("ارتباط امن با حافظهٔ آفلاین OCR در این مرورگر در دسترس نیست."));
  }

  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const requestId = `parisa-ocr-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let settled = false;
    const timeout = window.setTimeout(() => finish(
      () => reject(new Error("آماده‌سازی حافظهٔ آفلاین OCR بیش از حد طول کشید؛ اتصال و فضای ذخیره‌سازی دستگاه را بررسی کنید.")),
    ), REQUEST_TIMEOUT_MS);

    function finish(callback: () => void) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      channel.port1.close();
      callback();
    }

    channel.port1.onmessage = event => {
      const reply = event.data as WorkerReply;
      if (!reply || reply.requestId !== requestId) return;
      if (reply.type === "progress") {
        if (typeof reply.completed === "number" && typeof reply.total === "number"
          && typeof reply.asset === "string") {
          onProgress?.({ completed: reply.completed, total: reply.total, asset: reply.asset });
        }
        return;
      }
      if (reply.type === "error") {
        finish(() => reject(new Error(reply.message || "ذخیرهٔ آفلاین مدل OCR ناموفق بود.")));
        return;
      }
      if (reply.type === "status" || reply.type === "complete") {
        finish(() => resolve({
          ready: reply.ready === true,
          cached: Array.isArray(reply.cached) ? reply.cached : [],
          missing: Array.isArray(reply.missing) ? reply.missing : [],
          ...(typeof reply.packageVersion === "string" ? { packageVersion: reply.packageVersion } : {}),
        }));
      }
    };
    channel.port1.onmessageerror = () => finish(
      () => reject(new Error("پاسخ حافظهٔ آفلاین OCR قابل خواندن نبود.")),
    );
    controller.postMessage({ type, requestId }, [channel.port2]);
  });
}

export function getParisaOcrOfflineStatus(): Promise<ParisaOcrOfflineStatus> {
  return requestWorker("CIVIL_OCR_GET_STATUS");
}

export function prepareParisaOcrOffline(
  onProgress?: (progress: ParisaOcrOfflineProgress) => void,
): Promise<ParisaOcrOfflineStatus> {
  return requestWorker("CIVIL_OCR_PRECACHE", onProgress);
}
