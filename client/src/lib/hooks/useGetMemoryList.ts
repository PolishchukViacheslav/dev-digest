import { useQuery } from "@tanstack/react-query";
import { type MemoryFilters, memoryQueries } from "../queries/memoryQueries";

/** The Memory page's entries for a filter set, with counts, the search mode and the last curated time. */
export const useGetMemoryList = (filters: MemoryFilters) => useQuery(memoryQueries.list(filters));
