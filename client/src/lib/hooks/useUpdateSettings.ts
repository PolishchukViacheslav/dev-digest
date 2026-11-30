import { useMutation } from "@tanstack/react-query";
import { settingsMutations } from "../queries/settingsMutations";

/** Save settings; changes made in quick succession are applied in order, optimistically. */
export const useUpdateSettings = () => useMutation(settingsMutations.update());
