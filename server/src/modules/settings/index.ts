/**
 * Public surface of the settings module for other modules (onion rule R8):
 * features that call an LLM resolve their configured provider/model here.
 */
export { resolveFeatureModel } from './feature-models.js';
