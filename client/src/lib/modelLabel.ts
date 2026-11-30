/**
 * Shared formatting for model-picker dropdowns: turns a model's live pricing +
 * context window into a compact label like
 *   `deepseek/deepseek-v4-flash — $0.14/$0.28 per 1M · 1M ctx`
 *
 * Used by the agent editor (ConfigTab) and the Settings → Feature Models picker
 * so both render OpenRouter prices identically.
 */
import type { ModelInfo } from "@devdigest/shared";

/** A model with optional live pricing (USD per 1M tokens) and context window. */
export type PricedModel = Pick<ModelInfo, "id" | "pricing" | "contextLength">;

/** One entry of a SearchableSelect/SelectInput option list. */
export type ModelOption = string | { value: string; label: string };

const TOKENS_PER_MILLION = 1_000_000;
const TOKENS_PER_THOUSAND = 1000;

/** Compact USD-per-1M formatter for the model price label. */
const fmt = (n: number) => (n === 0 ? "0" : n < 1 ? n.toFixed(3) : n.toFixed(2));

/** Compact token-count formatter for the context window (e.g. 1048576 → "1M"). */
const ctx = (n: number) =>
  n >= TOKENS_PER_MILLION
    ? `${Math.round(n / TOKENS_PER_MILLION)}M`
    : `${Math.round(n / TOKENS_PER_THOUSAND)}k`;

/** Build the model dropdown label: price + context window when available. */
export function modelLabel(m: PricedModel): string {
  const parts: string[] = [];
  if (m.pricing) parts.push(`$${fmt(m.pricing.promptPerM)}/$${fmt(m.pricing.completionPerM)} per 1M`);
  if (m.contextLength) parts.push(`${ctx(m.contextLength)} ctx`);
  return parts.length ? `${m.id} — ${parts.join(" · ")}` : m.id;
}

/** Build SearchableSelect/SelectInput options: priced models get a rich label. */
export function toModelOptions(models: PricedModel[] | undefined): ModelOption[] {
  return (models ?? []).map((m) =>
    m.pricing || m.contextLength ? { value: m.id, label: modelLabel(m) } : m.id,
  );
}

/**
 * Keep the current model selectable even when the live list doesn't have it (another
 * provider's default, a retired model, or an empty list): it goes first. An empty
 * `current` (no model picked yet) adds nothing.
 */
export function withCurrentModel(options: ModelOption[], current: string): ModelOption[] {
  if (!current || options.some((o) => (typeof o === "string" ? o : o.value) === current)) return options;
  return [current, ...options];
}
