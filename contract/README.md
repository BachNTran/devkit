# Contract

The types the engine and the viewer share, in one place (WI-0038).

| file | what | edited by |
|---|---|---|
| `files.generated.ts` | a type per file format (facet, draft, feedback, work item, …) and the fixed sets (`NODE_KINDS`, `EDGE_KINDS`, `VIEWPOINTS`, `MODULE_KINDS`, `NODE_SHAPES`, `NODE_ACCENTS`, `NODE_ICONS`, `MARK_TYPES`, …) | `gen.mjs`, from `../foundation/schemas/` |
| `model.ts` | the model the engine writes and the viewer reads (SPEC §5) | hand, together with SPEC §5 |
| `index.ts` | both, for importers | — |

Change a format: edit its schema in `foundation/schemas/`, run `node contract/gen.mjs`, then
`npm --prefix engine run sync-schemas`. Change the model: edit `model.ts` and SPEC §5 together.
The engine's `ENG-TC-030` (`engine/src/core/test/contract.test.ts`) fails when the generated file is
stale, when SPEC states a different set or different §5 fields, or when the engine or the viewer
declares its own copy. `tools/check.sh` runs `gen.mjs --check` too.

The generator reads the subset of JSON Schema the schemas use (types, `properties`, `required`,
`enum`, `const`, `items`, `oneOf`, `$ref` to `$defs`, `additionalProperties`); it has no dependency.
The engine imports with `.ts` paths (Node strips the types at run time); the viewer through Vite.
