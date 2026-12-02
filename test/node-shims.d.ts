// Déclarations minimales des modules Node utilisés par les tests (le projet compile avec les types Workers, sans @types/node).
declare module "node:fs" {
  export function readFileSync(path: string, enc: "utf8"): string;
  export function readFileSync(path: string): Uint8Array;
  export function writeFileSync(path: string, data: Uint8Array): void;
  export function readdirSync(path: string): string[];
}
declare module "node:sqlite" {
  interface Statement {
    get(...v: unknown[]): unknown;
    all(...v: unknown[]): unknown[];
    run(...v: unknown[]): unknown;
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): Statement;
  }
}
declare const process: { env: Record<string, string | undefined> };
