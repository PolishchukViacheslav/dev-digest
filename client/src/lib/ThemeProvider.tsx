/* ThemeProvider.tsx — dark/light theming via data-theme on <html>. Context and hook: themeContext.ts. */
"use client";

import React from "react";
import { THEME_STORAGE_KEY } from "./themeScript";
import { type Theme, ThemeContext, toTheme } from "./themeContext";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = React.useState<Theme>("dark");

  // Sync from the attribute the no-FOUC inline script set. The server renders "dark" (it can't know),
  // so hydration starts there; a layout effect corrects it before the first paint, so light-theme
  // users don't see the dark theme's toggle icon for a frame.
  React.useLayoutEffect(() => {
    setTheme(toTheme(document.documentElement.getAttribute("data-theme")));
  }, []);

  const set = React.useCallback((t: Theme) => {
    setTheme(t);
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, t);
    } catch {
      /* ignore */
    }
  }, []);

  const toggle = React.useCallback(() => {
    set(theme === "dark" ? "light" : "dark");
  }, [theme, set]);

  // One value object per theme change, not per render: every useTheme consumer re-renders with it.
  const value = React.useMemo(() => ({ theme, toggle, set }), [theme, toggle, set]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
