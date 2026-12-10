import Anthropic from "@anthropic-ai/sdk";
import { TOOLS, type Model, type ModelInput, type ModelReply } from "../model.ts";

const DEFAULT_MODEL = "claude-opus-5-5";

/**
 * Claude through the official SDK. Credentials come from the environment:
 * `ant auth login`, or ANTHROPIC_API_KEY.
 *
 * Each step is a single stateless request (task + short history + current screen),
 * so there is no growing conversation to manage.
 */
export class AnthropicModel implements Model {
  readonly name: string;
  private readonly model: string;
  private readonly client: Anthropic;

  constructor(model = process.env.SAFETAP_CLAUDE_MODEL || DEFAULT_MODEL) {
    this.model = model;
    this.name = `anthropic:${model}`;
    this.client = new Anthropic();
  }

  async decide(input: ModelInput): Promise<ModelReply> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (input.image) {
      content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: input.image.toString("base64") } });
    }
    content.push({ type: "text", text: input.prompt });

    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: input.system,
        tools: TOOLS.map((t) => ({ ...t, strict: true })),
        // Forced tool choice is not accepted on current models; the prompt asks for exactly one tool call.
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{ role: "user", content }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new Error("Claude sign-in failed. Run `ant auth login`, or set ANTHROPIC_API_KEY.");
      }
      if (err instanceof Anthropic.RateLimitError) throw new Error("Claude rate limit hit. Wait a moment and run again.");
      if (err instanceof Anthropic.APIError) throw new Error(`Claude API error ${err.status}: ${err.message}`);
      throw err;
    }

    if (response.stop_reason === "refusal") {
      throw new Error(`Claude declined this step${response.stop_details?.category ? ` (${response.stop_details.category})` : ""}.`);
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    const use = response.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!use) return { call: null, text };
    const args = use.input && typeof use.input === "object" ? (use.input as Record<string, unknown>) : {};
    return { call: { name: use.name, input: args }, text };
  }
}
