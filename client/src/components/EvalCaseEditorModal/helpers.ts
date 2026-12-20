import type { EvalCaseLastResult, EvalCaseRun, EvalExpectation, EvalExpectationDraft } from "@devdigest/shared";
import {
  type EvalCaseRunView,
  outcomeFromLastResult,
  outcomeFromRun,
} from "@/components/EvalCaseRunBanner/helpers";
import { firstAddedLine } from "@/lib/evalDiff";

/** Starting expectation of a new case: valid JSON the controls can edit; Save waits for a file. */
export const NEW_CASE_EXPECTATION: EvalExpectationDraft = {
  type: "must_find",
  file: "",
  start_line: 1,
  end_line: 1,
  severity: null,
  category: null,
  title: null,
};

/** The JSON text as a plain object, or null when it is not JSON or not an object (controls disabled). */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Rewrites the expectation JSON with some fields changed; other keys keep their order and values. */
export function patchExpectationText(text: string, patch: Record<string, unknown>): string {
  const obj = parseJsonObject(text);
  return obj ? JSON.stringify({ ...obj, ...patch }, null, 2) : text;
}

/** "+ Finding skeleton": a must_find WARNING bug at the diff's first added line. */
export function skeletonText(diff: string): string {
  const { file, line } = firstAddedLine(diff);
  const skeleton: EvalExpectation = {
    type: "must_find",
    file,
    start_line: line,
    end_line: line,
    severity: "WARNING",
    category: "bug",
    title: "",
  };
  return JSON.stringify(skeleton, null, 2);
}

export function sameExpectation(a: EvalExpectation, b: EvalExpectation): boolean {
  return (
    a.type === b.type &&
    a.file === b.file &&
    a.start_line === b.start_line &&
    a.end_line === b.end_line &&
    a.severity === b.severity &&
    a.category === b.category &&
    a.title === b.title
  );
}

/** "" or a positive integer typed in a line input → the JSON value (null while empty). */
export function toLineValue(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

type MutationView = { status: "idle" | "pending" | "success" | "error"; error: unknown; data: EvalCaseRun | undefined };

/**
 * What the editor's banner shows: the run started last in this session (a draft run, or a run of the saved
 * case, which may also have been started from its row), else the saved case's last result.
 */
export function pickBannerView(input: {
  lastRun: "saved" | "draft" | null;
  draft: MutationView;
  saved: MutationView | undefined;
  lastResult: EvalCaseLastResult | null;
  expectation: EvalExpectation | null;
}): EvalCaseRunView | null {
  const fromMutation = (m: MutationView): EvalCaseRunView | null => {
    if (m.status === "pending") return { state: "running" };
    if (m.status === "error") return { state: "error", error: m.error };
    if (m.data) return { state: "result", outcome: outcomeFromRun(m.data) };
    return null;
  };
  if (input.lastRun === "draft") {
    const view = fromMutation(input.draft);
    if (view) return view;
  }
  const savedView = input.saved ? fromMutation(input.saved) : null;
  if (savedView) return savedView;
  if (input.lastResult && input.expectation) {
    return { state: "result", outcome: outcomeFromLastResult(input.lastResult, input.expectation) };
  }
  return null;
}
