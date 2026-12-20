import { useQuery } from "@tanstack/react-query";
import type { CiExportInputBody } from "@devdigest/shared";
import { ciQueries } from "../queries/ciQueries";

/** Dry-run export. `enabled` keeps it from burning an API call before the user has chosen a repository
 *  and reached the Preview step. */
export const useGetCiExportPreview = (agentId: string, input: CiExportInputBody, enabled: boolean) =>
  useQuery({ ...ciQueries.preview(agentId, input), enabled });
