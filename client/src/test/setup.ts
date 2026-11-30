import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";
import { FakeEventSource } from "./fakeEventSource";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// jsdom has no layout, so it doesn't implement scrollIntoView.
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => {};
}

// No test reaches a real server. A request no test answered (with mockApi or its own fetch
// stub) is rejected and fails the test, instead of reaching the dev API on :3001.
// Assigned, not vi.stubGlobal'ed: vi.unstubAllGlobals() restores this, not Node's fetch.
const unansweredRequests: string[] = [];
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const request = `${init?.method ?? "GET"} ${String(input)}`;
  unansweredRequests.push(request);
  return Promise.reject(new Error(`Unmocked fetch in test: ${request}`));
}) as typeof fetch;

// jsdom has no EventSource: run streams open a fake one the test can drive.
globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;

// A console.error or console.warn during a test fails it: React's act() and key warnings and library
// warnings (recharts' zero-size chart) point at a real problem, and a clean output keeps new ones visible.
// The message still prints. A test that expects one stubs the console method itself.
const consoleProblems: string[] = [];
const { error: consoleError, warn: consoleWarn } = console;
const recordConsole =
  (level: "error" | "warn", print: (...args: unknown[]) => void) =>
  (...args: unknown[]) => {
    consoleProblems.push(`console.${level}: ${args.map(String).join(" ").slice(0, 300)}`);
    print(...args);
  };

beforeEach(() => {
  FakeEventSource.instances = [];
  console.error = recordConsole("error", consoleError);
  console.warn = recordConsole("warn", consoleWarn);
});

afterEach(() => {
  vi.unstubAllGlobals();
  console.error = consoleError;
  console.warn = consoleWarn;
  const problems = consoleProblems.splice(0);
  const requests = unansweredRequests.splice(0);
  if (requests.length > 0) {
    throw new Error(`Unmocked fetch in test (answer it with mockApi): ${requests.join(", ")}`);
  }
  if (problems.length > 0) {
    throw new Error(`Unexpected console output in test:\n${problems.join("\n")}`);
  }
});
