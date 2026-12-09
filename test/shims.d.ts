// Node-only test helpers; the Worker tsconfig has no Node types.
declare module "better-sqlite3";
declare module "node:fs" { export function readFileSync(path: string, enc: "utf8"): string; }
