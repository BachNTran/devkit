// Request bodies and queries of the HTTP API, checked before any write call (design review finding 10).
// One limits table, shared with the write layer; one schema per route. A body that does not match is a 400
// naming the field. Unknown fields are dropped.
import { z } from "zod";
import { LIMITS } from "../write/limits.ts";
import { WriteError } from "../write/files.ts";

const id = z.string().min(1).max(LIMITS.id);
// optional fields take null as "not given" (the hub sends null for an unset facet or block)
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullish().transform((v) => v ?? undefined);
const optId = opt(z.string().max(LIMITS.id));
const text = z.string().max(LIMITS.text);

export const REQUESTS = {
  // `by` is not taken from the body: the server records the owner (WAY-23); a `by` sent is dropped
  approve: z.object({ module: id, scope: optId }),
  passcodeSetup: z.object({ passcode: z.string().max(LIMITS.name), confirm: z.string().max(LIMITS.name) }),
  passcodeLogin: z.object({ passcode: z.string().min(1).max(LIMITS.name) }),
  checksRequest: z.object({ module: optId, facet: optId }), // SPEC §4.12: where the owner asked from
  anthropicKey: z.object({ key: z.string().min(1).max(500) }), // SPEC §4.13: never echoed, not even in a 400
  feedback: z.object({ module: id, facet: optId, block: optId, text }),
  resolve: z.object({ module: id, id, resolution: text }),
  draft: z.object({ module: id, facet: id, draft: z.unknown() }),
  // WRK-20: the sources the item is made from; the write layer checks each form and that it exists
  ask: z.object({ module: id, facet: optId, block: optId, text, item: optId, from: z.array(z.record(z.string(), z.string().max(LIMITS.id))).max(LIMITS.targets).optional() }),
  inbox: z.object({
    text: z.string().max(LIMITS.text), url: opt(z.string().max(LIMITS.url)),
    targets: z.array(z.unknown()).max(LIMITS.targets).optional(),
    images: z.array(z.object({ type: z.string().max(100).optional(), data: z.string() })).max(LIMITS.images).optional(),
  }),
  import: z.object({ url: z.string().min(1).max(LIMITS.url), id: optId, path: opt(z.string().max(LIMITS.path)), branch: optId }),
  thread: z.object({ from: z.string().min(1).max(LIMITS.name), kind: z.string().min(1).max(40), text, open: opt(z.boolean()), answers: opt(z.number().int().min(0)) }),
  agent: z.object({
    id, role: opt(z.string().max(LIMITS.name)), item: optId, release: optId,
    doing: opt(z.string().max(LIMITS.doing)), state: opt(z.enum(["running", "waiting", "done"])),
  }),
  facet: z.record(z.string(), z.unknown()),
  chat: z.object({
    text: text.default(""), item: optId,
    attachments: z.array(z.object({ name: opt(z.string().max(LIMITS.path)), type: opt(z.string().max(100)), data: z.string() })).max(LIMITS.images).optional(),
  }),
  chatQuery: z.object({ since: z.coerce.number().int().min(0).default(0) }),
  backlogQuery: z.object({ owner: z.string().min(1).max(64).default("human") }),
  seen: z.object({
    owner: opt(z.string().min(1).max(64)), all: opt(z.boolean()),
    items: z.array(id).max(1000).optional(), modules: z.array(id).max(1000).optional(), docs: z.array(z.string().min(1).max(LIMITS.path)).max(1000).optional(),
  }),
  usageQuery: z.object({ item: optId, release: optId, from: opt(z.string().max(40)), to: opt(z.string().max(40)) }),
  inboxQuery: z.object({ status: z.enum(["new", "filed", "all"]).default("all") }),
  moduleFacetQuery: z.object({ module: id, facet: id }),
  // SPEC §5.4: one docs tree operation; the write layer checks that groups, docs and the tree exist
  docsTree: z.object({
    op: z.enum(["create", "rename", "move", "remove"]), tree: id,
    title: opt(z.string().max(LIMITS.name)), group: opt(z.string().max(LIMITS.id)), doc: opt(z.string().min(1).max(LIMITS.path)),
    parent: opt(z.string().max(LIMITS.id)), index: opt(z.number().int().min(0)),
  }),
  modulePathQuery: z.object({ module: id, path: z.string().min(1).max(LIMITS.path) }),
} as const;

/** Parse `data` with the route's schema, or throw a WriteError (answered 400) naming what is wrong. */
export function parseRequest<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const first = r.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
  throw new WriteError(`bad request: ${first}`);
}

export const queryOf = (u: URL): Record<string, string> => Object.fromEntries(u.searchParams.entries());
