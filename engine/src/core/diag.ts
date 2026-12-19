import type { Diagnostic } from "./types.ts";

/** Collects diagnostics. Every core step reports problems here instead of throwing. */
export class Diagnostics {
  readonly list: Diagnostic[] = [];
  add(level: Diagnostic["level"], code: string, message: string, module?: string): void {
    this.list.push(module ? { level, code, message, module } : { level, code, message });
  }
  error(code: string, message: string, module?: string) { this.add("error", code, message, module); }
  warn(code: string, message: string, module?: string) { this.add("warn", code, message, module); }
  info(code: string, message: string, module?: string) { this.add("info", code, message, module); }

  /** Deterministic order: errors first, then by module, code, message. */
  sorted(): Diagnostic[] {
    const rank = { error: 0, warn: 1, info: 2 } as const;
    return [...this.list].sort((a, b) =>
      rank[a.level] - rank[b.level] || cmp(a.module ?? "", b.module ?? "") || cmp(a.code, b.code) || cmp(a.message, b.message));
  }
}

export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const byId = <T extends { id: string }>(a: T, b: T): number => cmp(a.id, b.id);
