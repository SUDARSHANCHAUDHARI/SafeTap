import { TOOLS, type Model, type ModelInput, type ModelReply } from "../model.ts";

interface OllamaResponse {
  message?: {
    content?: string;
    tool_calls?: { function: { name: string; arguments: Record<string, unknown> | string } }[];
  };
  error?: string;
}

/** A local model through Ollama. Nothing leaves your Mac. Screenshots need a vision model. */
export class OllamaModel implements Model {
  readonly name: string;
  private readonly host: string;
  private readonly model: string;

  constructor(model = process.env.SAFETAP_OLLAMA_MODEL || "qwen3:8b", host = process.env.OLLAMA_HOST || "http://127.0.0.1:11434") {
    this.model = model;
    this.host = host.replace(/\/$/, "");
    this.name = `ollama:${model}`;
  }

  async decide(input: ModelInput): Promise<ModelReply> {
    const user: Record<string, unknown> = { role: "user", content: input.prompt };
    if (input.image) user.images = [input.image.toString("base64")];
    let res: Response;
    try {
      res = await fetch(`${this.host}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          stream: false,
          messages: [{ role: "system", content: input.system }, user],
          tools: TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })),
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (err) {
      const e = err as Error & { cause?: { message?: string; code?: string } };
      const cause = e.cause ? ` (${e.cause.code ?? e.cause.message ?? "unknown cause"})` : "";
      throw new Error(`Could not reach Ollama at ${this.host}: ${e.message}${cause}`);
    }
    const body = (await res.json().catch(() => ({}))) as OllamaResponse;
    if (!res.ok || body.error) throw new Error(`Ollama error ${res.status}: ${body.error ?? res.statusText}`);
    const text = body.message?.content ?? "";
    const call = body.message?.tool_calls?.[0]?.function;
    if (!call) return { call: null, text };
    let args: Record<string, unknown> = {};
    if (typeof call.arguments === "string") {
      try {
        args = JSON.parse(call.arguments) as Record<string, unknown>;
      } catch {
        return { call: null, text: `Unreadable tool arguments: ${call.arguments}` };
      }
    } else {
      args = call.arguments ?? {};
    }
    return { call: { name: call.name, input: args }, text };
  }
}
