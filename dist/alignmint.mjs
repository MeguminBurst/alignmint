// src/cli.ts
import { statSync, readFileSync, realpathSync } from "node:fs";
import { basename } from "node:path";

// src/check.ts
var byteLimit = 1024 * 1024;
function type(x) {
  return x === null ? "null" : Array.isArray(x) ? "array" : typeof x;
}
function parseValue(text) {
  if (new TextEncoder().encode(text).length > byteLimit) throw Error("文件不能超过 1 MiB");
  text = text.replace(/^\uFEFF/, "");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error("JSON 格式错误，请检查引号、括号和逗号");
  }
  const stack = [];
  let nodes = 0;
  for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]|[^\s,:\[\]{}"]+/g)) {
    const t = m[0];
    if (t === "}" || t === "]") {
      stack.pop();
      continue;
    }
    if (t.startsWith('"') && t.endsWith(":")) {
      const key = JSON.parse(t.slice(0, -1));
      if (key.length > 128) throw Error("单个键名不能超过 128 个 UTF-16 码元");
      const keys = stack.at(-1);
      if (keys.has(key)) throw Error("同一对象中有重复键 " + JSON.stringify(key));
      keys.add(key);
      continue;
    }
    if (++nodes > 1e4) throw Error("每个语言包至多包含 10,000 个值");
    if (t === "{" || t === "[") {
      stack.push(/* @__PURE__ */ new Set());
      if (stack.length > 20) throw Error("对象和数组嵌套不能超过 20 层");
    } else if (/^[0-9-]/.test(t) && (!Number.isFinite(Number(t)) || Math.abs(Number(t)) > Number.MAX_SAFE_INTEGER))
      throw Error("数字超出支持范围");
  }
  return value;
}
function parsePack(text) {
  const v = parseValue(text);
  if (type(v) !== "object") throw Error("语言包根节点必须是 JSON 对象");
  return v;
}
function decode(bytes) {
  if (bytes.length > byteLimit) throw Error("文件不能超过 1 MiB");
  let input;
  try {
    input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw Error("文件必须采用 UTF-8 编码");
  }
  return parsePack(input);
}
function join(path, key) {
  return path + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
}
function tokens(s) {
  const pattern = /(?<!\{)(\{\{?)\s*([_\p{L}][\p{L}\p{N}_.-]*|[0-9]+)\s*(\}\}?)(?!\})/gu;
  return Array.from(s.matchAll(pattern)).filter((m) => m[1].length === m[3].length).map((m) => m[1] + m[2] + m[3]);
}
function difference(left, right) {
  const counts = /* @__PURE__ */ new Map();
  for (const t of right) counts.set(t, (counts.get(t) ?? 0) + 1);
  return left.filter((t) => {
    const n = counts.get(t) ?? 0;
    if (!n) return true;
    counts.set(t, n - 1);
    return false;
  });
}
function compare(base, target, ignored = /* @__PURE__ */ new Set()) {
  const issues = [];
  function visit(a, b, path) {
    if (ignored.has(path)) return;
    const add = (kind, missing = [], extra = []) => issues.push({ path, kind, missing, extra });
    if (a === void 0) add("extra");
    else if (b === void 0) add("missing");
    else if (type(a) !== type(b)) add("type");
    else if (typeof a === "string" && typeof b === "string") {
      const l = tokens(a), r = tokens(b), missing = difference(l, r), extra = difference(r, l);
      if (missing.length || extra.length) add("tokens", missing, extra);
    } else if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) add("length");
      else a.forEach((v, i) => visit(v, b[i], join(path, String(i))));
    } else if (a && typeof a === "object") {
      const l = a, r = b;
      for (const k of /* @__PURE__ */ new Set([...Object.keys(l), ...Object.keys(r)]))
        visit(
          Object.hasOwn(l, k) ? l[k] : void 0,
          Object.hasOwn(r, k) ? r[k] : void 0,
          join(path, k)
        );
    }
  }
  visit(base, target, "");
  return issues;
}
function parts(path) {
  if (!path.startsWith("/") || /~(?![01])/.test(path)) throw Error("无效的 JSON Pointer");
  return path.slice(1).split("/").map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~"));
}
var fileCount = 8;
function report(base, targets, ignored = []) {
  if (!targets.length || targets.length > fileCount) throw Error("请选择 1 至 8 个译文文件");
  const names = [base, ...targets].map((f) => f.name);
  if (new Set(names).size !== names.length) throw Error("语言包文件名必须互不相同");
  const rules = new Set(ignored);
  for (const path of rules) parts(path);
  const results = targets.map((t) => ({ name: t.name, issues: compare(base.data, t.data, rules) }));
  return {
    base: base.name,
    ignored: [...rules],
    total: results.reduce((n, r) => n + r.issues.length, 0),
    results
  };
}

// src/cli.ts
var usage = "Usage: node dist/alignmint.mjs BASE.json TARGET.json [TARGET.json ...] [--json] [--check] [--ignore=/exact/pointer]";
function load(path) {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > byteLimit) throw Error("Expected a regular file of at most 1 MiB");
    return { name: basename(path), data: decode(readFileSync(path)) };
  } catch (e) {
    throw Error(JSON.stringify(path) + ": " + e.message);
  }
}
function run(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const flags = /* @__PURE__ */ new Set(), files = [], ignored = [];
  let positional = false;
  for (const arg of args) {
    if (!positional && arg === "--") {
      positional = true;
      continue;
    }
    if (positional || !arg.startsWith("-")) files.push(arg);
    else if (arg.startsWith("--ignore=")) ignored.push(arg.slice("--ignore=".length));
    else if (!["--json", "--check"].includes(arg) || flags.has(arg))
      throw Error("Invalid or repeated flag: " + JSON.stringify(arg));
    else flags.add(arg);
  }
  if (files.length < 2 || files.length > 1 + fileCount) throw Error(usage);
  const input = files.map(load);
  if (new Set(files.map((f) => realpathSync(f))).size !== files.length)
    throw Error("Input files must be distinct");
  if (new Set(input.map((t) => t.name)).size !== files.length)
    input.forEach((t, i) => {
      t.name = "[" + (i + 1) + "] " + t.name;
    });
  const result = report(input[0], input.slice(1), ignored);
  if (flags.has("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(
      JSON.stringify(result.base) + " → " + result.results.length + " targets, " + result.total + " issues"
    );
    if (ignored.length) console.log("Ignored pointers: " + JSON.stringify(result.ignored));
    for (const { name, issues } of result.results) {
      console.log("  " + JSON.stringify(name) + " (" + issues.length + ")");
      for (const issue of issues)
        console.log(
          "    " + issue.kind + " " + JSON.stringify(issue.path) + (issue.kind === "tokens" ? " missing=" + JSON.stringify(issue.missing) + " extra=" + JSON.stringify(issue.extra) : "")
        );
    }
  }
  if (flags.has("--check") && result.total) process.exitCode = 2;
}
try {
  run(process.argv.slice(2));
} catch (e) {
  console.error("AlignMint: " + e.message);
  process.exitCode = 1;
}
