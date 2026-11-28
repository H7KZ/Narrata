/**
 * Where a cascade run keeps its artifacts (`NN_name.json`) and side files (rejected attempts, input).
 * The API stores them in Postgres; the CLI and tests use a folder (`fsRunDir`). Names are flat file
 * names like "04_story.json"; implementations never see a path.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export interface RunDir {
  /** File text, or undefined when the file does not exist. */
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Every file name in the run. */
  list(): Promise<string[]>;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/** Rejects anything that is not a flat file name (no separators, no `..`). */
export function assertRunFileName(name: string): void {
  if (!NAME.test(name) || name.includes("..")) throw new Error(`Invalid run file name "${name}"`);
}

export function fsRunDir(dir: string): RunDir & { path: string } {
  mkdirSync(dir, { recursive: true });
  const at = (name: string) => {
    assertRunFileName(name);
    return join(dir, name);
  };
  return {
    path: dir,
    read: (name) => Promise.resolve(existsSync(at(name)) ? readFileSync(at(name), "utf8") : undefined),
    write: (name, text) => {
      writeFileSync(at(name), text);
      return Promise.resolve();
    },
    remove: (name) => {
      rmSync(at(name), { force: true });
      return Promise.resolve();
    },
    list: () => Promise.resolve(readdirSync(dir)),
  };
}

/** In-memory run dir (tests, throwaway runs). */
export function memoryRunDir(initial: Record<string, string> = {}): RunDir & { files: Map<string, string> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    read: (name) => Promise.resolve(files.get(name)),
    write: (name, text) => {
      assertRunFileName(name);
      files.set(name, text);
      return Promise.resolve();
    },
    remove: (name) => {
      files.delete(name);
      return Promise.resolve();
    },
    list: () => Promise.resolve([...files.keys()]),
  };
}

export const readJson = async (dir: RunDir, name: string): Promise<unknown> => {
  const text = await dir.read(name);
  return text === undefined ? undefined : (JSON.parse(text) as unknown);
};

export const writeJson = (dir: RunDir, name: string, value: unknown): Promise<void> =>
  dir.write(name, `${JSON.stringify(value, null, 2)}\n`);
