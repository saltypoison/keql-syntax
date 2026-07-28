// KeyQL formatter — pure logic, no VS Code dependency (so it can be unit-tested
// with plain Node). extension.js wires this into the editor.
//
// Formatting rules:
//   * Uppercase boolean/proximity operators (and -> AND, near -> NEAR).
//   * No whitespace around property/comparison operators (author:"x", size>=10).
//   * Single space between free-text terms.
//   * Grouped ( ... ) and top-level AND/OR chains break across indented lines.
//   * Full-line // comments and blank lines are preserved between queries.

"use strict";

const LOGICAL = new Set(["AND", "OR", "NOT"]);
const CALLS = new Set(["NEAR", "ONEAR", "XRANK", "WORDS"]);

/** Break a query string into tokens. */
function tokenize(s) {
  const toks = [];
  const n = s.length;
  const opStart = new Set([":", "=", "<", ">"]);
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let text = '"';
      while (j < n) {
        if (s[j] === "\\" && j + 1 < n) {
          text += s[j] + s[j + 1];
          j += 2;
          continue;
        }
        text += s[j];
        if (s[j] === '"') {
          j++;
          break;
        }
        j++;
      }
      toks.push({ type: "string", text });
      i = j;
      continue;
    }
    if (c === "(") {
      toks.push({ type: "lparen", text: "(" });
      i++;
      continue;
    }
    if (c === ")") {
      toks.push({ type: "rparen", text: ")" });
      i++;
      continue;
    }
    if (c === ",") {
      toks.push({ type: "comma", text: "," });
      i++;
      continue;
    }
    if (opStart.has(c)) {
      const two = s.substr(i, 2);
      if (two === "<>" || two === "<=" || two === ">=") {
        toks.push({ type: "op", text: two });
        i += 2;
        continue;
      }
      toks.push({ type: "op", text: c });
      i++;
      continue;
    }
    // A bare word: run until whitespace or a special character.
    let j = i;
    let text = "";
    while (j < n) {
      const cc = s[j];
      if (
        /\s/.test(cc) ||
        cc === '"' ||
        cc === "(" ||
        cc === ")" ||
        cc === "," ||
        opStart.has(cc)
      ) {
        break;
      }
      text += cc;
      j++;
    }
    const up = text.toUpperCase();
    if (LOGICAL.has(up)) toks.push({ type: "logical", text: up });
    else if (CALLS.has(up)) toks.push({ type: "call", text: up });
    else toks.push({ type: "word", text });
    i = j;
  }
  return toks;
}

