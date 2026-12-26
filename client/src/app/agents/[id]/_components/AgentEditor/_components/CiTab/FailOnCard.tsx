"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import { useUpdateCiFailOn } from "@/lib/hooks/useUpdateCiFailOn";
import { FAIL_ON_OPTIONS } from "./constants";
import { s } from "./styles";

/** "Fail CI on": a segmented control bound to the agent's `ci_fail_on`, saved at once (CI-AC23).
 *  `any` (only settable in Config) selects no segment and shows a note (decision Q19). */
export function FailOnCard({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab.failOn");
  const update = useUpdateCiFailOn();
  const id = React.useId();
  // While the save runs, show the chosen value; afterwards the saved agent carries it.
  const value = update.isPending ? update.variables.ciFailOn : agent.ci_fail_on;

  return (
    <div style={s.failOn}>
      <div style={s.failOnText}>
        <div id={`${id}-title`} style={s.failOnTitle}>
          {t("title")}
        </div>
        <p id={`${id}-help`} style={s.failOnHelp}>
          {t("help")}
        </p>
        {value === "any" && <p style={s.failOnNote}>{t("anyNote")}</p>}
      </div>
      <fieldset aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`} style={s.segmented}>
        {FAIL_ON_OPTIONS.map((option) => {
          const on = value === option;
          return (
            <label
              key={option}
              className="dd-field"
              style={on ? { ...s.segment, ...s.segmentOn } : s.segment}
            >
              <input
                type="radio"
                className="dd-sr-only"
                name={`${id}-fail-on`}
                value={option}
                checked={on}
                onChange={() => update.mutate({ agentId: agent.id, ciFailOn: option })}
              />
              {t(`options.${option}`)}
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}
