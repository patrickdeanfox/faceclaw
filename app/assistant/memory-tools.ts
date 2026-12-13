/**
 * The assistant's memory.search tool: "what did we decide Monday?" answered
 * from the saved conversations. It returns the retrieved transcript context
 * and lets the main assistant model write the answer, so the on-phone model
 * is not run inside a tool call. Android only: the conversation store and
 * the on-phone model live there.
 */
import { buildContext, conversationQaAvailable } from "../apps/microphones/conversation-qa";
import { toolRegistry, type ToolRegistry, type ToolResult } from "./tool-registry";

/** Retrieval reads the on-device store; allow more than the 10 s default. */
const MEMORY_SEARCH_TIMEOUT_MS = 15_000;
const ANDROID_ONLY_MESSAGE = "Saved conversations are only available on Android.";
const MODEL_NOT_READY_MESSAGE =
  "The on-phone model isn't downloaded yet; enable it under Settings > Assistant on the glasses.";

let registered = false;

export function registerMemoryTools(registry: ToolRegistry = toolRegistry): void {
  if (registered) return;
  registered = true;

  registry.registerSystemTool(
    {
      name: "memory.search",
      description:
        "Search the user's saved conversations (recorded transcripts with speakers and dates) for a question " +
        "such as 'what did we decide Monday?' or 'what did Sam say about the budget?'. Returns the matching " +
        "conversations and transcript lines; answer from them and cite the conversation title and date.",
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "The question to find conversation material for." },
        },
        required: ["question"],
        additionalProperties: false,
      },
      timeoutMs: MEMORY_SEARCH_TIMEOUT_MS,
    },
    (args) => searchMemory(String(args?.question ?? "").trim()),
  );
}

function searchMemory(question: string): ToolResult {
  if (!question) return { ok: false, error: "memory.search requires a question" };
  if (!global.isAndroid) return { ok: false, error: ANDROID_ONLY_MESSAGE };
  if (!conversationQaAvailable()) return { ok: false, error: MODEL_NOT_READY_MESSAGE };
  try {
    const { context, note } = buildContext(question);
    return { ok: true, content: `${note}\n\n${context}` };
  } catch (error) {
    return { ok: false, error: `Could not read the conversation store: ${String(error)}` };
  }
}
