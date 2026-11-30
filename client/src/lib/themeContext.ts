/* themeContext.ts — the theme context and its hook. The provider component is ThemeProvider.tsx.
   No 'use client' (it exports a hook and a context, not a component); only client modules import it,
   because createContext throws in a Server Component. */
import React from "react";

export type Theme = "dark" | "light";

export interface ThemeApi {
  theme: Theme;
  toggle: () => void;
  set: (t: Theme) => void;
}

export const ThemeContext = React.createContext<ThemeApi>({
  theme: "dark",
  toggle: () => {},
  set: () => {},
});

/** The value of the `data-theme` attribute as a Theme: anything but "light" is dark (the default). */
export function toTheme(value: string | null): Theme {
  return value === "light" ? "light" : "dark";
}

export function useTheme(): ThemeApi {
  return React.useContext(ThemeContext);
}
