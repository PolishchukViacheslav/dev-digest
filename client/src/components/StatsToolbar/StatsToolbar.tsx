/* StatsToolbar — caption · Sync CI · period picker, the same strip on Agent Performance and on an
   agent's Stats tab. The caption waits for the server's echoed window. */
"use client";

import type { StatsWindow } from "@devdigest/shared";
import type { StatsWindowParam } from "@/lib/statsWindow";
import { StatsWindowCaption } from "../StatsWindowCaption/StatsWindowCaption";
import { StatsWindowPicker } from "../StatsWindowPicker/StatsWindowPicker";
import { SyncCiButton } from "../SyncCiButton/SyncCiButton";
import { s } from "./styles";

export interface StatsToolbarProps {
  /** The window in the URL (what the picker shows and applies). */
  param: StatsWindowParam;
  onApply: (next: StatsWindowParam) => void;
  /** The window the server resolved; undefined while loading or on error (no caption then). */
  window: StatsWindow | undefined;
  dataSince: string | null | undefined;
  pickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
  pickerInitialView?: "presets" | "custom";
}

export function StatsToolbar({
  param,
  onApply,
  window,
  dataSince,
  pickerOpen,
  onPickerOpenChange,
  pickerInitialView,
}: StatsToolbarProps) {
  return (
    <div style={s.root}>
      {window && <StatsWindowCaption window={window} dataSince={dataSince ?? null} />}
      <SyncCiButton />
      <StatsWindowPicker
        window={param}
        onApply={onApply}
        open={pickerOpen}
        onOpenChange={onPickerOpenChange}
        initialView={pickerInitialView}
      />
    </div>
  );
}
