import * as vscode from "vscode";
import { ExtensionStats, WorkspaceStats, computeWorkspaceStats } from "./stats";

type NodeKind = "summary" | "group" | "ext";

interface StatsNode {
  kind: NodeKind;
  label: string;
  description?: string;
  tooltip?: string;
  ext?: string;
}

class CodeStatisticsProvider implements vscode.TreeDataProvider<StatsNode> {
  private readonly emitter = new vscode.EventEmitter<StatsNode | undefined | null | void>();
  readonly onDidChangeTreeData = this.emitter.event;

  private loading = false;
  private errorText: string | null = null;
  private stats: WorkspaceStats | null = null;
  private selectedExts = new Set<string>();

  refresh(): void {
    void this.recompute();
  }

  selectAll(): void {
    if (!this.stats) {
      return;
    }
    this.selectedExts = new Set(this.stats.byExtension.keys());
    this.emitter.fire();
  }

  clearAll(): void {
    this.selectedExts.clear();
    this.emitter.fire();
  }

  toggleExtension(ext: string): void {
    if (this.selectedExts.has(ext)) {
      this.selectedExts.delete(ext);
    } else {
      this.selectedExts.add(ext);
    }
    this.emitter.fire();
  }

  async recompute(): Promise<void> {
    this.loading = true;
    this.errorText = null;
    this.emitter.fire();

    try {
      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length === 0) {
        this.stats = null;
        this.errorText = "Open a workspace folder to view stats.";
        return;
      }

      const roots = folders.map((f) => f.uri.fsPath);
      this.stats = await computeWorkspaceStats(roots);

      const nextSelected = new Set<string>();
      const hadSelection = this.selectedExts.size > 0;
      for (const ext of this.stats.byExtension.keys()) {
        if (!hadSelection || this.selectedExts.has(ext)) {
          nextSelected.add(ext);
        }
      }
      this.selectedExts = nextSelected;
    } catch (error) {
      this.stats = null;
      this.errorText = `Failed to compute stats: ${asErrorMessage(error)}`;
    } finally {
      this.loading = false;
      this.emitter.fire();
    }
  }

  getTreeItem(element: StatsNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      element.label,
      element.kind === "group" ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None
    );
    item.description = element.description;
    item.tooltip = element.tooltip;

    if (element.kind === "summary") {
      item.iconPath = new vscode.ThemeIcon("list-ordered");
      return item;
    }

    if (element.kind === "group") {
      item.iconPath = new vscode.ThemeIcon("symbol-namespace");
      return item;
    }

    const selected = element.ext ? this.selectedExts.has(element.ext) : false;
    item.iconPath = new vscode.ThemeIcon(selected ? "pass-filled" : "circle-outline");
    item.contextValue = "codeStatExt";
    item.command = {
      command: "codeStatistics.toggleExtension",
      title: "Toggle Extension",
      arguments: [element.ext]
    };
    return item;
  }

  async getChildren(element?: StatsNode): Promise<StatsNode[]> {
    if (this.loading) {
      return [{ kind: "summary", label: "Scanning workspace..." }];
    }

    if (this.errorText) {
      return [{ kind: "summary", label: this.errorText }];
    }

    if (!this.stats) {
      return [{ kind: "summary", label: "No data yet. Click refresh." }];
    }

    if (!element) {
      const selected = summarizeSelected(this.stats.byExtension, this.selectedExts);
      const allLines = this.stats.totalLines;
      const allFiles = this.stats.totalFiles;

      return [
        {
          kind: "summary",
          label: `Selected Lines: ${formatNumber(selected.lines)}`,
          description: `${formatNumber(selected.files)} files`
        },
        {
          kind: "summary",
          label: `All Lines: ${formatNumber(allLines)}`,
          description: `${formatNumber(allFiles)} files`
        },
        {
          kind: "group",
          label: "File Types",
          description: `${formatNumber(this.selectedExts.size)}/${formatNumber(this.stats.byExtension.size)} selected`
        }
      ];
    }

    if (element.kind === "group") {
      const entries = Array.from(this.stats.byExtension.entries()).sort((a, b) => b[1].lines - a[1].lines);
      if (entries.length === 0) {
        return [{ kind: "summary", label: "No countable text files found." }];
      }

      return entries.map(([ext, s]) => toExtNode(ext, s));
    }

    return [];
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new CodeStatisticsProvider();

  const view = vscode.window.createTreeView("codeStatisticsView", {
    treeDataProvider: provider,
    showCollapseAll: false
  });

  context.subscriptions.push(
    view,
    vscode.commands.registerCommand("codeStatistics.refresh", () => provider.refresh()),
    vscode.commands.registerCommand("codeStatistics.toggleExtension", (arg?: string | StatsNode) => {
      if (typeof arg === "string" && arg.length > 0) {
        provider.toggleExtension(arg);
        return;
      }
      if (arg && typeof arg === "object" && typeof arg.ext === "string" && arg.ext.length > 0) {
        provider.toggleExtension(arg.ext);
      }
    }),
    vscode.commands.registerCommand("codeStatistics.selectAllExtensions", () => provider.selectAll()),
    vscode.commands.registerCommand("codeStatistics.clearAllExtensions", () => provider.clearAll()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => provider.refresh()),
    vscode.workspace.onDidSaveTextDocument(() => provider.refresh())
  );

  provider.refresh();
}

export function deactivate(): void {}

function summarizeSelected(byExt: Map<string, ExtensionStats>, selected: Set<string>): { lines: number; files: number } {
  let lines = 0;
  let files = 0;
  for (const [ext, stats] of byExt.entries()) {
    if (!selected.has(ext)) {
      continue;
    }
    lines += stats.lines;
    files += stats.files;
  }
  return { lines, files };
}

function toExtNode(ext: string, stats: ExtensionStats): StatsNode {
  return {
    kind: "ext",
    ext,
    label: formatExtensionDisplay(ext),
    description: `${formatNumber(stats.lines)} lines · ${formatNumber(stats.files)} files`,
    tooltip: `${formatExtensionDisplay(ext)}: ${formatNumber(stats.lines)} lines across ${formatNumber(stats.files)} files. Click to include/exclude.`
  };
}

function formatExtensionDisplay(ext: string): string {
  if (ext === "[no-ext]") {
    return "NO EXT";
  }
  return ext.startsWith(".") ? ext.slice(1).toUpperCase() : ext.toUpperCase();
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function asErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
