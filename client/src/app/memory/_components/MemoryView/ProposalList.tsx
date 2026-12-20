"use client";

import { useTranslations } from "next-intl";
import type { CuratorProposal, MemoryEntry } from "@devdigest/shared";
import { Checkbox } from "@devdigest/ui";
import { useGetMemoryList } from "@/lib/hooks/useGetMemoryList";
import { CURATOR_LOOKUP_FILTERS } from "./constants";
import { groupProposals, provenanceChips } from "./helpers";
import { s } from "./styles";

const EXCERPT_CHARS = 160;

type ProposalListProps = {
  proposals: CuratorProposal[];
  selected: ReadonlySet<string>;
  /** Conflict proposal id → the entry id chosen for archiving. */
  sides: Readonly<Record<string, string>>;
  onToggle: (proposalId: string, on: boolean) => void;
  onPickSide: (proposalId: string, entryId: string) => void;
};

/** The report grouped by reason. Entries are named from the workspace's list: the report itself carries ids and provenance. */
export function ProposalList({ proposals, selected, sides, onToggle, onPickSide }: ProposalListProps) {
  const t = useTranslations("memory");
  const { data } = useGetMemoryList(CURATOR_LOOKUP_FILTERS);
  const byId = new Map((data?.entries ?? []).map((e) => [e.id, e]));

  return (
    <>
      {groupProposals(proposals).map(({ reason, items }) => (
        <div key={reason} style={s.curatorGroup}>
          <h3 style={s.curatorGroupLabel}>{t(`curator.groups.${reason}`)}</h3>
          <ul style={s.proposals}>
            {items.map((p) => (
              <li key={p.id} style={s.proposal}>
                <div style={s.proposalHead}>
                  <Checkbox
                    checked={selected.has(p.id)}
                    onChange={(on) => onToggle(p.id, on)}
                    label={p.action === "merge" ? t("curator.proposal.merge") : t("curator.proposal.archive")}
                  />
                  {p.similarity !== undefined && (
                    <span style={s.count}>{t("curator.proposal.similarity", { pct: Math.round(p.similarity * 100) })}</span>
                  )}
                </div>

                {p.reason === "conflict" ? (
                  <fieldset style={s.proposalEntries}>
                    <legend style={s.proposalLegend}>{t("curator.proposal.pickSide")}</legend>
                    {p.entry_ids.map((id) => (
                      <label key={id} style={s.radioRow}>
                        <input
                          type="radio"
                          name={`side-${p.id}`}
                          checked={sides[p.id] === id}
                          onChange={() => onPickSide(p.id, id)}
                        />
                        <EntryLine entry={byId.get(id)} />
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <ul style={s.proposals}>
                    {p.entry_ids.map((id) => (
                      <li key={id} style={s.proposalEntry}>
                        <EntryLine entry={byId.get(id)} />
                      </li>
                    ))}
                  </ul>
                )}

                {p.action === "merge" && p.merged_content && (
                  <div style={s.merged}>
                    <strong>{t("curator.proposal.mergedContent")}</strong>
                    <div>{p.merged_content}</div>
                  </div>
                )}

                <ul style={s.provenance} aria-label={t("curator.proposal.involved")}>
                  {provenanceChips(p.sources).map((chip) => (
                    <li key={chip.key} className="mono" style={s.prChip}>
                      {t("detail.prLabel", { pr: chip.pr })}
                      {chip.decision ? ` · ${t(`detail.decision.${chip.decision}`)}` : ""}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** "kind: first characters of the content (decision)" — plain text, never markup. */
function EntryLine({ entry }: { entry: MemoryEntry | undefined }) {
  const t = useTranslations("memory");
  if (!entry) return <span>{t("curator.proposal.entryMissing")}</span>;
  const text = entry.content.length > EXCERPT_CHARS ? `${entry.content.slice(0, EXCERPT_CHARS)}…` : entry.content;
  const decision = entry.sources.find((src) => src.decision)?.decision;
  return (
    <span>
      {t(`kind.${entry.kind}`)}: {text}
      {decision ? ` (${t(`detail.decision.${decision}`)})` : ""}
    </span>
  );
}
