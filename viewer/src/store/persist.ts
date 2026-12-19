// Local persistence for the static build; every access may fail in a sandbox.
import { safeStorage } from '../lib/hooks';

export const FB_KEY = 'devkit.feedback.v1';
export const DR_KEY = 'devkit.drafts.v1';
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = safeStorage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, v: unknown) {
  try {
    safeStorage()?.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked: keep it in memory */
  }
}
