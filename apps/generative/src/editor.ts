// Code editor (CodeMirror 6), styled to match the app.
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { indentWithTab } from "@codemirror/commands";

const theme = EditorView.theme(
  {
    "&": { color: "var(--cm-text)", backgroundColor: "var(--panel)", height: "100%", fontSize: "12.5px" },
    ".cm-content": { fontFamily: "var(--mono)", caretColor: "var(--cm-strong)", padding: "14px 0" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "20px" },
    ".cm-gutters": { backgroundColor: "var(--panel)", color: "var(--cm-gutter)", border: "none" },
    ".cm-activeLine": { backgroundColor: "var(--cm-active)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--cm-active)", color: "var(--text2)" },
    "&.cm-focused .cm-cursor": { borderLeftColor: "var(--cm-strong)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--cm-sel) !important" },
    ".cm-tooltip": { backgroundColor: "var(--raised)", border: "1px solid var(--line2)", color: "var(--text)" },
    ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--text)", color: "var(--bg)" },
    ".cm-matchingBracket": { backgroundColor: "var(--cm-sel)", outline: "none" },
  },
  { dark: false },
);

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.moduleKeyword, t.controlKeyword, t.definitionKeyword], color: "var(--cm-strong)", fontWeight: "500" },
  { tag: [t.string, t.number, t.bool, t.null], color: "var(--cm-string)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--cm-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--cm-fn)" },
  { tag: [t.typeName, t.className], color: "var(--cm-type)" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "var(--cm-punc)" },
]);

export function createEditor(parent: HTMLElement, doc: string, onChange: (code: string) => void): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        javascript({ typescript: true }),
        theme,
        syntaxHighlighting(highlight),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange(u.state.doc.toString());
        }),
      ],
    }),
  });
}

export function setCode(view: EditorView, code: string) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
}
