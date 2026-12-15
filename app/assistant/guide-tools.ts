/**
 * The assistant's guide.* tools: "keep me facing north", "stop beeping".
 * They drive the heading guide (ui/guides/heading-guide.ts), which needs no
 * window open.
 */
import { glassesHaveCompass } from "../ui/dashboard-settings";
import { describeHeadingGuide, headingGuide } from "../ui/guides/heading-guide";
import { toolRegistry, type ToolRegistry, type ToolResult } from "./tool-registry";

const NORTH = 0;
const FULL_TURN = 360;

let registered = false;

export function registerGuideTools(registry: ToolRegistry = toolRegistry): void {
  if (registered) return;
  registered = true;

  registry.registerSystemTool(
    {
      name: "guide.start",
      description:
        "Keep the user facing a compass heading with beeps on the glasses: low means turn left, high means turn right, silence means facing it. " +
        "Use it for requests like \"keep me facing north\", \"guide me to the east\" or \"keep me going this way\". It runs until stopped, for at most 10 minutes.",
      inputSchema: {
        type: "object",
        properties: {
          heading: {
            type: "number",
            description: "Degrees clockwise from north, 0 to 359: 0 is north, 90 east, 180 south, 270 west. Leave out to keep the way the user faces now.",
          },
        },
        additionalProperties: false,
      },
    },
    (args) => {
      if (!glassesHaveCompass()) return err("These glasses have no compass.");
      const heading: unknown = args?.heading;
      if (heading !== undefined && (typeof heading !== "number" || !(heading >= NORTH && heading < FULL_TURN))) {
        return err("heading must be from 0 to 359 degrees");
      }
      headingGuide.start((heading as number | undefined) ?? null);
      return ok("The guide is on. Low beeps mean turn left, high beeps turn right, and silence means facing it.");
    },
  );

  registry.registerSystemTool(
    {
      name: "guide.stop",
      description: "Stop the beeps that keep the user on a heading.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => {
      const now = headingGuide.current();
      if (!now) return ok("No guide was on.");
      headingGuide.stop();
      return ok(`Stopped. It last said: ${describeHeadingGuide(now)}`);
    },
  );
}

function ok(content: string): ToolResult {
  return { ok: true, content };
}

function err(error: string): ToolResult {
  return { ok: false, error };
}
