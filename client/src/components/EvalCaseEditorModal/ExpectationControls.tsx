/* ExpectationControls — type, file and line range of the expectation, kept in sync with its JSON text:
   a control rewrites the JSON, and the JSON drives the controls. Disabled while the text is not a JSON
   object. Shape errors (a cleared line, end < start) stay editable here; the JSON field names them. */
"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import { EvalExpectationType } from "@devdigest/shared";
import { parseJsonObject, patchExpectationText, toLineValue } from "./helpers";
import { s } from "./styles";

type ExpectationControlsProps = {
  text: string;
  /** Files of the case input; the current file is kept as an option even when the diff drops it. */
  files: string[];
  onTextChange: (text: string) => void;
};

export function ExpectationControls({ text, files, onTextChange }: ExpectationControlsProps) {
  const t = useTranslations("eval");
  const id = useId();
  const obj = parseJsonObject(text);
  const { type: rawType, file: rawFile, start_line: rawStart, end_line: rawEnd } = obj ?? {};
  const type = rawType === "must_not_flag" ? "must_not_flag" : "must_find";
  const file = typeof rawFile === "string" ? rawFile : "";
  const start = typeof rawStart === "number" ? rawStart : null;
  const end = typeof rawEnd === "number" ? rawEnd : null;

  const set = (patch: Record<string, unknown>) => onTextChange(patchExpectationText(text, patch));
  const fileValues = file && !files.includes(file) ? [file, ...files] : files;
  const fileOptions =
    fileValues.length > 0 ? fileValues : [{ value: "", label: t("editor.controls.noFile") }];

  function setStart(raw: string) {
    const next = toLineValue(raw);
    // Moving the start past the end drags the end along, so a one-line range stays valid.
    set(next !== null && end !== null && end < next ? { start_line: next, end_line: next } : { start_line: next });
  }

  return (
    <fieldset disabled={obj === null} style={s.controls}>
      <legend className="dd-sr-only">{t("editor.controls.legend")}</legend>
      <fieldset style={s.typeGroup}>
        <legend style={s.typeLegend}>{t("editor.controls.type")}</legend>
        <div style={s.segmented}>
          {EvalExpectationType.options.map((value) => (
            <label
              key={value}
              style={{
                ...s.radio,
                background: type === value ? "var(--accent-bg)" : "transparent",
                borderColor: type === value ? "var(--accent)" : "var(--border-strong)",
              }}
            >
              <input
                type="radio"
                name={`${id}-type`}
                value={value}
                checked={type === value}
                onChange={() => set({ type: value })}
              />
              {t(`common.expectationType.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div style={s.control}>
        <label htmlFor={`${id}-file`} style={s.controlLabel}>
          {t("editor.controls.file")}
        </label>
        <SelectInput id={`${id}-file`} value={file} onChange={(v) => set({ file: v })} options={fileOptions} />
      </div>
      <div style={s.control}>
        <label htmlFor={`${id}-start`} style={s.controlLabel}>
          {t("editor.controls.startLine")}
        </label>
        <LineInput id={`${id}-start`} value={start} onChange={setStart} />
      </div>
      <div style={s.control}>
        <label htmlFor={`${id}-end`} style={s.controlLabel}>
          {t("editor.controls.endLine")}
        </label>
        <LineInput id={`${id}-end`} value={end} onChange={(raw) => set({ end_line: toLineValue(raw) })} />
      </div>
    </fieldset>
  );
}

/** A line number field. Not the kit TextInput: its input keeps the browser's intrinsic width and overflows an
 *  88px column; this one shrinks to its cell. */
function LineInput({ id, value, onChange }: { id: string; value: number | null; onChange: (raw: string) => void }) {
  return (
    <div className="dd-field" style={s.lineBox}>
      <input
        id={id}
        type="number"
        min={1}
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(e.target.value)}
        style={s.lineInput}
      />
    </div>
  );
}
