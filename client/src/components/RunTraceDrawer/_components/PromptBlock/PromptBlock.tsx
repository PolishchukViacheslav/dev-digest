/* PromptBlock — one labelled, collapsible prompt segment with copy + fullscreen
   actions; fullscreen opens PromptModalBody in a Modal. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal } from "@devdigest/ui";
import { estimateTokens } from "@/lib/tokenEstimate";
import { PROMPT_COPIED_MS } from "@/components/RunTraceDrawer/constants";
import { s } from "@/components/RunTraceDrawer/styles";
import { useCopyToClipboard } from "@/components/RunTraceDrawer/useCopyToClipboard";
import { PromptModalBody } from "@/components/RunTraceDrawer/_components/PromptModalBody/PromptModalBody";

const miniBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 4,
  borderRadius: 5,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  color: "var(--text-muted)",
  cursor: "pointer",
};

export function PromptBlock({
  label,
  text,
  color,
  tokens,
}: {
  label: string;
  text: string;
  color: string;
  /** Tokens recorded by the server for this block; absent (legacy trace) → estimated from the text. */
  tokens?: number;
}) {
  const t = useTranslations("runs");
  const [open, setOpen] = React.useState(false);
  const [full, setFull] = React.useState(false);
  const preId = React.useId();
  const { copied, copy: copyText } = useCopyToClipboard(PROMPT_COPIED_MS);
  const copy = () => void copyText(text || "");
  return (
    <div style={s.promptRow}>
      {/* The label button is stretched over the header (.dd-stretch): a click anywhere on it,
          the "expand" hint included, toggles the block; copy and fullscreen sit above it. */}
      <div style={s.promptHead}>
        <button
          type="button"
          className="dd-stretch"
          aria-expanded={open}
          aria-controls={preId}
          onClick={() => setOpen((o) => !o)}
          style={s.promptToggleBtn}
        >
          <span style={s.promptDot(color)} />
          <span style={s.promptLabel}>{label}</span>
        </button>
        <span style={s.promptHint}>{t("trace.prompt.tokens", { count: tokens ?? estimateTokens(text) })}</span>
        <span style={s.promptActions}>
          <button
            type="button"
            title={t("trace.prompt.copy")}
            aria-label={t("trace.prompt.copy")}
            onClick={copy}
            style={miniBtnStyle}
          >
            {copied ? <Icon.Check size={12} /> : <Icon.Copy size={12} />}
          </button>
          <button
            type="button"
            title={t("trace.prompt.fullscreen")}
            aria-label={t("trace.prompt.fullscreen")}
            onClick={() => setFull(true)}
            style={miniBtnStyle}
          >
            <Icon.ExternalLink size={12} />
          </button>
        </span>
        {/* Visual hint only: the button's aria-expanded already tells assistive tech. */}
        <span aria-hidden="true" style={s.promptHint}>
          {open ? t("trace.collapse") : t("trace.expand")}
        </span>
      </div>
      {open && (
        <pre id={preId} className="mono" style={s.promptPre}>
          {text || "—"}
        </pre>
      )}
      {full && (
        <Modal
          width={1200}
          title={label}
          onClose={() => setFull(false)}
          footer={
            <Button kind="secondary" size="sm" icon={copied ? "Check" : "Copy"} onClick={copy}>
              {copied ? t("drawer.copied") : t("trace.prompt.copy")}
            </Button>
          }
        >
          <PromptModalBody text={text} />
        </Modal>
      )}
    </div>
  );
}
