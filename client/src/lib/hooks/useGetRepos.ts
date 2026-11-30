import { useQuery } from "@tanstack/react-query";
import { repoQueries } from "../queries/repoQueries";

export const useGetRepos = () => useQuery(repoQueries.list());
