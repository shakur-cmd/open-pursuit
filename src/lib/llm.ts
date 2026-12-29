// Provider-agnostic LLM layer. Two backends cover practically everything:
//  - "anthropic": official Anthropic SDK (environment fallback after OpenRouter)
//  - "openai-compatible": OpenRouter, OpenAI, Groq, Together, local Ollama, etc.
//    (all speak the same POST {baseUrl}/chat/completions wire format)
// Config resolution: Settings UI (app_settings table) overrides environment.
// Nothing else in the app imports a vendor SDK — swap providers freely.

import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";

export interface LlmConfig {
  provider: "anthropic" | "openai-compatible";
  model: string;
  apiKey: string;
  baseUrl: string; // used by openai-compatible only
}

export const PROVIDER_PRESETS: Record<string, { label: string; baseUrl: string; exampleModel: string }> = {
  anthropic: { label: "Anthropic (direct)", baseUrl: "", exampleModel: "claude-opus-4-8" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", exampleModel: "openai/gpt-oss-20b:free" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", exampleModel: "gpt-5.2" },
  ollama: { label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", exampleModel: "llama3.3" },
  custom: { label: "Custom OpenAI-compatible", baseUrl: "", exampleModel: "" },
};

export function normalizeOpenAiCompatibleBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.replace(/\/chat\/completions$/i, "");
}

function isOpenRouterBaseUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

type OpenRouterModel = {
  id: string;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
};

export async function validateOpenRouterChatModel(model: string, baseUrl: string): Promise<string | null> {
  if (!isOpenRouterBaseUrl(baseUrl)) return null;

  let models: OpenRouterModel[];
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      headers: { Accept: "application/json" },
      // fail open past 10s — validation is a convenience, not a gate on saving
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: OpenRouterModel[] };
    models = Array.isArray(json.data) ? json.data : [];
  } catch {
    return null;
  }

  const entry = models.find((m) => m.id === model);
  if (!entry) {
    const rerankHint = model.toLowerCase().includes("rerank") ? " That looks like a rerank model; this app uses chat completions." : "";
    return `OpenRouter does not currently list "${model}" as an available chat model.${rerankHint} Try a chat model such as ${PROVIDER_PRESETS.openrouter.exampleModel}.`;
  }

  const inputs = entry.architecture?.input_modalities ?? [];
  const outputs = entry.architecture?.output_modalities ?? [];
  if (!inputs.includes("text") || !outputs.includes("text")) {
    return `OpenRouter model "${model}" is not a text chat-completion model. Try ${PROVIDER_PRESETS.openrouter.exampleModel}.`;
  }
  return null;
}

export async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db
    .insert(schema.appSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function resolveLlmConfig(): Promise<LlmConfig | null> {
  const db = await getDb();
  // Read the credential and destination in the same snapshot.
  const settings = schema.appSettings;
  const rows = await db.select().from(settings).where(inArray(settings.key, ["ai.provider","ai.model","ai.apiKey","ai.baseUrl"]));
  const values = new Map(rows.map(row => [row.key,row.value]));
  const provider = values.get("ai.provider");
  const model = values.get("ai.model");
  const apiKey = values.get("ai.apiKey");
  const baseUrl = values.get("ai.baseUrl");
  // Settings UI wins when a provider was chosen there.
  if (provider === "anthropic" && (apiKey || process.env.ANTHROPIC_API_KEY)) {
    return {
      provider: "anthropic",
      model: model || "claude-opus-4-8",
      apiKey: apiKey || process.env.ANTHROPIC_API_KEY!,
      baseUrl: "",
    };
  }
  if (provider === "openai-compatible" && baseUrl) {
    return {
      provider: "openai-compatible",
      model: model || "",
      apiKey: apiKey ?? (baseUrl === PROVIDER_PRESETS.openrouter.baseUrl ? process.env.OPENROUTER_API_KEY ?? "" : ""), // Ollama and some local servers need no key
      baseUrl: normalizeOpenAiCompatibleBaseUrl(baseUrl),
    };
  }

  if (provider) return null;
  // Env fallbacks when nothing was configured in the UI.
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: "openai-compatible",
      model: process.env.AI_MODEL || "anthropic/claude-opus-4.8",
      apiKey: process.env.OPENROUTER_API_KEY,
      baseUrl: "https://openrouter.ai/api/v1",
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic",
      model: process.env.AI_MODEL || "claude-opus-4-8",
      apiKey: process.env.ANTHROPIC_API_KEY,
      baseUrl: "",
    };
  }
  return null;
}

