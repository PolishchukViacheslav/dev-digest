/* Providers.tsx — client provider stack: React Query + Theme + toasts + active Repo. */
"use client";

import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "./ThemeProvider";
import { RepoProvider } from "./RepoProvider";
import { ToastProvider } from "./ToastProvider/ToastProvider";
import { createQueryClient } from "./queryClient";

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = React.useState(() => createQueryClient());
  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <RepoProvider>{children}</RepoProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
