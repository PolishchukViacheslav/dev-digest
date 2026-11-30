import { useMutation } from "@tanstack/react-query";
import { settingsMutations } from "../queries/settingsMutations";

/** Test a provider key (a typed one is saved once it passes); the failure is shown inline. */
export const useTestConnection = () => useMutation(settingsMutations.testConnection());
