import { useSuspenseQuery } from "@tanstack/react-query";
import type { CiExportInputBody } from "@devdigest/shared";
import { ciQueries } from "../queries/ciQueries";

export const useGetCiExportPreview = (agentId: string, input: CiExportInputBody) =>
  useSuspenseQuery(ciQueries.preview(agentId, input));
