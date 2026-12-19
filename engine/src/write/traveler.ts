// Read-modify-write of traveler.json (SPEC §2.4), under the workspace write lock (D-109).
// A traveler that cannot be read or is not a valid traveler is an error: its records are the module's
// verification history, so it is never replaced by an empty one (WI-0036).
import { schemasOf } from "../core/access.ts";
import path from "node:path";
import type { Built } from "../core/model.ts";
import type { ModuleFiles } from "../core/access.ts";
import type { TravelerFile } from "../core/types.ts";
import { json, readJsonFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

export function updateTraveler(built: Built, m: ModuleFiles, change: (t: TravelerFile) => void): TravelerFile {
  const file = path.join(m.dir, "traveler.json");
  const rel = path.relative(built.root, file);
  return withWriteLock(built.root, () => {
    const t: TravelerFile = readJsonFile<TravelerFile>(file, rel) ?? { devkit: 1, module: m.id };
    const problems = schemasOf(built).check("traveler", t);
    if (problems.length) throw new WriteError(`${rel} is not a valid traveler (${problems.join("; ")}); fix or restore it — nothing written`);
    if (t.module !== m.id) throw new WriteError(`${rel} belongs to '${t.module}', not ${m.id}; nothing written`);
    t.records = Array.isArray(t.records) ? t.records : [];
    t.approvals = Array.isArray(t.approvals) ? t.approvals : [];
    change(t);
    safeWrite(m.dir, file, json(t));
    return t;
  });
}
