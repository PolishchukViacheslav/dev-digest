"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection } from "@devdigest/shared";
import { DocMarkdown } from "@/components/DocMarkdown/DocMarkdown";
import { MermaidDiagram } from "@/components/mermaid-diagram/MermaidDiagram";
import { SectionCard } from "./SectionCard";
import { s } from "./styles";

/** Model-written markdown (rendered inert by DocMarkdown) and the diagram; invalid diagram source shows as code. */
export function ArchitectureSection({ section }: { section: OnboardingSection | undefined }) {
  const t = useTranslations("onboarding");
  const body = section?.body.trim() ?? "";
  const diagram = section?.diagram?.trim() ?? "";
  return (
    <SectionCard kind="architecture">
      {body === "" && diagram === "" && <p style={s.note}>{t("empty.architecture")}</p>}
      {body !== "" && <DocMarkdown>{body}</DocMarkdown>}
      {diagram !== "" && (
        <MermaidDiagram
          chart={diagram}
          fallback={
            <figure style={{ margin: 0 }}>
              <figcaption className="dd-sr-only">{t("diagramSource")}</figcaption>
              <pre style={s.code}>
                <code>{diagram}</code>
              </pre>
            </figure>
          }
        />
      )}
    </SectionCard>
  );
}
