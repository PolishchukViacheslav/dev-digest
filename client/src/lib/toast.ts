/* toast.ts — A6 cross-cutting: system-level notifications (the toast API). The region that shows
   them is ToastProvider/ToastProvider.tsx.
   Error UX taxonomy: system errors → toast (here); form errors → inline;
   critical → full-screen (ErrorState fullScreen).
   No 'use client' (no components here); only client modules and the QueryClient import it. */
import React from "react";

export type ToastKind = "success" | "error" | "info";

export interface ToastApi {
  toast: (message: string, kind?: ToastKind) => void;
  success: (m: string) => void;
  error: (m: string) => void;
  info: (m: string) => void;
}

export const ToastContext = React.createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}

/* Module-level bridge so non-React code (e.g. the React Query cache) can raise
   toasts without the hook. The mounted <ToastProvider> registers its pusher. */
type Pusher = (message: string, kind?: ToastKind) => void;
let activePusher: Pusher | null = null;

/** Called by the mounted ToastProvider; returns the function that unregisters it. */
export function registerToastPusher(push: Pusher): () => void {
  activePusher = push;
  return () => {
    if (activePusher === push) activePusher = null;
  };
}

export const notify = {
  toast: (m: string, k?: ToastKind) => activePusher?.(m, k),
  success: (m: string) => activePusher?.(m, "success"),
  error: (m: string) => activePusher?.(m, "error"),
  info: (m: string) => activePusher?.(m, "info"),
};
