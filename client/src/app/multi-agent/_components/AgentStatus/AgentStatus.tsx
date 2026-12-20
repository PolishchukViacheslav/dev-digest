/* AgentStatus — the status of one agent run as an icon plus text (running, done, failed, cancelled).
   Never colour alone: the word is always there. Shared by the Columns and Tabs views. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { STATUS_COLOR } from "./constants";
import { s } from "./styles";

export function AgentStatus({ status }: { status: AgentColumn["status"] }) {
  const t = useTranslations("runs.column.status");
  const color = STATUS_COLOR[status];
  return (
    <span style={s.root(color)}>
      {status === "running" && <Icon.RefreshCw aria-hidden="true" size={12} style={s.spin} />}
      {status === "done" && <Icon.Check aria-hidden="true" size={12} />}
      {status === "failed" && <Icon.AlertTriangle aria-hidden="true" size={12} />}
      {status === "cancelled" && <Icon.X aria-hidden="true" size={12} />}
      {t(status)}
    </span>
  );
}
