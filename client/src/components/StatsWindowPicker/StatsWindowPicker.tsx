/* StatsWindowPicker — the period button of Agent Performance and the agent Stats tab: 1 / 7 / 30 / 90
   days or a custom From–To range, the active choice checked and named on the button. The panel is a
   fixed-position popover mounted only while open (a card with `overflow: hidden` cannot clip it);
   Escape closes it and returns focus to the button. `open` may be controlled so an empty state can
   open the custom form. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { STATS_WINDOW_PRESETS } from "@devdigest/shared";
import { Button, Icon } from "@devdigest/ui";
import { useWindowText } from "../StatsWindowCaption/useWindowText";
import {
  type StatsWindowParam,
  sameWindow,
  shiftDay,
  todayUtc,
  validateCustomRange,
} from "@/lib/statsWindow";
import { type PanelPosition, panelPosition } from "./helpers";
import { s } from "./styles";

export interface StatsWindowPickerProps {
  window: StatsWindowParam;
  /** A valid window was chosen (a preset, or Apply on a valid range). */
  onApply: (next: StatsWindowParam) => void;
  /** Controlled open state; leave undefined for an uncontrolled picker. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Which view the panel opens on. */
  initialView?: "presets" | "custom";
}

export function StatsWindowPicker({
  window: active,
  onApply,
  open: openProp,
  onOpenChange,
  initialView = "presets",
}: StatsWindowPickerProps) {
  const t = useTranslations("agentPerformance.window");
  const { pickerText } = useWindowText();
  const [openState, setOpenState] = React.useState(false);
  const open = openProp ?? openState;
  const [view, setView] = React.useState<"presets" | "custom">(initialView);
  const [position, setPosition] = React.useState<PanelPosition | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();

  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const closeAndRefocus = React.useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, [setOpen]);

  // Each opening starts on the requested view, with the panel placed next to the button.
  React.useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    setView(initialView);
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setPosition(panelPosition(rect, { width: window.innerWidth }));
  }, [open, initialView]);

  // While open: Escape, an outside press and a resize close the panel.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAndRefocus();
    };
    const onPress = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPress);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPress);
      window.removeEventListener("resize", onResize);
    };
  }, [open, closeAndRefocus, setOpen]);

  React.useEffect(() => {
    if (position) panelRef.current?.focus();
  }, [position]);

  const apply = (next: StatsWindowParam) => {
    setOpen(false);
    if (!sameWindow(next, active)) onApply(next);
  };

  return (
    <div ref={rootRef} style={s.root}>
      <Button
        ref={triggerRef}
        kind="ghost"
        size="sm"
        icon="Calendar"
        iconRight="ChevronDown"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t("button", { label: pickerText(active) })}
        onClick={() => setOpen(!open)}
      >
        {pickerText(active)}
      </Button>
      {open && position && (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label={t("button", { label: pickerText(active) })}
          tabIndex={-1}
          style={s.panel(position)}
        >
          {view === "presets" ? (
            <div role="menu">
              {STATS_WINDOW_PRESETS.map((days) => {
                const checked = "days" in active && active.days === days;
                return (
                  <button
                    key={days}
                    type="button"
                    role="menuitemradio"
                    aria-checked={checked}
                    style={s.option(checked)}
                    onClick={() => apply({ days })}
                  >
                    {t("preset", { days })}
                    {checked && <Icon.Check size={14} />}
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={"from" in active}
                style={s.option("from" in active)}
                onClick={() => setView("custom")}
              >
                {t("custom")}
                {"from" in active && <Icon.Check size={14} />}
              </button>
            </div>
          ) : (
            <CustomRangeForm active={active} onApply={apply} onCancel={closeAndRefocus} />
          )}
        </div>
      )}
    </div>
  );
}

/** The From / To form: the broken rule is named next to the fields and Apply stays disabled. */
function CustomRangeForm({
  active,
  onApply,
  onCancel,
}: {
  active: StatsWindowParam;
  onApply: (next: StatsWindowParam) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("agentPerformance.window");
  const today = todayUtc();
  const [from, setFrom] = React.useState("from" in active ? active.from : shiftDay(today, 1 - active.days));
  const [to, setTo] = React.useState("to" in active ? active.to : today);
  const ruleId = React.useId();
  const fromRef = React.useRef<HTMLInputElement>(null);
  const problem = validateCustomRange(from, to, today);

  React.useEffect(() => {
    fromRef.current?.focus();
  }, []);

  return (
    <form
      style={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (problem == null) onApply({ from, to });
      }}
    >
      <label style={s.field}>
        {t("from")}
        <input
          ref={fromRef}
          type="date"
          value={from}
          max={today}
          style={s.input}
          aria-invalid={problem != null}
          aria-describedby={problem ? ruleId : undefined}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label style={s.field}>
        {t("to")}
        <input
          type="date"
          value={to}
          max={today}
          style={s.input}
          aria-invalid={problem != null}
          aria-describedby={problem ? ruleId : undefined}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <p id={ruleId} style={s.rule} aria-live="polite">
        {problem ? t(`invalid.${problem}`) : ""}
      </p>
      <div style={s.actions}>
        <Button kind="tertiary" size="sm" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button kind="primary" size="sm" type="submit" disabled={problem != null}>
          {t("apply")}
        </Button>
      </div>
    </form>
  );
}
