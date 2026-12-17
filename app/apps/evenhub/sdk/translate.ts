/**
 * The app SDK's translation: text in another language into English, by the
 * Translate app's own prompt and model choice (apps/translate/translate-llm.ts).
 * The app never sees a key (see translate in sdk/host.ts for the consent
 * prompt and the limits).
 */
import { resolveTranslationModel, streamTranslation } from "../../translate/translate-llm";

/** Translate into English. `language` is the spoken language's English name, or empty to let the model tell. Rejects with a message fit for the app. */
export function translateToEnglish(text: string, language: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const model = resolveTranslationModel();
    if (!model) {
      reject(new Error("No language model is set up in Settings > Assistant."));
      return;
    }
    streamTranslation(model, {
      speech: text, context: [], language,
      onProgress: () => {},
      onDone: resolve,
      onError: (message) => reject(new Error(message)),
    });
  });
}
