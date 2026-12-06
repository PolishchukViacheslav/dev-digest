import { useMutation } from "@tanstack/react-query";
import { intentMutations } from "../queries/intentMutations";

export const useDerivePrIntent = () => useMutation(intentMutations.derive());
