import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

export const useRestoreSkillVersion = () => useMutation(skillMutations.restore());
