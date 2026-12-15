/**
 * The assistant's find.* tools, for when it is asked from the watch or the
 * phone: the glasses cannot hear their wearer from under the sofa.
 */
import { glassesFinder } from "../ui/glasses-finder";
import { toolRegistry, type ToolRegistry, type ToolResult } from "./tool-registry";

let registered = false;

export function registerFindTools(registry: ToolRegistry = toolRegistry): void {
  if (registered) return;
  registered = true;

  registry.registerSystemTool(
    {
      name: "find.glasses",
      description: "Make the user's glasses chirp so that they can be found, or stop the chirping. They stop by themselves when put on, or after 5 minutes.",
      inputSchema: {
        type: "object",
        properties: { chirp: { type: "boolean", description: "true to chirp, false to stop." } },
        required: ["chirp"],
        additionalProperties: false,
      },
    },
    (args): ToolResult => {
      if (args?.chirp === false) {
        glassesFinder.stop();
        return { ok: true, content: "Stopped." };
      }
      const problem = glassesFinder.start();
      return problem ? { ok: false, error: problem } : { ok: true, content: "The glasses are chirping." };
    },
  );
}
