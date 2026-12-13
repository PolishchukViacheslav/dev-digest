"use client";

import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { BlastRadiusCard } from "../BlastRadiusCard/BlastRadiusCard";
import { IntentCard } from "../IntentCard/IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string;
  repoId: string;
  repoFullName: string | null;
  prBody: string | null | undefined;
  onPrRefresh: () => void;
}

export function OverviewTab({ prId, repoId, repoFullName, prBody, onPrRefresh }: OverviewTabProps) {
  const t = useTranslations("prReview");
  return (
    <div style={s.column}>
      <IntentCard prId={prId} onDerived={onPrRefresh} />
      <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overview.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
