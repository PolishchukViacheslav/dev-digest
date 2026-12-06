import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

export const useCreateSkill = () => useMutation(skillMutations.create());
