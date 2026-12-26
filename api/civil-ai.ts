export const MAX_CIVIL_AI_REQUEST_BYTES = 24 * 1024;
export const MAX_CIVIL_AI_MESSAGE_LENGTH = 12_000;

export type CivilAIChatRequest = {
  message: string;
  consent: { remoteProcessingApproved: boolean; selectedSourceTransmissionApproved: boolean };
};
export type CivilAIEndpointResult = { statusCode: number; body: Record<string, unknown> };
type CivilAIEndpointOptions = {
  providerConfigured?: boolean;
  complete?: (request: CivilAIChatRequest, signal: AbortSignal) => Promise<unknown>;
  timeoutMs?: number;
};

function fail(statusCode: number, code: string, message: string): CivilAIEndpointResult {
  return { statusCode, body: { ok: false, error: { code, message } } };
}

export function validateCivilAIChatRequest(value: unknown, byteLength: number): CivilAIChatRequest | CivilAIEndpointResult {
  if (!Number.isSafeInteger(byteLength) || byteLength < 0 || byteLength > MAX_CIVIL_AI_REQUEST_BYTES) {
    return fail(413, "request_too_large", "The request exceeds the Civil AI message limit.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return fail(400, "invalid_request", "The request body is invalid.");
  }
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => key !== "message" && key !== "consent")
    || typeof body.message !== "string" || !body.message.trim() || body.message.length > MAX_CIVIL_AI_MESSAGE_LENGTH) {
    return fail(typeof body.message === "string" && body.message.length > MAX_CIVIL_AI_MESSAGE_LENGTH
      ? 413 : 400, "invalid_request", "Provide a non-empty message within the allowed size.");
  }
  if (!body.consent || typeof body.consent !== "object" || Array.isArray(body.consent)) {
    return fail(400, "invalid_consent", "Explicit processing consent fields are required.");
  }
  const consent = body.consent as Record<string, unknown>;
  if (Object.keys(consent).some(key => key !== "remoteProcessingApproved" && key !== "selectedSourceTransmissionApproved")
    || typeof consent.remoteProcessingApproved !== "boolean"
    || typeof consent.selectedSourceTransmissionApproved !== "boolean") {
    return fail(400, "invalid_consent", "Consent values must be explicit booleans.");
  }
  return { message: body.message, consent: {
    remoteProcessingApproved: consent.remoteProcessingApproved,
    selectedSourceTransmissionApproved: consent.selectedSourceTransmissionApproved,
  } };
}

export function createCivilAIEndpoint(options: CivilAIEndpointOptions = {}) {
  return async (body: unknown, byteLength: number, signal?: AbortSignal): Promise<CivilAIEndpointResult> => {
    const validated = validateCivilAIChatRequest(body, byteLength);
    if ("statusCode" in validated) return validated;
    // Check consent before provider state so an unconsented request is never treated as eligible.
    if (!validated.consent.remoteProcessingApproved) {
      return fail(403, "consent_required", "Explicit approval is required before remote processing.");
    }
    if (options.providerConfigured !== true || !options.complete) {
      return fail(503, "provider_not_configured", "Civil AI is unavailable because no AI provider is configured.");
    }
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 8_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const cancelled = new Promise<never>((_resolve, reject) => {
        if (requestSignal.aborted) reject(requestSignal.reason);
        else requestSignal.addEventListener("abort", () => reject(requestSignal.reason), { once: true });
      });
      const response = await Promise.race([options.complete(validated, requestSignal), cancelled]);
      return { statusCode: 200, body: { ok: true, status: "completed", response } };
    } catch {
      if (requestSignal.aborted) {
        const timedOut = requestSignal.reason === timeout.reason;
        return fail(timedOut ? 504 : 499, timedOut ? "request_timeout" : "request_cancelled",
          timedOut ? "The AI request timed out." : "The AI request was cancelled.");
      }
      return fail(502, "provider_error", "Civil AI could not complete the request.");
    }
  };
}

const endpoint = createCivilAIEndpoint();
type VercelRequest = {
  method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined>;
  on?: (event: "aborted", listener: () => void) => void;
};
type VercelResponse = {
  status: (code: number) => VercelResponse; setHeader: (name: string, value: string) => void; json: (value: unknown) => void;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    const result = fail(405, "method_not_allowed", "Use POST for Civil AI requests.");
    return res.status(result.statusCode).json(result.body);
  }
  const rawLength = req.headers?.["content-length"];
  const contentLength = Array.isArray(rawLength) ? Number(rawLength[0]) : Number(rawLength ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_CIVIL_AI_REQUEST_BYTES) {
    const result = fail(413, "request_too_large", "The request exceeds the Civil AI message limit.");
    return res.status(result.statusCode).json(result.body);
  }
  const controller = new AbortController();
  req.on?.("aborted", () => controller.abort());
  const byteLength = new TextEncoder().encode(JSON.stringify(req.body ?? null)).byteLength;
  const result = await endpoint(req.body, byteLength, controller.signal);
  return res.status(result.statusCode).json(result.body);
}
