# Code Statistics

`Code Statistics` adds a collapsible view under VS Code Explorer to show:

- Total code lines in the current workspace.
- Total counted files.
- Line counts grouped by file extension.

## Behavior

- Uses workspace root `.gitignore` rules when present.
- Also ignores common generated/cache directories by default, including:
  - `.git`, `node_modules`, `dist`, `build`, `out`, `coverage`
  - `.cache`, `.next`, `.nuxt`, `.turbo`
  - `.idea`, `.vscode`, `__pycache__`, `.venv`, `venv`, `target`, `tmp`

## Usage

1. Open a folder/workspace in VS Code.
2. Open the Explorer panel.
3. Expand `Code Statistics`.
4. Click refresh in the view title to re-scan.
