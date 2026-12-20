import { useQuery } from "@tanstack/react-query";
import { ciQueries, type CiPreviewInput } from "../queries/ciQueries";

/** Dry-run export. `enabled` keeps it from burning an API call before the user has chosen a repository
 *  and reached the Preview step. */
export const useGetCiExportPreview = (agentId: string, input: CiPreviewInput, enabled: boolean) =>
  useQuery({ ...ciQueries.preview(agentId, input), enabled });
