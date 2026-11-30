"use client";

import { Icon } from "@devdigest/ui";
import type { PrCommit } from "@devdigest/shared";
import { useFormatTimestamp } from "@/lib/hooks/useFormatTimestamp";
import { shortSha } from "../../helpers";
import { s } from "./styles";

/** A commit in the PR timeline: a marker between the runs, not an action. */
export function CommitRow({ commit }: { commit: PrCommit }) {
  const formatTimestamp = useFormatTimestamp();
  return (
    <div style={s.commitRow}>
      <Icon.GitCommit size={15} style={s.commitIcon} />
      <span className="mono" style={s.commitSha}>
        {shortSha(commit.sha)}
      </span>
      <span style={s.commitMessage} title={commit.message}>
        {commit.message.split("\n")[0]}
      </span>
      <span style={s.commitMeta}>{commit.author}</span>
      {commit.committed_at && (
        <span style={s.commitMeta}>{formatTimestamp(commit.committed_at, "time")}</span>
      )}
    </div>
  );
}
