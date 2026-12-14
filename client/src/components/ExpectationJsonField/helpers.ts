import { EvalExpectation, type EvalExpectationDraft } from "@devdigest/shared";

export type ExpectationParse =
  | { ok: true; value: EvalExpectation }
  | { ok: false; reason: "syntax" }
  | { ok: false; reason: "shape"; path: string; message: string };

/** Pretty JSON text of an expectation, the textarea's starting value. */
export function formatExpectation(expectation: EvalExpectation | EvalExpectationDraft): string {
  return JSON.stringify(expectation, null, 2);
}

/** Parse the textarea: JSON syntax first, then the strict expectation shape (first issue only). */
export function parseExpectationJson(text: string): ExpectationParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "syntax" };
  }
  const parsed = EvalExpectation.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, reason: "shape", path: issue?.path.join(".") ?? "", message: issue?.message ?? "" };
}
