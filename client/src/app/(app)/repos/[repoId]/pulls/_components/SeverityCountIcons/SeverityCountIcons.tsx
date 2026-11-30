/* SeverityCountIcons — one coloured "icon + count" per severity (e.g. ⓘ1 ⚠4): the trigger content of
   the findings popovers in the PR list (PRFindings) and the PR timeline (RunFindingsPopover).
   Decorative: the trigger carries the spoken label (useSeverityCountsLabel). */
"use client";

import { Icon, SEV } from "@devdigest/ui";
import type { SeverityCount } from "./useSeverityCountsLabel";
import { s } from "./styles";

export function SeverityCountIcons({ levels }: { levels: SeverityCount[] }) {
  return levels.map(({ sev, count }) => {
    const I = Icon[SEV[sev].icon];
    return (
      <span key={sev} style={s.count(SEV[sev].c)}>
        <I aria-hidden="true" size={13} />
        <span className="tnum">{count}</span>
      </span>
    );
  });
}
