import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const html = readFileSync("index.html", "utf8");
const errors = [];
if (!html.trimStart().toLowerCase().startsWith("<!doctype html>")) errors.push("Missing HTML5 doctype");
if (!html.includes("<html lang=")) errors.push("Missing document language");
if (!html.includes('name="viewport"')) errors.push("Missing responsive viewport");
if (!/<title>[^<]+<\/title>/i.test(html)) errors.push("Missing page title");
if (!html.includes('name="description"')) errors.push("Missing meta description");

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) errors.push("Duplicate HTML IDs: " + [...new Set(duplicates)].join(", "));

const openTag = "<script>";
const closeTag = "</script>";
let cursor = 0;
let scriptCount = 0;
while ((cursor = html.indexOf(openTag, cursor)) !== -1) {
  const start = cursor + openTag.length;
  const end = html.indexOf(closeTag, start);
  if (end === -1) { errors.push("Unclosed inline script"); break; }
  scriptCount++;
  try { new Script(html.slice(start, end), { filename: "index.html:inline-script-" + scriptCount }); }
  catch (error) { errors.push("JavaScript syntax error: " + error.message); }
  cursor = end + closeTag.length;
}
if (!scriptCount) errors.push("No inline application script found");

try {
  const api = readFileSync("functions/api/receivables.js", "utf8");
  const normalized = api.replace("export async function onRequest", "async function onRequest");
  new Script(normalized, { filename: "functions/api/receivables.js" });
  if (!api.includes('const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]')) errors.push("Access JWT audience must accept string or array claims");
  const handlerStart = api.indexOf("export async function onRequest(context)");
  const callbackAt = api.indexOf('searchParams.get("login") === "1"', handlerStart);
  const jwtCheckAt = api.indexOf("verifyAccessJwt(request, env)", handlerStart);
  if (callbackAt === -1 || jwtCheckAt === -1 || callbackAt > jwtCheckAt) errors.push("Access login callback must redirect before API JWT validation");
} catch (error) {
  errors.push("Pages Function JavaScript syntax error: " + error.message);
}

try {
  const migration = readFileSync("migrations/0002_seller_accounts_and_public_registration.sql", "utf8");
  for (const required of [
    "CREATE TABLE IF NOT EXISTS seller_accounts",
    "CREATE TABLE IF NOT EXISTS seller_invites",
    "CREATE TABLE IF NOT EXISTS public_registration_links",
    "CREATE TABLE IF NOT EXISTS public_registration_events",
    "idx_customers_workspace_phone",
    "subscription_status",
    "billing_subscription_id"
  ]) {
    if (!migration.includes(required)) errors.push("Seller migration missing: " + required);
  }
  if (!migration.includes("FOREIGN KEY (workspace_id) REFERENCES workspaces(id)")) {
    errors.push("Seller migration must scope seller data to a workspace");
  }
} catch (error) {
  errors.push("Seller migration validation failed: " + error.message);
}

if (errors.length) {
  for (const error of errors) console.error("FAIL:", error);
  process.exit(1);
}
console.log("HTML and inline JavaScript checks passed.");
