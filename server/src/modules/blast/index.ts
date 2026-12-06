/**
 * Public surface of the blast module for other modules (onion rule R8):
 * the brief reads the same blast radius `GET /pulls/:id/blast-radius` serves.
 */
export { createBlastService } from './wiring.js';
