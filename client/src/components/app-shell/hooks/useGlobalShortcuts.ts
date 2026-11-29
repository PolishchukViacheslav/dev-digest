"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { NAV, SETTINGS_ITEM, resolveHref } from "@devdigest/ui";
import { useActiveRepo } from "../../../lib/repo-context";
import { G_NAV_TIMEOUT_MS } from "../constants";
import { isTextInput } from "../helpers";

interface GlobalShortcutHandlers {
  onOpenPalette: () => void;
  onOpenHelp: () => void;
}

/**
 * Binds the global keyboard shortcuts: Cmd/Ctrl+K opens the command
 * palette, `?` opens shortcuts help, and `g`-then-key navigates to a section.
 *
 * The listener runs in the capture phase, so it sees a key before any page-level
 * shortcut. The key that completes a `g` chord is marked handled (`preventDefault`);
 * page shortcuts skip handled keys, so `g a` (go to Agents) never also accepts a finding.
 */
export function useGlobalShortcuts({ onOpenPalette, onOpenHelp }: GlobalShortcutHandlers): void {
  const router = useRouter();
  const { repoId } = useActiveRepo();

  React.useEffect(() => {
    let gPending = false;
    let gTimer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenPalette();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTextInput(e.target)) return;
      if (e.key === "?") {
        onOpenHelp();
        return;
      }
      if (e.key === "g") {
        gPending = true;
        clearTimeout(gTimer);
        gTimer = setTimeout(() => {
          gPending = false;
        }, G_NAV_TIMEOUT_MS);
        return;
      }
      // Only a printable key completes the chord (a lone Shift press doesn't).
      if (gPending && e.key.length === 1) {
        gPending = false;
        clearTimeout(gTimer);
        e.preventDefault();
        const target = NAV.flatMap((g) => g.items).find((it) => it.gKey === e.key);
        if (target) router.push(resolveHref(target.href, repoId));
        else if (e.key === SETTINGS_ITEM.gKey) router.push(SETTINGS_ITEM.href);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      clearTimeout(gTimer);
    };
  }, [router, repoId, onOpenPalette, onOpenHelp]);
}
