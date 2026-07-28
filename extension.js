// VS Code entry point. Registers a document formatter for KeyQL that delegates
// to the dependency-free logic in formatter.js.

"use strict";

const vscode = require("vscode");
const { formatDocument } = require("./formatter");

function activate(context) {
  const provider = {
    provideDocumentFormattingEdits(document, options) {
      try {
        const unit = options.insertSpaces
          ? " ".repeat(options.tabSize || 4)
          : "\t";
        const text = document.getText();
        const formatted = formatDocument(text, unit);
        if (formatted === text) return [];
        const fullRange = new vscode.Range(
          document.positionAt(0),
          document.positionAt(text.length)
        );
        return [vscode.TextEdit.replace(fullRange, formatted)];
      } catch (err) {
        // Never corrupt the document on an unexpected input — just do nothing.
        console.error("KeyQL formatter error:", err);
        return [];
      }
    },
  };

  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider("keql", provider)
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
