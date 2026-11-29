import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

export const useDeleteSkill = () => useMutation(skillMutations.delete());
