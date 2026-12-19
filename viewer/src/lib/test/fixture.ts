// The fixture model (fixtures/model.json) for unit tests, fresh per call.
import fs from 'node:fs';
import path from 'node:path';
import type { Model } from '../../types';

const FILE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../fixtures/model.json');
export const fixture = (): Model => JSON.parse(fs.readFileSync(FILE, 'utf8')) as Model;
