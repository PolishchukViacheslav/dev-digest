"use client";

import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { PrBriefSection } from "../PrBriefSection/PrBriefSection";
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
      <PrBriefSection
        prId={prId}
        repoId={repoId}
        repoFullName={repoFullName}
        onPrRefresh={onPrRefresh}
      />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overview.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
