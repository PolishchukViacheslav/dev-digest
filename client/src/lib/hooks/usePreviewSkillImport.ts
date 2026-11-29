import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

/** Parse an uploaded .md/.zip into a draft skill (nothing is saved). */
export const usePreviewSkillImport = () => useMutation(skillMutations.previewImport());
