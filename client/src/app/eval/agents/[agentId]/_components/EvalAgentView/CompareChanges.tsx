"use client";

import { useTranslations } from "next-intl";
import type { EvalRunComparison } from "@devdigest/shared";
import { s } from "./styles";

type Group = { title: string; items: string[] };

function configLines(c: EvalRunComparison): { key: string; id: string; values: Record<string, string | number> }[] {
  const cfg = c.config_diff;
  const pair = (id: string, v: [string, string] | null) =>
    v ? [{ key: `${id}:${v[0]}:${v[1]}`, id, values: { from: v[0], to: v[1] } }] : [];
  return [
    ...pair("providerChange", cfg.provider),
    ...pair("modelChange", cfg.model),
    ...pair("strategyChange", cfg.strategy),
    ...cfg.skills.added.map((name) => ({ key: `a:${name}`, id: "skillAdded", values: { name } })),
    ...cfg.skills.removed.map((name) => ({ key: `r:${name}`, id: "skillRemoved", values: { name } })),
    ...cfg.skills.version_changed.map((v) => ({
      key: `v:${v.name}`,
      id: "skillVersion",
      values: { name: v.name, from: v.base, to: v.head },
    })),
  ];
}

/** Warning for runs on different datasets or configs: case, config and outcome changes. */
export function CompareChanges({ comparison }: { comparison: EvalRunComparison }) {
  const t = useTranslations("eval.compare");
  const to = useTranslations("eval.common.outcome");
  const d = comparison.dataset_diff;
  const groups: Group[] = [
    { title: t("datasetAdded"), items: d.added },
    { title: t("datasetRemoved"), items: d.removed },
    { title: t("datasetChanged"), items: d.changed },
  ].filter((g) => g.items.length > 0);
  const config = configLines(comparison);
  const transitions = comparison.transitions;
  if (comparison.same_dataset && config.length === 0) return null;

  return (
    <section role="alert" aria-label={t("warningTitle")} style={s.warning}>
      <strong>
        <span aria-hidden="true">⚠ </span>
        {t("warningTitle")}
      </strong>
      {groups.map((g) => (
        <div key={g.title}>
          <div style={s.muted}>{g.title}</div>
          <ul style={s.list}>
            {g.items.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      ))}
      {config.length > 0 && (
        <div>
          <div style={s.muted}>{t("configChanges")}</div>
          <ul style={s.list}>
            {config.map((c) => (
              <li key={c.key}>{t(c.id as "providerChange", c.values)}</li>
            ))}
          </ul>
        </div>
      )}
      {transitions.length > 0 && (
        <div>
          <div style={s.muted}>{t("transitionsTitle")}</div>
          <ul style={s.list}>
            {transitions.map((x) => (
              <li key={x.case_id}>{t("transition", { name: x.case_name, from: to(x.base), to: to(x.head) })}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
