/* ToastProvider.tsx — renders the toast region and provides the toast API (lib/toast.ts). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { registerToastPusher, type ToastApi, ToastContext, type ToastKind } from "../toast";
import { TOAST_DURATION_MS, TOAST_TONE } from "./constants";
import { s } from "./styles";

interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const tCommon = useTranslations("common");
  const [items, setItems] = React.useState<Toast[]>([]);
  const seq = React.useRef(1);
  // Auto-dismiss timers by toast id: cleared when a toast is closed by hand or the provider unmounts.
  const timers = React.useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = React.useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = React.useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = seq.current++;
      setItems((prev) => [...prev, { id, kind, message }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), TOAST_DURATION_MS),
      );
    },
    [dismiss],
  );

  React.useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const api = React.useMemo<ToastApi>(
    () => ({
      toast: push,
      success: (m) => push(m, "success"),
      error: (m) => push(m, "error"),
      info: (m) => push(m, "info"),
    }),
    [push],
  );

  // Expose this provider's pusher to the module-level `notify` bridge.
  React.useEffect(() => registerToastPusher(push), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div style={s.region} role="status" aria-live="polite">
        {items.map((t) => {
          const tone = TOAST_TONE[t.kind];
          return (
            <div key={t.id} style={s.toast(tone)}>
              <span style={s.icon(tone)}>{tone.icon}</span>
              <span style={s.message}>{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                style={s.dismiss}
                aria-label={tCommon("actions.dismiss")}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
