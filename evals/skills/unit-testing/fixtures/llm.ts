export interface CompletionRequest {
  model: string;
  system?: string;
  prompt: string;
}

export interface CompletionResult {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
}

export interface LLMProvider {
  readonly id: "openai" | "anthropic" | "openrouter";
  complete(req: CompletionRequest): Promise<CompletionResult>;
}
