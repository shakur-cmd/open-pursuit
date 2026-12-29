// Settings: per-entity SAM.gov API key + tier, deployment-wide AI provider and
// discovery keys. Every form gives explicit save feedback; the AI form test-calls
// the provider so a bad key/model/URL errors immediately.
import { getActiveOrg } from "@/lib/active-org";
import { saveSamSettings } from "@/lib/actions";
import { samBudgetStatus } from "@/lib/samgov";
import { resolveLlmConfig, getSetting } from "@/lib/llm";
import { resolveSearchProvider, resolveFetchProvider } from "@/lib/discovery";
import { Card, SectionTitle } from "@/components/ui";
import { redirect } from "next/navigation";
import { AiSettingsForm, SamSettingsForm, DiscoverySettingsForm } from "./forms";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const budget = org.samApiKey ? await samBudgetStatus(org.id, org.samApiTier) : null;
  const cfg = await resolveLlmConfig();
  const [searchProvider, fetchProvider, storedPreset, storedProvider, storedModel, storedBaseUrl, storedApiKey] = await Promise.all([
    resolveSearchProvider(),
    resolveFetchProvider(),
    getSetting("ai.preset"),
    getSetting("ai.provider"),
    getSetting("ai.model"),
    getSetting("ai.baseUrl"),
    getSetting("ai.apiKey"),
  ]);
  // Prefer the preset the user actually chose; fall back to a heuristic for pre-existing configs.
  const inferredBaseUrl = storedBaseUrl ?? (cfg?.provider === "openai-compatible" ? cfg.baseUrl : "");
  const preset =
    (storedPreset && ["anthropic", "openrouter", "openai", "ollama", "custom"].includes(storedPreset) ? storedPreset : null) ??
    (storedProvider === "anthropic"
      ? "anthropic"
      : inferredBaseUrl.includes("openrouter")
        ? "openrouter"
        : inferredBaseUrl.includes("api.openai.com")
          ? "openai"
          : inferredBaseUrl.includes("localhost:11434")
            ? "ollama"
            : cfg?.provider === "anthropic"
              ? "anthropic"
              : "custom");
  const formModel = storedModel ?? cfg?.model ?? "";
  const formBaseUrl = storedProvider === "openai-compatible" || inferredBaseUrl ? inferredBaseUrl : "";
  const formHasKey = storedApiKey !== null ? storedApiKey !== "" : Boolean(cfg?.apiKey);

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-semibold">Settings — {org.name}</h1>

      <Card>
        <SectionTitle>AI provider</SectionTitle>
        <p className="mb-3 text-sm text-black/60">
          {cfg ? (
            <>
              Active: <span className="font-medium">{cfg.provider === "anthropic" ? "Anthropic (direct)" : cfg.baseUrl}</span>{" "}
              · model <code className="rounded bg-black/5 px-1">{cfg.model}</code>
            </>
          ) : (
            "No provider configured — AI features are disabled until one is set here or via .env."
          )}
        </p>
        <AiSettingsForm preset={preset} model={formModel} baseUrl={formBaseUrl} hasKey={formHasKey} />
        <p className="mt-3 text-xs text-black/50">
          Saving runs a tiny test call so a wrong key, model, or URL fails here instead of on your first real use.
          Env fallbacks when nothing is set: OPENROUTER_API_KEY or ANTHROPIC_API_KEY. Keys live in the local
          database — fine for this single-user internal deployment.
        </p>
      </Card>

      <Card>
        <SectionTitle>SAM.gov API</SectionTitle>
        <SamSettingsForm action={saveSamSettings.bind(null, org.id)} hasKey={Boolean(org.samApiKey)} tier={org.samApiTier} />
        {budget && (
          <p className="mt-3 text-xs text-black/60">
            Used today: {budget.used} / {budget.budget}. The app batches wide date windows per request to
            stretch the budget.
          </p>
        )}
      </Card>

      <Card>
        <SectionTitle>Subcontractor discovery</SectionTitle>
        <p className="mb-3 text-sm text-black/60">
          {searchProvider
            ? `Search: ${searchProvider.name} configured${fetchProvider ? ` · extraction: ${fetchProvider.name}` : " · no extraction key — prospects will be SERP-only"}`
            : "Not configured — discovery on the Bench page is disabled until a Serper.dev key is added."}
        </p>
        <DiscoverySettingsForm hasSerper={Boolean(searchProvider)} hasFirecrawl={Boolean(fetchProvider)} />
        <p className="mt-3 text-xs text-black/50">
          Uses organic web results only (never map/Places data). Every discovered prospect keeps its source URL and
          retrieval date, per the crawled-data hygiene rules in the PRD.
        </p>
      </Card>
    </div>
  );
}
