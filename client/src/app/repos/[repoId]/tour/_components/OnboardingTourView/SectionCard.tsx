"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { OnboardingSection } from "@devdigest/shared";
import { sectionAnchor } from "./helpers";
import { s } from "./styles";

interface SectionCardProps {
  kind: OnboardingSection["kind"];
  children: ReactNode;
}

/** A collapsible tour section: the title is the toggle, the body is dropped while collapsed. */
export function SectionCard({ kind, children }: SectionCardProps) {
  const t = useTranslations("onboarding");
  const [open, setOpen] = useState(true);
  const id = sectionAnchor(kind);
  return (
    <section id={id} style={s.card} aria-labelledby={`${id}-title`}>
      <h2 style={s.cardHead}>
        <button
          type="button"
          id={`${id}-title`}
          style={s.toggle}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{t(`section.${kind}`)}</span>
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
      </h2>
      {open && (
        <div id={`${id}-body`} style={s.cardBody}>
          {children}
        </div>
      )}
    </section>
  );
}
