import { useQuery } from "@tanstack/react-query";
import { settingsQueries } from "../queries/settingsQueries";

export const useGetSettings = () => useQuery(settingsQueries.detail());