export async function llmEnabled(): Promise<boolean> {
  return (await resolveLlmConfig()) !== null;
}

export interface CompleteParams {
  system: string;
  prompt: string;
  maxTokens?: number;
}

/** One completion, any provider. Throws with a readable message on failure. */
export async function complete({ system, prompt, maxTokens = 1024 }: CompleteParams): Promise<string> {
  const cfg = await resolveLlmConfig();
  if (!cfg) throw new Error("No AI provider configured — set one in Settings or .env.");

  if (cfg.provider === "anthropic") {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: cfg.apiKey });
    const response = await client.messages.create({
      model: cfg.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: prompt }],
    });
    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("Anthropic returned no text content.");
    return block.text;
  }

  // OpenAI-compatible chat completions (OpenRouter, OpenAI, Groq, Ollama, ...)
  const baseUrl = normalizeOpenAiCompatibleBaseUrl(cfg.baseUrl);
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      // OpenRouter attribution headers (harmless elsewhere)
      "HTTP-Referer": "http://localhost:3000",
      "X-Title": "Pursuit Workspace",
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: maxTokens,
      ...(isOpenRouterBaseUrl(baseUrl) ? { provider: { allow_fallbacks: true } } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(await formatProviderError(baseUrl, res));
  const json = await res.json();
  const text = extractMessageText(json?.choices?.[0]?.message);
  if (!text) {
    const finish = json?.choices?.[0]?.finish_reason;
    if (finish === "length") {
      throw new Error("Provider reached the token limit before returning final text. Increase the token budget or choose a less reasoning-heavy model.");
    }
    throw new Error("Provider returned no text content.");
  }
  return text;
}

function extractMessageText(message: unknown): string {
  if (typeof message !== "object" || message === null || !("content" in message)) return "";
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (typeof part === "object" && part !== null && "text" in part && typeof (part as { text?: unknown }).text === "string") {
        return (part as { text: string }).text;
      }
      return "";
    })
    .join("")
    .trim();
}

async function formatProviderError(baseUrl: string, res: Response): Promise<string> {
  const raw = (await res.text()).slice(0, 1000);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return `${baseUrl} ${res.status}: ${raw.slice(0, 300)}`;
  }

  const error = typeof parsed === "object" && parsed !== null && "error" in parsed ? (parsed as { error?: unknown }).error : null;
  const message =
    typeof error === "object" && error !== null && "message" in error && typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message
      : raw;
  const metadata =
    typeof error === "object" && error !== null && "metadata" in error && typeof (error as { metadata?: unknown }).metadata === "object"
      ? ((error as { metadata?: Record<string, unknown> }).metadata ?? {})
      : {};
  const providerName = typeof metadata.provider_name === "string" ? metadata.provider_name : "";

  if (isOpenRouterBaseUrl(baseUrl) && res.status === 404) {
    if (providerName) {
      return `OpenRouter ${res.status}: ${providerName} could not serve this model. Check that the model is a current chat-completion model, or choose another OpenRouter chat model.`;
    }
    return `OpenRouter ${res.status}: ${message}`;
  }

  return `${baseUrl} ${res.status}: ${message.slice(0, 300)}`;
}

export function retainedKey(config: LlmConfig | null, provider: string, baseUrl: string) {
  if (!config || config.provider !== provider || config.baseUrl !== baseUrl)
    throw new Error("Enter a new key or clear the key field when changing provider or endpoint.");
  return config.apiKey;
}
