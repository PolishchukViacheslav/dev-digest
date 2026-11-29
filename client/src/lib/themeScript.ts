/* themeScript.ts — the inline <head> script that applies the saved theme before first paint.
   Deliberately not a 'use client' module: the server root layout imports this value, and a Server
   Component may only import components from a 'use client' module. */

/** localStorage key for the user's theme choice; shared with ThemeProvider in theme.tsx. */
export const THEME_STORAGE_KEY = "dd-theme";

/** Inline script string injected in <head> to set data-theme before paint (avoids a theme flash). */
export const themeNoFlashScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}')||'dark';document.documentElement.setAttribute('data-theme',t);document.documentElement.setAttribute('data-density','regular');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;
