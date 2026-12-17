import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const html = readFileSync("index.html", "utf8");
const fail = (message) => { console.error("FAIL:", message); process.exitCode = 1; };
if (!/^<!doctype html>/i.test(html.trim())) fail("Missing HTML5 doctype");
if (!/<html[^>]+lang=/i.test(html)) fail("Missing document language");
if (!/<meta[^>]+name=["']viewport["']/i.test(html)) fail("Missing responsive viewport");
if (!/<title>[^<]+<\/title>/i.test(html)) fail("Missing page title");
if (!/<meta[^>]+name=["']description["']/i.test(html)) fail("Missing meta description");

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) fail("Duplicate HTML IDs: " + [...new Set(duplicates)].join(", "));

const scripts = [...html.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi)].map((m) => m[1]);
if (!scripts.length) fail("No inline application script found");
for (const [index, source] of scripts.entries()) {
  try { new Script(source, { filename: "index.html:inline-script-" + (index + 1) }); }
  catch (error) { fail("JavaScript syntax error: " + error.message); }
}

const externalTargets = [...html.matchAll(/<a\\b([^>]*)target=["']_blank["']([^>]*)>/gi)];
for (const match of externalTargets) {
  const attrs = match[1] + match[2];
  if (!/rel=["'][^"']*noopener[^"']*["']/i.test(attrs)) fail("External target=_blank link missing rel=noopener");
}
if (process.exitCode) process.exit(process.exitCode);
console.log("HTML and inline JavaScript checks passed.");
