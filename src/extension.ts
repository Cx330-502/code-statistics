import * as vscode from "vscode";
import { computeWorkspaceStats, ExtensionStats } from "./stats";

type NodeKind = "summary" | "group" | "ext";

interface StatsNode {
  kind: NodeKind;
  label: string;
  description?: string;
  tooltip?: string;
  ext?: string;
  lines?: number;
  files?: number;
}

class CodeStatisticsProvider implements vscode.TreeDataProvider<StatsNode> {
  private readonly emitter = new vscode.EventEmitter<StatsNode | undefined | null | void>();
  readonly onDidChangeTreeData = this.emitter.event;

  private loading = false;
  private summaryNode: StatsNode | null = null;
  private extNodes: StatsNode[] = [];
  private errorText: string | null = null;

  refresh(): void {
    void this.recompute();
  }

  async recompute(): Promise<void> {
    this.loading = true;
    this.errorText = null;
    this.emitter.fire();

    try {
      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length === 0) {
        this.summaryNode = null;
        this.extNodes = [];
        this.errorText = "Open a workspace folder to view stats.";
        return;
      }

      const roots = folders.map((f) => f.uri.fsPath);
      const stats = await computeWorkspaceStats(roots);

      this.summaryNode = {
        kind: "summary",
        label: `Total Lines: ${formatNumber(stats.totalLines)}`,
        description: `${formatNumber(stats.totalFiles)} files`,
        tooltip: `Counted ${formatNumber(stats.totalFiles)} files across ${roots.length} workspace folder(s).`
      };

      this.extNodes = Array.from(stats.byExtension.entries())
        .sort((a, b) => b[1].lines - a[1].lines)
        .map(([ext, s]) => toExtNode(ext, s));
    } catch (error) {
      this.summaryNode = null;
      this.extNodes = [];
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
    } else if (element.kind === "group") {
      item.iconPath = new vscode.ThemeIcon("symbol-namespace");
    } else {
      item.iconPath = new vscode.ThemeIcon("file-code");
    }
    return item;
  }

  async getChildren(element?: StatsNode): Promise<StatsNode[]> {
    if (this.loading) {
      return [{ kind: "summary", label: "Scanning workspace...", description: "" }];
    }
    if (this.errorText) {
      return [{ kind: "summary", label: this.errorText, description: "" }];
    }
    if (!this.summaryNode) {
      return [{ kind: "summary", label: "No data yet. Click refresh.", description: "" }];
    }

    if (!element) {
      return [
        this.summaryNode,
        {
          kind: "group",
          label: "By Extension",
          description: `${this.extNodes.length} types`
        }
      ];
    }

    if (element.kind === "group") {
      if (this.extNodes.length === 0) {
        return [{ kind: "summary", label: "No countable files found.", description: "" }];
      }
      return this.extNodes;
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
    vscode.workspace.onDidChangeWorkspaceFolders(() => provider.refresh()),
    vscode.workspace.onDidSaveTextDocument(() => provider.refresh())
  );

  provider.refresh();
}

export function deactivate(): void {}

function toExtNode(ext: string, stats: ExtensionStats): StatsNode {
  return {
    kind: "ext",
    label: ext,
    description: `${formatNumber(stats.lines)} lines`,
    tooltip: `${ext}: ${formatNumber(stats.lines)} lines across ${formatNumber(stats.files)} files.`,
    ext,
    lines: stats.lines,
    files: stats.files
  };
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
