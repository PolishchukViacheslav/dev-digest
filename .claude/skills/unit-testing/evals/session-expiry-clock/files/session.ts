export interface Session {
  id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
}

export const SESSION_TTL_MS = 30 * 60 * 1000;

export function createSession(userId: string, ttlMs: number = SESSION_TTL_MS): Session {
  if (!userId) throw new Error("userId is required");
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    userId,
    createdAt: new Date(now),
    expiresAt: new Date(now + ttlMs),
  };
}

export function isSessionExpired(session: Session): boolean {
  return Date.now() >= session.expiresAt.getTime();
}

export function extendSession(session: Session, ttlMs: number = SESSION_TTL_MS): Session {
  if (isSessionExpired(session)) throw new Error("session expired");
  return { ...session, expiresAt: new Date(Date.now() + ttlMs) };
}
