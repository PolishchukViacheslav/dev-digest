/* TraceSection — collapsible titled section used throughout the trace tab. */
"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import { s } from "@/components/RunTraceDrawer/styles";

export function TraceSection({
  icon,
  title,
  right,
  children,
  defaultOpen = true,
}: {
  icon: "Settings" | "Gauge" | "FileText" | "Wrench" | "Code" | "AlertOctagon" | "Cpu" | "Shield" | "EyeOff";
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const bodyId = React.useId();
  const I = Icon[icon];
  return (
    <div style={s.section}>
      {/* `right` holds only static badges, so the whole header can be one button. */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        style={s.sectionHead}
      >
        <I aria-hidden="true" size={15} style={s.sectionIcon} />
        <span style={s.sectionTitle}>{title}</span>
        {right}
        <Icon.ChevronDown aria-hidden="true" size={15} style={s.chevron(open)} />
      </button>
      {open && (
        <div id={bodyId} style={s.sectionBody}>
          {children}
        </div>
      )}
    </div>
  );
}
