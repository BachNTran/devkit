#!/usr/bin/env node
// Runs the TypeScript CLI with Node's own type stripping (Node >= 22.18): no compile step, no loader.
// The source uses only erasable syntax (tsconfig: erasableSyntaxOnly, verbatimModuleSyntax) for this.
import("../src/cli/index.ts").then(({ cli }) => cli());
