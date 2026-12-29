"use client";

// Settings forms: every save gives visible feedback (Saving… → Saved ✓ / error),
// the AI card test-calls the provider on save, and switching presets auto-fills
// the base URL + example model instead of silently doing nothing.

import { useActionState, useEffect, useState } from "react";
import { saveAiSettings, saveDiscoverySettings, type SettingsFormState } from "@/lib/actions";

const SETTINGS_IDLE: SettingsFormState = { ok: true, message: "" };

const inputCls = "w-full rounded border border-black/20 px-2 py-1.5 text-sm";
const labelCls = "mb-1 block text-xs font-medium text-black/60";

function Feedback({ state, pending }: { state: SettingsFormState; pending: boolean }) {
  if (pending) return <p className="mt-2 text-sm text-black/50">Saving…</p>;
  if (!state.message) return null;
  return (
    <p
      role="status"
      className={`mt-2 rounded px-2 py-1.5 text-sm ${
        state.ok ? "bg-accent-soft text-accent" : "bg-red-50 text-danger"
      }`}
    >
      {state.message}
    </p>
  );
}

function SaveButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button disabled={pending} className="rounded bg-accent px-4 py-2 text-sm text-white disabled:opacity-50">
      {pending ? "Saving…" : children}
    </button>
  );
}

// Mirrors PROVIDER_PRESETS in src/lib/llm.ts — duplicated because that module
// imports the DB and can't enter the client bundle.
const PRESETS: Record<string, { label: string; baseUrl: string; exampleModel: string; needsKey: boolean }> = {
  anthropic: { label: "Anthropic (direct)", baseUrl: "", exampleModel: "claude-opus-4-8", needsKey: true },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", exampleModel: "openai/gpt-oss-20b:free", needsKey: true },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", exampleModel: "gpt-5.2", needsKey: true },
  ollama: { label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", exampleModel: "llama3.3", needsKey: false },
  custom: { label: "Custom OpenAI-compatible", baseUrl: "", exampleModel: "", needsKey: false },
};
const OPENROUTER_MODEL_OPTIONS = [
  "openai/gpt-oss-20b:free",
  "openai/gpt-oss-120b:free",
  "qwen/qwen3-coder:free",
  "anthropic/claude-sonnet-5",
];

export function AiSettingsForm(props: {
  preset: string;
  model: string;
  baseUrl: string;
  hasKey: boolean;
}) {
  const [state, action, pending] = useActionState(saveAiSettings, SETTINGS_IDLE);
  const [preset, setPreset] = useState(props.preset);
  const [model, setModel] = useState(props.model);
  const [baseUrl, setBaseUrl] = useState(props.baseUrl);

  useEffect(() => {
    setPreset(props.preset);
    setModel(props.model);
    setBaseUrl(props.baseUrl);
  }, [props.preset, props.model, props.baseUrl]);

  const pickPreset = (next: string) => {
    setPreset(next);
    // Auto-fill so switching provider visibly changes the form (old page: nothing happened)
    setBaseUrl(PRESETS[next]?.baseUrl ?? "");
    setModel(PRESETS[next]?.exampleModel ?? "");
  };

  return (
    <form action={action} className="space-y-3">
      <div>
        <label className={labelCls}>Provider</label>
        <select name="preset" value={preset} onChange={(e) => pickPreset(e.target.value)} className={inputCls}>
          {Object.entries(PRESETS).map(([k, p]) => (
            <option key={k} value={k}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls}>Model</label>
        <input
          name="model"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={PRESETS[preset]?.exampleModel || "model id / slug"}
          list={preset === "openrouter" ? "openrouter-model-options" : undefined}
          className={inputCls}
        />
        {preset === "openrouter" && (
          <datalist id="openrouter-model-options">
            {OPENROUTER_MODEL_OPTIONS.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        )}
      </div>
      <div>
        <label className={labelCls}>
          API key{PRESETS[preset]?.needsKey ? "" : " (optional for this provider)"}
          {props.hasKey && " — a key is stored; leave the dots to keep it"}
        </label>
        <input name="apiKey" type="password" defaultValue={props.hasKey ? "••••••••" : ""} placeholder="paste key" className={inputCls} />
      </div>
      {/* Every OpenAI-compatible preset shows the field (keyed on preset, not the value —
          clearing the input mid-edit must not unmount it under the cursor). */}
      {preset === "anthropic" ? (
        <input type="hidden" name="baseUrl" value="" />
      ) : (
        <div>
          <label className={labelCls}>Base URL{preset === "custom" ? " (required)" : ""}</label>
          <input
            name="baseUrl"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://openrouter.ai/api/v1"
            className={inputCls}
          />
        </div>
      )}
      <SaveButton pending={pending}>Save & test connection</SaveButton>
      <Feedback state={state} pending={pending} />
    </form>
  );
}

export function SamSettingsForm({
  action,
  hasKey,
  tier,
}: {
  action: (prev: SettingsFormState, formData: FormData) => Promise<SettingsFormState>;
  hasKey: boolean;
  tier: string;
}) {
  const [state, formAction, pending] = useActionState(action, SETTINGS_IDLE);
  return (
    <form action={formAction} className="space-y-3">
      <div>
        <label className={labelCls}>
          API key (from sam.gov → Profile → Details){hasKey && " — a key is stored; leave the dots to keep it"}
        </label>
        <input name="samApiKey" type="password" defaultValue={hasKey ? "••••••••" : ""} placeholder="paste key" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Key tier</label>
        <select name="samApiTier" defaultValue={tier} className={inputCls}>
          <option value="personal">Personal key (~10 requests/day)</option>
          <option value="system">System account (~1,000 requests/day)</option>
        </select>
      </div>
      <SaveButton pending={pending}>Save SAM.gov settings</SaveButton>
      <Feedback state={state} pending={pending} />
    </form>
  );
}

export function DiscoverySettingsForm({ hasSerper, hasFirecrawl }: { hasSerper: boolean; hasFirecrawl: boolean }) {
  const [state, action, pending] = useActionState(saveDiscoverySettings, SETTINGS_IDLE);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label className={labelCls}>
          Serper.dev API key (search — $1/1k queries, serper.dev)
          {hasSerper && " — a key is stored; leave the dots to keep it"}
        </label>
        <input name="serperKey" type="password" defaultValue={hasSerper ? "••••••••" : ""} placeholder="paste key" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>
          Firecrawl API key (contact extraction — free tier at firecrawl.dev)
          {hasFirecrawl && " — a key is stored; leave the dots to keep it"}
        </label>
        <input name="firecrawlKey" type="password" defaultValue={hasFirecrawl ? "••••••••" : ""} placeholder="paste key" className={inputCls} />
      </div>
      <SaveButton pending={pending}>Save discovery settings</SaveButton>
      <Feedback state={state} pending={pending} />
    </form>
  );
}
