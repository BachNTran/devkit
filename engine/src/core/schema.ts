// JSON Schema validation (draft 2020-12) of every Dev Kit file.
// Schemas come from <foundation>/schemas/ (the foundation owns the formats). <foundation> is the
// workspace file's `foundation:` path (relative to the workspace root, or absolute for an installed
// dev kit), default `foundation`. Any schema missing there falls back to the engine's bundled copy.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020Import from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv";

export const SCHEMA_NAMES = [
  "workspace", "module", "requirements", "testplan", "facet", "layout", "lock", "traveler", "workitem", "release",
  "feedback", "draft", "version", "inbox", "docstree", "settings",
] as const;
export type SchemaName = (typeof SCHEMA_NAMES)[number];

export const BUNDLED_SCHEMA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../schemas");
const Ajv2020 = ((Ajv2020Import as unknown as { default?: unknown }).default ?? Ajv2020Import) as unknown as new (o: object) => {
  compile(s: object): ValidateFunction;
};

/** A schema that could not be used: broken in a dir (even if a fallback exists), or found nowhere. */
export interface SchemaProblem { name: SchemaName; file?: string; message: string }

export class SchemaValidator {
  private readonly validators = new Map<SchemaName, ValidateFunction>();
  /** Human-readable description of where schemas came from. */
  readonly source: string;
  /** Broken or missing schemas; the loader reports each as the error `schema-unusable` (finding 8). */
  readonly problems: SchemaProblem[] = [];

  private constructor(dirs: string[]) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const used = new Set<string>();
    for (const name of SCHEMA_NAMES) {
      for (const dir of dirs) {
        const f = path.join(dir, `${name}.schema.json`);
        if (!fs.existsSync(f)) continue;
        try {
          this.validators.set(name, ajv.compile(JSON.parse(fs.readFileSync(f, "utf8"))));
          used.add(dir);
          break;
        } catch (e) {
          // a broken schema is loud, never "valid": say so, then try the next directory
          this.problems.push({ name, file: f, message: (e as Error).message.split("\n")[0]! });
        }
      }
      if (!this.validators.has(name)) this.problems.push({ name, message: `no usable ${name}.schema.json in ${dirs.join(", ")}` });
    }
    this.source = [...used].join(", ") || "(none)";
  }

  /** Compiled once per set of schema files: the cache key is each file's path, size and mtime. */
  static forWorkspace(root: string, foundation = "foundation"): SchemaValidator {
    const dirs = [path.join(path.resolve(root, foundation), "schemas"), BUNDLED_SCHEMA_DIR];
    const key = dirs.map((d) => SCHEMA_NAMES.map((n) => {
      try { const st = fs.statSync(path.join(d, `${n}.schema.json`)); return `${n}:${st.size}:${st.mtimeMs}`; } catch { return `${n}:-`; }
    }).join(",")).join("|") + "|" + dirs.join("|");
    let v = cache.get(key);
    if (!v) {
      v = new SchemaValidator(dirs);
      if (cache.size > 16) cache.clear();
      cache.set(key, v);
    }
    return v;
  }

  /** Returns human-readable problems (empty = valid). A schema that could not be loaded is a problem, not a pass. */
  check(name: SchemaName, data: unknown): string[] {
    const v = this.validators.get(name);
    if (!v) return [`no usable ${name} schema: the file cannot be checked`];
    if (v(data)) return [];
    return (v.errors ?? []).slice(0, 8).map(formatError);
  }
}

const cache = new Map<string, SchemaValidator>();

function formatError(e: ErrorObject): string {
  const where = e.instancePath || "/";
  const p = e.params as Record<string, unknown>;
  if (e.keyword === "additionalProperties") return `${where}: unknown field '${String(p.additionalProperty)}'`;
  if (e.keyword === "enum") return `${where}: must be one of ${(p.allowedValues as unknown[]).join(", ")}`;
  return `${where}: ${e.message}`;
}
