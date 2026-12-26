import { describe, expect, it, vi } from "vitest";
import { createCivilAIEndpoint, MAX_CIVIL_AI_MESSAGE_LENGTH, validateCivilAIChatRequest } from "../../api/civil-ai";

const request = (message = "سلام") => ({
  message,
  consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
});

describe("Civil AI provider-neutral gateway", () => {
  it("rejects empty, malformed, oversized, and source-bearing requests", async () => {
    expect(validateCivilAIChatRequest(request("  "), 80)).toMatchObject({ statusCode: 400, body: { error: { code: "invalid_request" } } });
    expect(validateCivilAIChatRequest(request("x".repeat(MAX_CIVIL_AI_MESSAGE_LENGTH + 1)), 25_000))
      .toMatchObject({ statusCode: 413, body: { error: { code: "request_too_large" } } });
    expect(validateCivilAIChatRequest({ ...request(), context: { drawing: "raw" } }, 100))
      .toMatchObject({ statusCode: 400, body: { error: { code: "invalid_request" } } });
    expect(validateCivilAIChatRequest(request(), 24 * 1024 + 1))
      .toMatchObject({ statusCode: 413, body: { error: { code: "request_too_large" } } });
  });

  it("reports provider_not_configured and makes no provider call", async () => {
    const complete = vi.fn();
    const endpoint = createCivilAIEndpoint({ providerConfigured: false, complete });
    const approvedRequest = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    await expect(endpoint(approvedRequest, JSON.stringify(approvedRequest).length)).resolves.toMatchObject({
      statusCode: 503, body: { ok: false, error: { code: "provider_not_configured" } },
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it("rejects unconsented requests before provider configuration is checked", async () => {
    const complete = vi.fn(async () => "answer");
    const endpoint = createCivilAIEndpoint({ providerConfigured: false, complete });
    await expect(endpoint(request(), 80)).resolves.toMatchObject({
      statusCode: 403, body: { error: { code: "consent_required" } },
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it("requires explicit remote consent before calling a configured provider", async () => {
    const complete = vi.fn(async () => "answer");
    const endpoint = createCivilAIEndpoint({ providerConfigured: true, complete });
    await expect(endpoint(request(), 80)).resolves.toMatchObject({ statusCode: 403, body: { error: { code: "consent_required" } } });
    expect(complete).not.toHaveBeenCalled();
  });

  it("does not forward workspace, source files, images, or drawing context", async () => {
    const complete = vi.fn(async (input: { message: string }) => input.message);
    const endpoint = createCivilAIEndpoint({ providerConfigured: true, complete });
    const body = { message: "Explain this", consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    await endpoint(body, JSON.stringify(body).length);
    expect(complete).toHaveBeenCalledWith(body, expect.any(AbortSignal));
    expect(Object.keys(complete.mock.calls[0][0])).toEqual(["message", "consent"]);
  });

  it("returns safe structured provider errors without internal details", async () => {
    const endpoint = createCivilAIEndpoint({ providerConfigured: true, complete: async () => { throw new Error("secret stack and key"); } });
    const body = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    const result = await endpoint(body, JSON.stringify(body).length);
    expect(result).toMatchObject({ statusCode: 502, body: { error: { code: "provider_error" } } });
    expect(JSON.stringify(result)).not.toContain("secret stack");
  });

  it("passes cancellation to a configured provider and discards its eventual result", async () => {
    let receivedSignal: AbortSignal | undefined;
    const endpoint = createCivilAIEndpoint({ providerConfigured: true, complete: (_body, signal) => {
      receivedSignal = signal;
      return new Promise(resolve => setTimeout(() => resolve("late answer"), 20));
    } });
    const controller = new AbortController();
    const body = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    const promise = endpoint(body, JSON.stringify(body).length, controller.signal);
    controller.abort();
    const result = await promise;
    expect(receivedSignal?.aborted).toBe(true);
    expect(result).toMatchObject({ statusCode: 499, body: { error: { code: "request_cancelled" } } });
  });

  it("handles a provider timeout with a safe timeout error", async () => {
    const endpoint = createCivilAIEndpoint({ providerConfigured: true, timeoutMs: 5,
      complete: async () => new Promise(() => undefined) });
    const body = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    const result = await endpoint(body, JSON.stringify(body).length);
    expect(result).toMatchObject({ statusCode: 504, body: { error: { code: "request_timeout" } } });
  });
});
