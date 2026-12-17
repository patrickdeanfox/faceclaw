/**
 * Browser twin of app/apps/evenhub/sdk/translate.ts for the simulator: the
 * translation is whatever the page's Model tab answers (world.ts), as a
 * one-file app's other model calls are. Keep the export in step with the
 * phone file.
 */
import { simWorld } from "../world";

export function translateToEnglish(text: string, language: string): Promise<string> {
  return simWorld.translate(text, language);
}
