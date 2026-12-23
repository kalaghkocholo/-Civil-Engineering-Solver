import {
  CivilIntelligenceCore,
  type CivilAIConsent,
  type CivilAIConversationMessage,
  type CivilAIProvider,
  type CivilAIResult,
} from "./intelligence-core";
import {
  buildCivilAIContext,
  type BuildCivilAIContextOptions,
} from "./context-builder";

/**
 * Application-facing orchestration boundary.
 *
 * It binds the current, deterministic Civil workspace/model state to the
 * provider-neutral core for one request. It does not choose or execute a
 * numerical solver, mutate project data, or persist conversation content.
 */
export type CivilAIServiceRequest = {
  readonly provider: CivilAIProvider;
  readonly consent: CivilAIConsent;
  readonly userMessage: string;
  readonly context: BuildCivilAIContextOptions;
  readonly conversation?: readonly CivilAIConversationMessage[];
  readonly signal?: AbortSignal;
};

export class CivilAIService {
  constructor(private readonly core = new CivilIntelligenceCore()) {}

  async ask(request: CivilAIServiceRequest): Promise<CivilAIResult> {
    const context = buildCivilAIContext(request.context);
    return this.core.respond({
      provider: request.provider,
      consent: request.consent,
      userMessage: request.userMessage,
      context,
      ...(request.conversation ? { conversation: request.conversation } : {}),
      ...(request.signal ? { signal: request.signal } : {}),
    });
  }
}

export const civilAIService = new CivilAIService();
