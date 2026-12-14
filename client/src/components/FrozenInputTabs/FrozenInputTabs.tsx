/* FrozenInputTabs — read-only view of a case's frozen input: Diff, Files, PR meta.
   Every value is untrusted text and renders as plain text only. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { EvalFrozenInput } from "@devdigest/shared";
import { s } from "./styles";

const TAB_KEYS = ["diff", "files", "prMeta"] as const;
type TabKey = (typeof TAB_KEYS)[number];

export function FrozenInputTabs({ input }: { input: EvalFrozenInput }) {
  const t = useTranslations("eval.preview");
  const [tab, setTab] = useState<TabKey>("diff");
  const tabs = TAB_KEYS.map((key) => ({ key, label: t(`tabs.${key}`) }));

  return (
    <div>
      <Tabs tabs={tabs} value={tab} onChange={(k) => setTab(k as TabKey)} pad="0" />
      <div style={s.body}>
        {tab === "diff" && (
          <pre className="mono" style={s.pre}>
            {input.diff}
          </pre>
        )}
        {tab === "files" && (
          <ul style={s.list} className="mono">
            {input.files.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        {tab === "prMeta" && (
          <div>
            <p style={s.label}>{t("prTitle")}</p>
            <p style={s.text}>{input.pr.title}</p>
            <p style={s.label}>{t("prDescription")}</p>
            <p style={s.text}>{input.pr.description || t("noDescription")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
