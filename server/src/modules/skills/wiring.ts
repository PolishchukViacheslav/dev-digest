import type { Container } from '../../platform/container.js';
import { SkillsService } from './service.js';

/** The only place that knows both the service and its concrete store. */
export function createSkillsService(c: Container): SkillsService {
  return new SkillsService({ skills: c.skillStore });
}
