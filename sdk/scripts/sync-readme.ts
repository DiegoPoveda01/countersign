// Points README.md at a new demo run: replaces the ids and hashes of the
// evidence in git (HEAD) with the ones now in evidence/testnet.json.
// Used by .github/workflows/refresh-testnet.yml after `npm run demo`.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const before = JSON.parse(execFileSync("git", ["show", "HEAD:evidence/testnet.json"], { cwd: root, encoding: "utf8" }));
const after = JSON.parse(readFileSync(new URL("evidence/testnet.json", root), "utf8"));

type Action = { name: string; hash: string };
// Steps are matched by name, so a demo with a new step still syncs the rest.
const steps: string[] = before.actions.map((a: Action) => a.name);
const ids = (e: typeof before): string[] => [
  e.vault,
  e.wasmHash,
  e.roleWasmHash,
  e.policy.guardian,
  e.policy.recovery,
  ...e.deposits.flatMap((d: { address: string; hash: string }) => [d.address, d.hash]),
  ...steps.map((name) => e.actions.find((a: Action) => a.name === name)?.hash ?? ""),
];
const [from, to] = [ids(before), ids(after)];
if (from.length !== to.length || to.includes("")) throw new Error("the demo's steps changed: update README.md by hand");

let readme = readFileSync(new URL("README.md", root), "utf8");
from.forEach((old, i) => {
  // As written in the README: full, 12345678…abcd, then the bare first 8.
  for (const form of [(s: string) => s, (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`, (s: string) => s.slice(0, 8)])
    readme = readme.replaceAll(form(old), form(to[i]));
});
writeFileSync(new URL("README.md", root), readme);
console.log("README.md now points at", after.vault);
