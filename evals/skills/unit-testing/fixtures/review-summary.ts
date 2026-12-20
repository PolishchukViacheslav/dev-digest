import type { LLMProvider } from "./llm";

export interface Finding {
  file: string;
  line: number;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
}

export interface ReviewSummary {
  verdict: "approve" | "comment" | "request_changes";
  headline: string;
  highlights: string[];
  findingCount: number;
  generatedAt: string;
  model: string;
}

const VERDICTS = ["approve", "comment", "request_changes"] as const;

export async function summarizeReview(
  llm: LLMProvider,
  findings: Finding[],
  model = "claude-haiku-4-5",
): Promise<ReviewSummary> {
  const prompt = [
    'Summarize these review findings as JSON {"verdict","headline","highlights"}.',
    ...findings.map((f) => `- [${f.severity}] ${f.file}:${f.line} ${f.title}`),
  ].join("\n");
  const res = await llm.complete({ model, prompt });

  let parsed: { verdict?: unknown; headline?: unknown; highlights?: unknown };
  try {
    parsed = JSON.parse(res.text);
  } catch {
    throw new Error("LLM returned invalid JSON");
  }

  const verdict = VERDICTS.find((v) => v === parsed.verdict) ?? "comment";
  const blocking = findings.some((f) => f.severity === "high" || f.severity === "critical");
  const highlights = Array.isArray(parsed.highlights)
    ? parsed.highlights.filter((h): h is string => typeof h === "string").slice(0, 3)
    : [];

  return {
    verdict: blocking ? "request_changes" : verdict,
    headline: typeof parsed.headline === "string" ? parsed.headline : "",
    highlights,
    findingCount: findings.length,
    generatedAt: new Date().toISOString(),
    model: res.model,
  };
}
