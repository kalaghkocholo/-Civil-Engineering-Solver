import { describe, expect, it, vi } from "vitest";
import { createAnthropicMessagesProvider, createCivilAIEndpoint, MAX_CIVIL_AI_MESSAGE_LENGTH, validateCivilAIChatRequest } from "../../api/civil-ai";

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
    const endpoint = createCivilAIEndpoint({ env: {} });
    const approvedRequest = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    await expect(endpoint(approvedRequest, JSON.stringify(approvedRequest).length)).resolves.toMatchObject({
      statusCode: 503, body: { ok: false, error: { code: "provider_not_configured" } },
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it("rejects unconsented requests before provider configuration is checked", async () => {
    const complete = vi.fn(async () => "answer");
    const endpoint = createCivilAIEndpoint({ env: {}, complete });
    await expect(endpoint(request(), 80)).resolves.toMatchObject({
      statusCode: 403, body: { error: { code: "consent_required" } },
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it("requires explicit remote consent before calling a configured provider", async () => {
    const complete = vi.fn(async () => "answer");
    const endpoint = createCivilAIEndpoint({ complete });
    await expect(endpoint(request(), 80)).resolves.toMatchObject({ statusCode: 403, body: { error: { code: "consent_required" } } });
    expect(complete).not.toHaveBeenCalled();
  });

  it("does not forward workspace, source files, images, or drawing context", async () => {
    const complete = vi.fn(async (input: { message: string }) => input.message);
    const endpoint = createCivilAIEndpoint({ complete });
    const body = { message: "Explain this", consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    await endpoint(body, JSON.stringify(body).length);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ message: body.message, consent: body.consent, conversation: [] }), expect.any(AbortSignal));
    expect(Object.keys(complete.mock.calls[0][0])).toEqual(["message", "conversation", "consent"]);
  });

  it("returns safe structured provider errors without internal details", async () => {
    const endpoint = createCivilAIEndpoint({ complete: async () => { throw new Error("secret stack and key"); } });
    const body = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    const result = await endpoint(body, JSON.stringify(body).length);
    expect(result).toMatchObject({ statusCode: 502, body: { error: { code: "provider_error" } } });
    expect(JSON.stringify(result)).not.toContain("secret stack");
  });

  it("passes cancellation to a configured provider and discards its eventual result", async () => {
    let receivedSignal: AbortSignal | undefined;
    const endpoint = createCivilAIEndpoint({ complete: (_body, signal) => {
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
    const endpoint = createCivilAIEndpoint({ timeoutMs: 5,
      complete: async () => new Promise(() => undefined) });
    const body = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    const result = await endpoint(body, JSON.stringify(body).length);
    expect(result).toMatchObject({ statusCode: 504, body: { error: { code: "request_timeout" } } });
  });

  it("requires separate source consent and validates bounded, revision-bound selected text", async () => {
    const sourceContext = { workspaceId: "w1", revisionId: "r2", evidence: [{ id: "input:t1", kind: "source-text", summary: "P = 20 kN" }] };
    const noSourceConsent = { ...request(), consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false }, sourceContext };
    expect(validateCivilAIChatRequest(noSourceConsent, JSON.stringify(noSourceConsent).length))
      .toMatchObject({ statusCode: 403, body: { error: { code: "source_consent_required" } } });
    const complete = vi.fn(async (value: { sourceContext?: unknown }) => JSON.stringify(value.sourceContext));
    const endpoint = createCivilAIEndpoint({ complete });
    const consented = { ...noSourceConsent, consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: true } };
    await endpoint(consented, JSON.stringify(consented).length);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ sourceContext }), expect.any(AbortSignal));
  });

  it("calls the configured Anthropic Messages endpoint with server credentials and preserves mixed language text", async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ content: [{ type: "text", text: "بار 20 kN / load" }] }), { status: 200 },
    ));
    const provider = createAnthropicMessagesProvider({ ANTHROPIC_BASE_URL: "https://ai.example/v1", ANTHROPIC_AUTH_TOKEN: "test-secret", ANTHROPIC_MODEL: "test-model" }, fetcher);
    const answer = await provider.complete({ ...request("P = 20 kN"), conversation: [], consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } }, new AbortController().signal);
    expect(answer).toBe("بار 20 kN / load");
    expect(fetcher).toHaveBeenCalledWith("https://ai.example/v1/messages", expect.objectContaining({
      headers: expect.objectContaining({ "x-api-key": "test-secret" }),
      body: expect.stringContaining("test-model"),
    }));
  });

  it("maps authentication, quota and malformed provider responses to safe errors", async () => {
    const env = { ANTHROPIC_BASE_URL: "https://ai.example", ANTHROPIC_AUTH_TOKEN: "token", ANTHROPIC_MODEL: "model" };
    const input = { ...request(), conversation: [], consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false } };
    for (const [status, code] of [[401, "provider_authentication_failed"], [429, "provider_quota_exceeded"], [200, "provider_invalid_response"]] as const) {
      const fetcher = vi.fn(async () => new Response(status === 200 ? "{}" : "", { status }));
      const result = await createCivilAIEndpoint({ env, fetcher })(input, JSON.stringify(input).length);
      expect(result.body).toMatchObject({ ok: false, error: { code } });
    }
  });
});
