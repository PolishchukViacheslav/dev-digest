/* ThemeProvider.tsx — dark/light theming via data-theme on <html>. Context and hook: themeContext.ts. */
"use client";

import React from "react";
import { THEME_STORAGE_KEY } from "./themeScript";
import { type Theme, ThemeContext, toTheme } from "./themeContext";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = React.useState<Theme>("dark");

  // hydrate from the attribute set by the no-FOUC inline script
  React.useEffect(() => {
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

  return <ThemeContext.Provider value={{ theme, toggle, set }}>{children}</ThemeContext.Provider>;
}