/** Index of the rparen matching the lparen at `start`, or -1. */
function matchClose(tokens, start) {
  let depth = 0;
  for (let k = start; k < tokens.length; k++) {
    if (tokens[k].type === "lparen") depth++;
    else if (tokens[k].type === "rparen") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** Split tokens at depth-0 AND/OR into segments carrying their connector. */
function splitSegments(tokens) {
  const segs = [];
  let cur = [];
  let connector = null;
  let depth = 0;
  for (const t of tokens) {
    if (t.type === "lparen") depth++;
    else if (t.type === "rparen") depth--;
    if (
      depth === 0 &&
      t.type === "logical" &&
      (t.text === "AND" || t.text === "OR")
    ) {
      segs.push({ connector, tokens: cur });
      cur = [];
      connector = t.text;
      continue;
    }
    cur.push(t);
  }
  segs.push({ connector, tokens: cur });
  return segs;
}

function needSpace(prev, cur) {
  if (cur.type === "comma") return false;
  if (prev.type === "comma") return true;
  if (cur.type === "op" || prev.type === "op") return false;
  if (cur.type === "rparen" || prev.type === "lparen") return false;
  if (cur.type === "lparen") return prev.type !== "call";
  return true;
}

/** Render a token list on a single line with normalized spacing. */
function renderInline(tokens) {
  let out = "";
  for (let i = 0; i < tokens.length; i++) {
    if (i > 0 && needSpace(tokens[i - 1], tokens[i])) out += " ";
    out += tokens[i].text;
  }
  return out;
}

/**
 * Render one segment's tokens, breaking any grouping `( … )` across indented
 * lines. A broken group's opening `(` sits on its own line; whatever precedes
 * it (e.g. `author:` or a connector) goes on the line above. Call parens
 * (`NEAR(…)`, `WORDS(…)`) and single-item groups stay inline.
 * `prefix` (connector + any NOT) is emitted on the first line only.
 */
function renderSegment(prefix, body, level, unit) {
  const pad = unit.repeat(level);
  const lines = [];
  let buf = [];
  let started = false;
  const emitInline = () => {
    const line = (started ? "" : prefix) + renderInline(buf);
    lines.push((pad + line).replace(/\s+$/, ""));
    started = true;
    buf = [];
  };

  let i = 0;
  while (i < body.length) {
    const t = body[i];
    const isCallParen =
      t.type === "lparen" && i > 0 && body[i - 1].type === "call";
    if (t.type === "lparen" && !isCallParen) {
      const close = matchClose(body, i);
      if (close === -1) {
        buf.push(t); // unbalanced — leave inline rather than lose tokens
        i++;
        continue;
      }
      const innerLines = formatExpr(body.slice(i + 1, close), level + 1, unit);
      if (innerLines.length <= 1) {
        // Single-item group: keep the whole `( … )` on one line.
        for (let k = i; k <= close; k++) buf.push(body[k]);
        i = close + 1;
        continue;
      }
      // Breaking group: emit any lead-in on its own line, then "(" alone.
      const lead = (started ? "" : prefix) + renderInline(buf);
      if (lead.trim() !== "") lines.push((pad + lead).replace(/\s+$/, ""));
      started = true;
      buf = [];
      lines.push(pad + "(");
      for (const l of innerLines) lines.push(l);
      lines.push(pad + ")");
      i = close + 1;
      continue;
    }
    if (isCallParen) {
      const close = matchClose(body, i);
      if (close !== -1) {
        for (let k = i; k <= close; k++) buf.push(body[k]);
        i = close + 1;
        continue;
      }
    }
    buf.push(t);
    i++;
  }
  if (buf.length || !started) emitInline();
  return lines;
}

/** Format an expression's tokens into indented lines. */
function formatExpr(tokens, level, unit) {
  const lines = [];
  for (const seg of splitSegments(tokens)) {
    const conn = seg.connector ? seg.connector + " " : "";
    let body = seg.tokens.slice();
    let notPrefix = "";
    while (body.length && body[0].type === "logical" && body[0].text === "NOT") {
      notPrefix += "NOT ";
      body = body.slice(1);
    }
    for (const l of renderSegment(conn + notPrefix, body, level, unit)) {
      lines.push(l);
    }
  }
  return lines;
}

/** Format a single query string into (possibly multi-line) text. */
function formatQuery(query, unit) {
  return formatExpr(tokenize(query), 0, unit || "    ").join("\n");
}

/**
 * Format a whole document: blank lines and full-line // comments pass through,
 * consecutive query lines are joined and reflowed.
 */
function formatDocument(text, unit) {
  unit = unit || "    ";
  const lines = text.split(/\r?\n/);
  const out = [];
  let buf = [];
  const flush = () => {
    if (buf.length) {
      const q = buf.join(" ").trim();
      if (q) out.push(...formatExpr(tokenize(q), 0, unit));
      buf = [];
    }
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") {
      flush();
      out.push("");
      continue;
    }
    if (trimmed.startsWith("//")) {
      flush();
      out.push(trimmed);
      continue;
    }
    buf.push(trimmed);
  }
  flush();
  return out.join("\n");
}

module.exports = { tokenize, formatQuery, formatDocument, formatExpr };
