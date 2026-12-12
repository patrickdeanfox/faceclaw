/**
 * The app SDK's language-model call: one question, one answer, from the
 * model the user chose in Settings > Assistant. The app never sees a key;
 * the request is made here on its behalf (see aiAsk in sdk/host.ts for the
 * consent prompt and the limits).
 */
import { streamAnthropicMessage } from "../../../native/anthropic";
import { streamLocalModel } from "../../../native/local-llm";
import { streamOpenAiResponse } from "../../../native/openai";
import { streamOpenAiCompatibleChat } from "../../../native/openai-chat";
import { resolveAssistantModel, type ResolvedAssistantModel } from "../../../assistant/models";
import { type LlmStreamOptions } from "../../../assistant/llm-protocol";
import {
  anthropicApiKeySetting, assistantModelSetting, assistantOpenAiCompatibleKeySetting,
  assistantOpenAiCompatibleModelSetting, assistantOpenAiCompatibleUrlSetting, openAiApiKeySetting,
} from "../../../ui/dashboard-settings";
import type { SdkModelRequest } from "./host";

/**
 * The model apps use, or null when none is configured. Hermes is an agent
 * with its own tools and memory, so an app's question would land in its
 * session; it falls back to Auto, as Translate does.
 */
function resolveAppModel(): ResolvedAssistantModel | null {
  const selection = assistantModelSetting.get();
  return resolveAssistantModel(selection === "hermes" ? "auto" : selection, {
    anthropic: anthropicApiKeySetting.get(),
    openai: openAiApiKeySetting.get(),
    openAiCompatibleUrl: assistantOpenAiCompatibleUrlSetting.get(),
    openAiCompatibleKey: assistantOpenAiCompatibleKeySetting.get(),
    openAiCompatibleModel: assistantOpenAiCompatibleModelSetting.get(),
  });
}

/** Ask the configured model. Rejects with an Error whose message can be shown to the app. */
export function askAssistantModel(request: SdkModelRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const model = resolveAppModel();
    if (!model) {
      reject(new Error("No language model is set up in Settings > Assistant."));
      return;
    }
    const options: LlmStreamOptions = {
      apiKey: model.apiKey,
      model: model.model,
      system: request.system || undefined,
      effort: model.effort,
      maxTokens: request.maxTokens,
      messages: [{ role: "user", content: request.prompt }],
      onDone: (result) => {
        if (result.stopReason === "refusal") reject(new Error("The model declined to answer."));
        else resolve(result.text);
      },
      onError: (message) => reject(new Error(message)),
    };
    switch (model.provider) {
      case "openai":
        streamOpenAiResponse(options);
        break;
      case "openai-compatible":
        streamOpenAiCompatibleChat({ ...options, baseUrl: model.baseUrl ?? "" });
        break;
      case "local":
        streamLocalModel(options);
        break;
      default:
        streamAnthropicMessage(options);
        break;
    }
  });
}
