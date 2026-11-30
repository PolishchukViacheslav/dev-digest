/* FindingsPanel — severity counters/filter + hide-low-confidence + j/k navigation
   + FindingCard list, wiring the accept/dismiss action hook (A2). Keyboard shortcuts
   work while focus is inside the panel (click a card or the toolbar, or Tab in). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Toggle, EmptyState } from "@devdigest/ui";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/githubUrls";
import { useFindingAction } from "@/lib/hooks/useFindingAction";
import { useGetPullDetail } from "@/lib/hooks/useGetPullDetail";
import { useActiveRepo } from "@/lib/repoContext";
import { confidentFindings, countBySeverity, visibleFindings } from "../../../helpers";
import { FindingCard } from "../FindingCard/FindingCard";
import { SeverityCounters } from "./_components/SeverityCounters/SeverityCounters";
import { KEY_TO_ACTION } from "./constants";
import { findCardElement, findingIdOf, isActionKey, shouldIgnoreShortcut } from "./helpers";
import { s } from "./styles";

export function FindingsPanel({ findings, prId }: { findings: FindingRecord[]; prId: string }) {
  const t = useTranslations("prReview");
  const action = useFindingAction();
  // A finding's file:line links to GitHub at the PR's head commit, once the repo's owner/name and
  // the PR (same cached query as the page) are known.
  const { activeRepo } = useActiveRepo();
  const { data: pr } = useGetPullDetail(prId);
  const repoFullName = activeRepo?.full_name;
  const headSha = pr?.head_sha;
  const panelRef = React.useRef<HTMLFieldSetElement>(null);
  const [hideLow, setHideLow] = React.useState(false);
  const [severity, setSeverity] = React.useState<Severity | null>(null);
  // The finding the user picked (j/k or a click). Nothing is picked at first, so a/d
  // can't act on a card the user never chose.
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const hideLowLabelId = React.useId();

  // Counts follow "hide low confidence" but not the severity filter itself, so each
  // pill's number always equals the cards you get by clicking it. Derived from props
  // (never stored), so they stay in sync when accept/dismiss refetches the reviews.
  const counts = React.useMemo(
    () => countBySeverity(confidentFindings(findings, hideLow)),
    [findings, hideLow],
  );
  const shown = React.useMemo(
    () => visibleFindings(findings, hideLow, severity),
    [findings, hideLow, severity],
  );
  // -1 when nothing is picked or a filter hid the picked finding.
  const focusIdx = shown.findIndex((f) => f.id === focusedId);

  const toggleSeverity = React.useCallback((sev: Severity) => {
    setSeverity((cur) => (cur === sev ? null : sev));
  }, []);

  const moveFocus = (idx: number) => {
    const next = shown[idx];
    if (!next) return;
    setFocusedId(next.id);
    const card = findCardElement(panelRef.current, next.id);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest" });
  };

  // j/k move between findings, a/d accept/dismiss the picked one. The handler sits on
  // this panel (not on window), so only the panel holding keyboard focus reacts: with
  // several runs expanded, one key press touches one finding.
  const onKeyDown = (e: React.KeyboardEvent<HTMLFieldSetElement>) => {
    if (shouldIgnoreShortcut(e)) return;
    if (e.key === "j" || e.key === "k") {
      e.preventDefault();
      if (focusIdx < 0) moveFocus(0);
      else moveFocus(e.key === "j" ? Math.min(focusIdx + 1, shown.length - 1) : Math.max(focusIdx - 1, 0));
      return;
    }
    const target = shown[focusIdx];
    if (!isActionKey(e.key) || !target || e.repeat || action.isPending) return;
    e.preventDefault();
    action.mutate({ findingId: target.id, action: KEY_TO_ACTION[e.key], prId });
  };

  return (
    <fieldset
      ref={panelRef}
      aria-label={t("panel.shortcutsLabel")}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Focus entering a card (a click on it, Tab onto its buttons, or j/k) picks that finding.
      onFocus={(e) => {
        const id = findingIdOf(e.target);
        if (id) setFocusedId(id);
      }}
      style={s.panel}
    >
      <div style={s.toolbar}>
        <SeverityCounters counts={counts} active={severity} onToggle={toggleSeverity} />
        <div style={s.toggleGroup}>
          {/* Named via aria-labelledby, not a <label>: a click on the text focuses the panel (for
              the j/k shortcuts) without flipping the switch. */}
          <span id={hideLowLabelId}>{t("panel.hideLowConfidence")}</span>
          <Toggle on={hideLow} onChange={setHideLow} size={16} aria-labelledby={hideLowLabelId} />
        </div>
      </div>

      <div style={s.list}>
        {shown.length === 0 ? (
          <EmptyState icon="Filter" title={t("panel.noMatchTitle")} body={t("panel.noMatchBody")} />
        ) : (
          shown.map((f, i) => (
            <FindingCard
              key={f.id}
              f={f}
              focused={i === focusIdx}
              defaultExpanded={i === 0}
              pending={action.isPending}
              fileHref={
                repoFullName && headSha
                  ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line)
                  : undefined
              }
              onAction={(act) => action.mutate({ findingId: f.id, action: act, prId })}
            />
          ))
        )}
      </div>
    </fieldset>
  );
}
