/* AgentPicker — "Run Review" button with a "Pick agents to run" panel (design: RunReviewDropdown in
   components2.jsx). Shared by the PR page header, the dashboard PR rows and the Agent Editor header.
   The stock Dropdown closes on every item click, so the panel is bespoke: a fixed-position popover
   next to the trigger (not clipped by a table card), closed by Escape (focus returns to the trigger),
   an outside click, a scroll outside it or a resize. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, type ButtonProps } from "@devdigest/ui";
import { AgentPickerPanel } from "./AgentPickerPanel";
import { panelPosition, type PanelPosition } from "./helpers";
import { s } from "./styles";

export interface AgentPickerProps {
  /** The run button was activated with these agents checked (always at least one). */
  onConfirm: (agentIds: string[]) => void;
  kind?: ButtonProps["kind"];
  size?: ButtonProps["size"];
  /** A run is being started: the trigger shows "Running…" and the panel button spins. */
  pending?: boolean;
  /** PR is already merged/closed: dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Trigger text; defaults to "Run Review". */
  triggerLabel?: string;
  /** Extra trigger styles (the dashboard row dims it). */
  triggerStyle?: React.CSSProperties;
}

export function AgentPicker({
  onConfirm,
  kind = "primary",
  size = "sm",
  pending = false,
  warnMerged = false,
  triggerLabel,
  triggerStyle,
}: AgentPickerProps) {
  const t = useTranslations("prReview");
  const [position, setPosition] = React.useState<PanelPosition | null>(null);
  const open = position != null;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();

  const close = React.useCallback(() => setPosition(null), []);
  const closeAndRefocus = React.useCallback(() => {
    setPosition(null);
    triggerRef.current?.focus();
  }, []);

  const toggle = () => {
    if (open) return close();
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition(panelPosition(rect, { width: window.innerWidth, height: window.innerHeight }));
  };

  // While open: Escape, an outside press, a scroll elsewhere and a resize close the panel.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAndRefocus();
    };
    const onPress = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && panelRef.current?.contains(e.target))) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPress);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPress);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close, closeAndRefocus]);

  return (
    // Above a stretched row link (z-index 1); above neighbouring rows' pickers while open.
    <div ref={rootRef} style={{ ...s.root, position: "relative", zIndex: open ? 60 : 2 }}>
      <Button
        ref={triggerRef}
        kind={kind}
        size={size}
        icon="Sparkles"
        iconRight="ChevronDown"
        loading={pending}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        style={{ ...(warnMerged ? { opacity: 0.6 } : undefined), ...triggerStyle }}
        onClick={toggle}
      >
        {pending ? t("runReview.running") : (triggerLabel ?? t("runReview.runReview"))}
      </Button>
      {position && (
        <AgentPickerPanel
          id={panelId}
          panelRef={panelRef}
          position={position}
          pending={pending}
          warnMerged={warnMerged}
          onConfirm={(ids) => {
            close();
            onConfirm(ids);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
