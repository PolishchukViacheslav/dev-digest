import { useQuery } from "@tanstack/react-query";
import { settingsQueries } from "../queries/settingsQueries";

/** Which provider keys are configured (booleans only — never the values). */
export const useGetSecretsStatus = () => useQuery(settingsQueries.secretsStatus());
