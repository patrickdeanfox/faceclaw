/**
 * Browser twin of app/apps/evenhub/sdk/ai.ts for the simulator: a one-file
 * app's question to the wearer's model is answered by the page's Model tab
 * (world.ts). Keep the exports in step with the phone file.
 */
import type { SdkModelRequest } from "../../../../app/apps/evenhub/sdk/host";
import { simWorld } from "../world";

export function askAssistantModel(request: SdkModelRequest): Promise<string> {
  return simWorld.askModel(request);
}
