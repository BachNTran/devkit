// Approver sessions for the hub (WAY-23, WI-0035): a passcode login gives a short-lived token, and
// wrong passcodes are rate-limited per address. Memory only: a restart logs everyone out.
// Tokens are kept as their sha256, so the map never holds a usable token.
import crypto from "node:crypto";

export const SESSION_MS = 30 * 60_000;
export const FAIL_LIMIT = 5;
export const FAIL_WINDOW_MS = 60_000;

const digest = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function approverGate(now = () => Date.now()) {
  const sessions = new Map<string, number>(); // sha256(token) -> expires (ms)
  const fails = new Map<string, number[]>(); // address -> times of recent wrong passcodes
  const recent = (who: string) => (fails.get(who) ?? []).filter((t) => now() - t < FAIL_WINDOW_MS);
  return {
    /** Seconds to wait before `who` may try again; 0 when free. */
    wait(who: string): number {
      const r = recent(who);
      return r.length >= FAIL_LIMIT ? Math.ceil((r[0]! + FAIL_WINDOW_MS - now()) / 1000) : 0;
    },
    failed(who: string): void { fails.set(who, [...recent(who), now()]); },
    issue(who: string): { token: string; expires: string } {
      fails.delete(who);
      for (const [k, exp] of sessions) if (exp <= now()) sessions.delete(k);
      const token = crypto.randomBytes(32).toString("base64url");
      const exp = now() + SESSION_MS;
      sessions.set(digest(token), exp);
      return { token, expires: new Date(exp).toISOString() };
    },
    valid(token: string | undefined): boolean {
      if (!token) return false;
      const exp = sessions.get(digest(token));
      return exp !== undefined && exp > now();
    },
  };
}

/** The token of `Authorization: Bearer <token>`, if any. */
export const bearer = (h: string | undefined): string | undefined => /^Bearer\s+(\S+)$/i.exec(h ?? "")?.[1];
