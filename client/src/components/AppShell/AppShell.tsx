/* AppShell.tsx — thin orchestrator: wires @devdigest/ui AppFrame to the command
   palette, shortcuts help, global keyboard shortcuts, and the shell context.
   Rendered once by the (app) layout, so it stays mounted across navigations; pages set the
   breadcrumb with usePageCrumb. Each concern lives in its own hook file next to this one;
   overlay open/close is local view state. */
"use client";

import React from "react";
import { AppFrame, CommandPalette, ShortcutsHelp, type Crumb } from "@devdigest/ui";
import { PageCrumbContext } from "./pageCrumbContext";
import { useGlobalShortcuts } from "./useGlobalShortcuts";
import { useShellCommands } from "./useShellCommands";
import { useShellContext } from "./useShellContext";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [crumb, setCrumb] = React.useState<Crumb[]>([]);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const openPalette = React.useCallback(() => setPaletteOpen(true), []);
  const closePalette = React.useCallback(() => setPaletteOpen(false), []);
  const openHelp = React.useCallback(() => setHelpOpen(true), []);
  const closeHelp = React.useCallback(() => setHelpOpen(false), []);

  useGlobalShortcuts({ onOpenPalette: openPalette, onOpenHelp: openHelp });
  const commands = useShellCommands();
  const ctx = useShellContext({ onOpenCommandPalette: openPalette });

  return (
    <PageCrumbContext.Provider value={setCrumb}>
      <AppFrame ctx={ctx} crumb={crumb}>
        {children}
      </AppFrame>
      <CommandPalette open={paletteOpen} commands={commands} onClose={closePalette} />
      <ShortcutsHelp open={helpOpen} onClose={closeHelp} />
    </PageCrumbContext.Provider>
  );
}
