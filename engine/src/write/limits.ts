// The size limits of everything a person or an agent can send to the engine (design review finding 10):
// one table, used by the HTTP request schemas and by the write layer itself (so MCP and CLI get them too).
export const LIMITS = {
  id: 200,          // module, facet, block, item, release, agent ids
  name: 200,        // `by`, `from`, a role
  text: 20_000,     // feedback, a thread entry, an ask, an inbox note
  doing: 500,       // an agent's "doing"
  url: 2_000,
  path: 1_000,
  targets: 50,
  images: 4,
} as const;
