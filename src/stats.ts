import * as fs from "node:fs/promises";
import * as path from "node:path";
import ignore, { Ignore } from "ignore";

export interface ExtensionStats {
  lines: number;
  files: number;
}

export interface WorkspaceStats {
  totalLines: number;
  totalFiles: number;
  byExtension: Map<string, ExtensionStats>;
}

const DEFAULT_IGNORES = [
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".cache",
  ".next",
  ".nuxt",
  ".turbo",
  ".idea",
  ".vscode",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  "tmp"
];

export async function computeWorkspaceStats(roots: string[]): Promise<WorkspaceStats> {
  const byExtension = new Map<string, ExtensionStats>();
  let totalLines = 0;
  let totalFiles = 0;

  for (const root of roots) {
    const ig = await createIgnore(root);
    await scanDir(root, root, ig, (ext, lines) => {
      totalLines += lines;
      totalFiles += 1;
      const existing = byExtension.get(ext) ?? { lines: 0, files: 0 };
      existing.lines += lines;
      existing.files += 1;
      byExtension.set(ext, existing);
    });
  }

  return { totalLines, totalFiles, byExtension };
}

async function createIgnore(root: string): Promise<Ignore> {
  const ig = ignore();
  for (const dir of DEFAULT_IGNORES) {
    ig.add(`/${dir}`);
    ig.add(`/${dir}/**`);
    ig.add(`**/${dir}`);
    ig.add(`**/${dir}/**`);
  }

  try {
    const gitignorePath = path.join(root, ".gitignore");
    const content = await fs.readFile(gitignorePath, "utf8");
    ig.add(content);
  } catch {
    // No .gitignore in workspace root.
  }

  return ig;
}

async function scanDir(
  root: string,
  current: string,
  ig: Ignore,
  onFile: (ext: string, lines: number) => void
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absPath = path.join(current, entry.name);
    const relPath = toPosix(path.relative(root, absPath));

    if (entry.isDirectory()) {
      if (ig.ignores(`${relPath}/`)) {
        continue;
      }
      await scanDir(root, absPath, ig, onFile);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }
    if (ig.ignores(relPath)) {
      continue;
    }

    const lines = await countLines(absPath);
    if (lines === null) {
      continue;
    }
    const ext = normalizeExtension(entry.name);
    onFile(ext, lines);
  }
}

async function countLines(filePath: string): Promise<number | null> {
  let text: string;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }

  if (text.length === 0) {
    return 0;
  }
  const split = text.split(/\r\n|\r|\n/);
  return split.length;
}

function normalizeExtension(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (!ext) {
    return "[no-ext]";
  }
  return ext;
}

function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}
