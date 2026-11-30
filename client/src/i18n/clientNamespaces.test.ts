import { describe, expect, it } from "vitest";
import { CLIENT_NAMESPACES } from "./clientNamespaces";

declare global {
  interface ImportMeta {
    glob<T>(pattern: string[], options: { eager: true; import: "default"; query: "?raw" }): Record<string, T>;
  }
}

/** Every `useTranslations("<ns>")` call in the app's source. */
function usedNamespaces(): Set<string> {
  const sources = import.meta.glob<string>(
    ["../**/*.ts", "../**/*.tsx", "!../**/*.test.*", "!../**/*.d.ts"],
    {
      eager: true,
      import: "default",
      query: "?raw",
    },
  );
  const used = new Set<string>();
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(/useTranslations\(\s*"([A-Za-z]+)"\s*\)/g)) {
      if (match[1]) used.add(match[1]);
    }
  }
  return used;
}

describe("CLIENT_NAMESPACES", () => {
  it("lists every namespace a client component translates with", () => {
    expect(usedNamespaces().size).toBeGreaterThan(0);
    const missing = [...usedNamespaces()].filter(
      (ns) => !(CLIENT_NAMESPACES as readonly string[]).includes(ns),
    );
    expect(missing).toEqual([]);
  });
});
