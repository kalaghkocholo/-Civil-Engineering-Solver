import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CivilChatPanel, { CivilChatTranscript, type ChatMessage } from "./CivilChatPanel";

const messages: ChatMessage[] = [
  { role: "user", content: "تنش در تیر P = 20 kN و σ = F/A", workspaceId: "w1", revisionId: "r1" },
  { role: "assistant", content: "An assistant answer", workspaceId: "w1", revisionId: "r1" },
];

function transcript(state: "idle" | "loading" | "cancelled" | "error" | "unavailable", notice = "", error = "") {
  return renderToStaticMarkup(createElement(CivilChatTranscript, { messages: [], state, notice, error }));
}

describe("Civil chat UI rendering", () => {
  it("renders a Persian-first accessible empty panel and explicit unavailable status", () => {
    const html = renderToStaticMarkup(createElement(CivilChatPanel, { controller: null }));
    expect(html).toContain('dir="rtl" lang="fa"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Consent required");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Provider availability is reported clearly.");
    expect(html).toContain("I consent to remote processing of this conversation");
    expect(html).toContain("Also send summaries of current canvas text");
    expect(html).toContain('id="civil-chat-input" dir="auto"');
    expect(html).toContain("disabled=\"\"");
  });

  it("renders user and actual assistant messages with auto direction for mixed engineering text", () => {
    const html = renderToStaticMarkup(createElement(CivilChatTranscript, { messages, state: "idle", notice: "", error: "" }));
    expect(html).toContain("شما / You");
    expect(html).toContain("دستیار / Assistant");
    expect(html).toContain('dir="auto"');
    expect(html).toContain("P = 20 kN");
    expect(html).toContain("σ = F/A");
    expect(html).toContain("An assistant answer");
  });

  it("renders loading, provider-unavailable, error, and cancellation states distinctly", () => {
    expect(transcript("loading")).toContain("Checking gateway status");
    expect(transcript("unavailable", "No AI provider is configured")).toContain("No AI provider is configured");
    expect(transcript("error", "", "Gateway offline")).toContain('role="alert"');
    expect(transcript("error", "", "Gateway offline")).toContain("Gateway offline");
    expect(transcript("cancelled")).toContain("Request cancelled");
    expect(transcript("unavailable", "No AI provider is configured")).not.toContain("دستیار / Assistant");
  });
});
