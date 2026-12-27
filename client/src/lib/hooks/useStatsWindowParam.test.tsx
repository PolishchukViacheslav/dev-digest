import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useStatsWindowParam } from "./useStatsWindowParam";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/agents/a1",
  useRouter: () => ({ replace: nav.replace }),
}));

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
});

describe("useStatsWindowParam", () => {
  it("writes days or from/to and keeps tab, trace, sort and dir", () => {
    nav.search = "tab=stats&trace=r1&sort=runs&dir=asc&days=7";
    const { result } = renderHook(() => useStatsWindowParam());
    expect(result.current.window).toEqual({ days: 7 });

    act(() => result.current.setWindow({ from: "2026-12-01", to: "2026-12-10" }));
    const [url, opts] = nav.replace.mock.calls[0] ?? [];
    const written = new URL(String(url), "http://x");
    expect(written.pathname).toBe("/agents/a1");
    expect(Object.fromEntries(written.searchParams)).toEqual({
      tab: "stats",
      trace: "r1",
      sort: "runs",
      dir: "asc",
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(opts).toEqual({ scroll: false });

    act(() => result.current.setWindow({ days: 90 }));
    const second = new URL(String(nav.replace.mock.calls[1]?.[0]), "http://x");
    expect(second.searchParams.get("days")).toBe("90");
    expect(second.searchParams.has("from")).toBe(false);
  });

  it("reads an invalid URL window as 30 days", () => {
    nav.search = "days=14";
    const { result } = renderHook(() => useStatsWindowParam());
    expect(result.current.window).toEqual({ days: 30 });
  });
});
