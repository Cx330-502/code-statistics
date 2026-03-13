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

const DEFAULT_IGNORED_DIRS = [
  ".git",
  ".hg",
  ".svn",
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
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".venv",
  "venv",
  "target",
  "tmp",
  "temp",
  ".gradle"
];

const DEFAULT_IGNORED_FILE_PATTERNS = [
  "*.pyc",
  "*.pyo",
  "*.pyd",
  "*.class",
  "*.o",
  "*.obj",
  "*.a",
  "*.so",
  "*.dll",
  "*.dylib",
  "*.exe",
  "*.bin",
  "*.dat",
  "*.min.js",
  "*.min.css",
  "*.lock",
  "*.log",
  "*.cache",
  "*.sqlite",
  "*.db",
  "*.map",
  "*.wasm",
  "*.zip",
  "*.tar",
  "*.gz",
  "*.7z",
  "*.rar",
  "*.jar",
  "*.war",
  "*.png",
  "*.jpg",
  "*.jpeg",
  "*.gif",
  "*.webp",
  "*.bmp",
  "*.ico",
  "*.svgz",
  "*.mp4",
  "*.mov",
  "*.mkv",
  "*.avi",
  "*.webm",
  "*.mp3",
  "*.wav",
  "*.flac",
  "*.ogg",
  "*.pdf",
  "*.doc",
  "*.docx",
  "*.ppt",
  "*.pptx",
  "*.xls",
  "*.xlsx"
];

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".heic", ".tiff",
  ".mp4", ".mov", ".mkv", ".avi", ".webm", ".wmv", ".flv",
  ".mp3", ".wav", ".flac", ".ogg", ".aac", ".m4a",
  ".zip", ".tar", ".gz", ".7z", ".rar", ".bz2", ".xz",
  ".exe", ".dll", ".so", ".dylib", ".a", ".o", ".obj", ".class",
  ".jar", ".war", ".wasm", ".bin", ".dat", ".db", ".sqlite",
  ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
  ".pyc", ".pyo"
]);

export async function computeWorkspaceStats(roots: string[]): Promise<WorkspaceStats> {
  const byExtension = new Map<string, ExtensionStats>();
  let totalLines = 0;
  let totalFiles = 0;

  for (const root of roots) {
    const ig = await createIgnore(root);
    await scanDir(root, root, ig, (ext, lines) => {
      totalLines += lines;
      totalFiles += 1;
      const current = byExtension.get(ext) ?? { lines: 0, files: 0 };
      current.lines += lines;
      current.files += 1;
      byExtension.set(ext, current);
    });
  }

  return { totalLines, totalFiles, byExtension };
}

async function createIgnore(root: string): Promise<Ignore> {
  const ig = ignore();

  for (const dir of DEFAULT_IGNORED_DIRS) {
    ig.add(`/${dir}`);
    ig.add(`/${dir}/**`);
    ig.add(`**/${dir}`);
    ig.add(`**/${dir}/**`);
  }
  for (const pattern of DEFAULT_IGNORED_FILE_PATTERNS) {
    ig.add(pattern);
  }

  try {
    const gitignorePath = path.join(root, ".gitignore");
    const content = await fs.readFile(gitignorePath, "utf8");
    ig.add(content);
  } catch {
    // No root .gitignore, keep defaults.
  }

  return ig;
}

async function scanDir(
  root: string,
  current: string,
  ig: Ignore,
  onTextFile: (ext: string, lines: number) => void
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
      await scanDir(root, absPath, ig, onTextFile);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }
    if (ig.ignores(relPath)) {
      continue;
    }

    const ext = normalizeExtension(entry.name);
    if (BINARY_EXTENSIONS.has(ext)) {
      continue;
    }

    const lines = await countTextLines(absPath);
    if (lines === null) {
      continue;
    }
    onTextFile(ext, lines);
  }
}

async function countTextLines(filePath: string): Promise<number | null> {
  let buf: Buffer;
  try {
    buf = await fs.readFile(filePath);
  } catch {
    return null;
  }

  if (buf.length === 0) {
    return 0;
  }
  if (isLikelyBinary(buf)) {
    return null;
  }

  let lines = 1;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 10) {
      lines += 1;
    }
  }
  return lines;
}

function isLikelyBinary(buf: Buffer): boolean {
  const sampleSize = Math.min(buf.length, 4096);
  let suspicious = 0;

  for (let i = 0; i < sampleSize; i += 1) {
    const byte = buf[i];
    if (byte === 0) {
      return true;
    }
    if (byte < 7 || (byte > 14 && byte < 32)) {
      suspicious += 1;
    }
  }

  return suspicious / sampleSize > 0.3;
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
