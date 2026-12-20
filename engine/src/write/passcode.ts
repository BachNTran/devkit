// The approver's passcode (WAY-23, WI-0035): set once from the hub, kept only as a salted scrypt hash in
// <data dir>/approver.json (outside the repo, owner-readable only). The passcode itself is never stored,
// returned or logged. Sessions and the login rate limit live in the server (server/approver.ts).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../core/loader.ts";
import { json, readJsonFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

export const PASSCODE_MIN = 8;
export const PASSCODE_MAX = 256;
// scrypt cost: N=2^15, r=8 (32 MiB, about 0.1 s per check), so a stolen hash is slow to guess
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 32;

interface ApproverFile { devkit: 1; kdf: "scrypt"; N: number; r: number; p: number; salt: string; hash: string; at: string }

export const approverFile = (root: string): string => path.join(dataDir(root), "approver.json");

const scrypt = (pass: string, salt: Buffer, cost: { N: number; r: number; p: number }): Promise<Buffer> =>
  new Promise((resolve, reject) => crypto.scrypt(pass.normalize("NFC"), salt, KEYLEN, { ...cost, maxmem: COST.maxmem }, (e, k) => (e ? reject(e) : resolve(k))));

const stored = (root: string): ApproverFile | undefined => readJsonFile<ApproverFile>(approverFile(root), "approver.json");

export function hasPasscode(root: string): boolean {
  return !!stored(root)?.hash;
}

/** First setup only: refuses a short passcode, a confirmation that differs, or a passcode already set. */
export async function setPasscode(root: string, passcode: string, confirm: string): Promise<void> {
  if (typeof passcode !== "string" || passcode.length < PASSCODE_MIN) throw new WriteError(`the passcode needs at least ${PASSCODE_MIN} characters`);
  if (passcode.length > PASSCODE_MAX) throw new WriteError(`the passcode may have at most ${PASSCODE_MAX} characters`);
  if (passcode !== confirm) throw new WriteError("the two passcodes do not match");
  if (hasPasscode(root)) throw new WriteError("a passcode is already set");
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(passcode, salt, COST);
  const file = approverFile(root);
  withWriteLock(root, () => {
    if (hasPasscode(root)) throw new WriteError("a passcode is already set"); // a concurrent setup won
    const rec: ApproverFile = { devkit: 1, kdf: "scrypt", N: COST.N, r: COST.r, p: COST.p, salt: salt.toString("base64"), hash: hash.toString("base64"), at: new Date().toISOString() };
    safeWrite(dataDir(root), file, json(rec));
    fs.chmodSync(file, 0o600);
  });
}

/** True only if a passcode is set and `passcode` matches it (constant-time compare of the derived keys). */
export async function checkPasscode(root: string, passcode: string): Promise<boolean> {
  const rec = stored(root);
  if (!rec?.hash || typeof passcode !== "string" || passcode.length > PASSCODE_MAX) return false;
  const want = Buffer.from(rec.hash, "base64");
  const got = await scrypt(passcode, Buffer.from(rec.salt, "base64"), { N: rec.N, r: rec.r, p: rec.p });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
