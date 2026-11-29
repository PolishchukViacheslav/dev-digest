import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

export const useUpdateSkill = () => useMutation(skillMutations.update());
