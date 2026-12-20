/* memoryMutations — edit, archive (delete), restore, and the curator's dry run and apply.
   Every one invalidates the Memory list; toasts and inline messages go in the mutate() callbacks at the
   call site. `update` and `curatorApply` are shown inline (422 / 409), so the global error toast stays quiet. */
import { mutationOptions } from "@tanstack/react-query";
import type {
  CuratorApplyRequest,
  CuratorResult,
  MemoryEntry,
  MemoryUpdate,
} from "@devdigest/shared";
import { api } from "../api";
import { memoryQueries } from "./memoryQueries";

export const memoryMutations = {
  update: () =>
    mutationOptions({
      meta: { inlineError: true },
      mutationFn: ({ id, patch }: { id: string; patch: MemoryUpdate }) =>
        api.patch<MemoryEntry>(`/memory/${encodeURIComponent(id)}`, patch),
      onSuccess: (_entry, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),

  /** Delete = archive: the entry stays restorable. */
  archive: () =>
    mutationOptions({
      mutationFn: (id: string) => api.del<MemoryEntry>(`/memory/${encodeURIComponent(id)}`),
      onSuccess: (_entry, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),

  restore: () =>
    mutationOptions({
      mutationFn: (id: string) => api.post<MemoryEntry>(`/memory/${encodeURIComponent(id)}/restore`),
      onSuccess: (_entry, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),

  /** The report only; no entry changes. */
  curatorDryRun: () =>
    mutationOptions({
      mutationFn: () => api.post<CuratorResult>("/memory/curator/dry-run"),
      onSuccess: (_result, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),

  /** Applies the selected proposals; 409 `memory_changed` when an entry changed after the dry run. */
  curatorApply: () =>
    mutationOptions({
      meta: { inlineError: true },
      mutationFn: (body: CuratorApplyRequest) => api.post<CuratorResult>("/memory/curator/apply", body),
      onSuccess: (_result, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),
};
