"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { FileLineLink } from "./FileLineLink";
import { parseFileRef } from "./helpers";
import { s } from "./styles";

interface RiskAreasProps {
  prId: string;
  risks: Risk[];
}

export function RiskAreas({ prId, risks }: RiskAreasProps) {
  const t = useTranslations("brief");
  return (
    <div>
      <h4 style={s.blockTitle}>{t("block.risks")}</h4>
      {risks.length === 0 ? (
        <span style={s.missing}>{t("noRisks")}</span>
      ) : (
        <ul style={s.list}>
          {risks.map((risk) => (
            <RiskRow key={`${risk.kind}-${risk.title}`} prId={prId} risk={risk} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RiskRow({ prId, risk }: { prId: string; risk: Risk }) {
  const t = useTranslations("brief");
  const [open, setOpen] = useState(false);
  const refs = risk.file_refs.map(parseFileRef);
  return (
    <li style={s.riskRow}>
      <div style={s.riskHead}>
        <Icon.AlertTriangle aria-hidden="true" size={15} style={s.severityIcon[risk.severity]} />
        <button
          type="button"
          style={s.riskToggle}
          aria-expanded={open}
          aria-label={t("risk.toggle", { title: risk.title })}
          onClick={() => setOpen((v) => !v)}
        >
          <span style={s.riskTitle}>{risk.title}</span>
          {open ? <Icon.ChevronDown aria-hidden="true" size={14} /> : <Icon.ChevronRight aria-hidden="true" size={14} />}
        </button>
      </div>
      {refs.length > 0 && (
        <div style={s.refs}>
          {refs.map((ref) => (
            <FileLineLink key={`${ref.file}:${ref.line}`} prId={prId} file={ref.file} line={ref.line} />
          ))}
        </div>
      )}
      {open && (
        <div style={s.riskBody}>
          <div style={s.severityLine}>{t("risk.severity", { severity: t(`risk.level.${risk.severity}`) })}</div>
          <p style={s.explanation}>{risk.explanation}</p>
        </div>
      )}
    </li>
  );
}
