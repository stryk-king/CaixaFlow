import { readFileSync, readdirSync, existsSync } from "node:fs";
import { Script } from "node:vm";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const errors = [];
const root = process.cwd();
const html = readFileSync(join(root, "index.html"), "utf8");
const requiredFiles = [
  "auth.js", "public-registration.js", "functions/_lib/auth.js",
  "functions/api/config.js", "functions/api/account.js", "functions/api/admin/invites.js", "functions/api/admin/sellers.js",
  "functions/api/customers.js", "functions/api/receivables.js",
  "functions/api/registration-link.js", "functions/api/register/[token].js",
  "migrations/0002_seller_accounts_and_public_registration.sql",
  "migrations/0003_public_registration_rate_limits.sql",
];
for (const file of requiredFiles) if (!existsSync(join(root, file))) errors.push("Missing required file: " + file);

if (!html.trimStart().toLowerCase().startsWith("<!doctype html>")) errors.push("Missing HTML5 doctype");
if (!html.includes('<html lang="pt-BR">')) errors.push("Missing Portuguese document language");
if (!html.includes('name="viewport"')) errors.push("Missing responsive viewport");
if (!/<title>[^<]+<\/title>/i.test(html)) errors.push("Missing page title");
if (!html.includes('name="description"')) errors.push("Missing meta description");

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) errors.push("Duplicate HTML IDs: " + [...new Set(duplicates)].join(", "));
if (!html.includes('<script src="/auth.js"></script>')) errors.push("Supabase auth client is not loaded");
if (!html.includes('<script src="/public-registration.js"></script>')) errors.push("Public registration client is not loaded");
const htmlIds = new Set([...html.matchAll(/\\bid="([^"]+)"/g)].map((match) => match[1]));
const authClientSource = readFileSync(join(root, "auth.js"), "utf8");
for (const match of authClientSource.matchAll(/\\$\\("#([A-Za-z0-9_-]+)"\\)/g)) {
  if (!htmlIds.has(match[1])) errors.push("Missing HTML element used by auth.js: #" + match[1]);
}
const publicClientSource = readFileSync(join(root, "public-registration.js"), "utf8");
for (const match of publicClientSource.matchAll(/querySelector\\("#([A-Za-z0-9_-]+)"\\)/g)) {
  if (!htmlIds.has(match[1])) errors.push("Missing HTML element used by public-registration.js: #" + match[1]);
}
const deployWorkflow = readFileSync(join(root, ".github/workflows/deploy-cloudflare.yml"), "utf8");
for (const asset of ["index.html", "auth.js", "public-registration.js"]) {
  if (!deployWorkflow.includes(asset)) errors.push("Cloudflare deployment artifact is missing asset copy for " + asset);
}
if (!deployWorkflow.includes("test -s _site/auth.js") || !deployWorkflow.includes("test -s _site/public-registration.js")) {
  errors.push("Cloudflare deployment must assert that both client scripts are present in _site");
}

let cursor = 0, scriptCount = 0;
while ((cursor = html.indexOf("<script>", cursor)) !== -1) {
  const start = cursor + "<script>".length;
  const end = html.indexOf("</script>", start);
  if (end === -1) { errors.push("Unclosed inline script"); break; }
  scriptCount++;
  try { new Script(html.slice(start, end), { filename: "index.html:inline-script-" + scriptCount }); }
  catch (error) { errors.push("Inline JavaScript syntax error: " + error.message); }
  cursor = end + "</script>".length;
}
if (!scriptCount) errors.push("No inline application script found");

function collectJs(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectJs(path));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(path);
  }
  return files;
}
const jsFiles = [...collectJs(join(root, "functions")), join(root, "auth.js"), join(root, "public-registration.js")];
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ["--check", file], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) errors.push("JavaScript syntax error in " + file + ": " + (result.stderr || result.stdout).trim());
}

const auth = readFileSync(join(root, "functions/_lib/auth.js"), "utf8");
for (const required of ['header.alg === "HS256"', 'algorithm !== "ES256" && algorithm !== "RS256"',
  'claims.role === "authenticated"', "claims.iss === issuer", "claims.exp > now",
  "getSellerContext", "PLATFORM_OWNER_USER_ID"]) {
  if (!auth.includes(required)) errors.push("Supabase auth security check missing: " + required);
}
if (auth.includes("user_metadata.role") || auth.includes("claims.user_metadata")) errors.push("Do not grant roles from editable user metadata");
if (!auth.includes("verifiedUser.id.toLowerCase() !== claims.sub.toLowerCase()")) errors.push("HS256 verification must bind the token subject to the Supabase user response");

const receivables = readFileSync(join(root, "functions/api/receivables.js"), "utf8");
if (receivables.includes("CF-Access-Jwt-Assertion")) errors.push("Receivables endpoint still trusts Cloudflare Access identity");
if (!receivables.includes("getSellerContext")) errors.push("Receivables endpoint is not seller-workspace scoped");
if (!receivables.includes("WHERE r.workspace_id = ?")) errors.push("Receivables query is missing workspace scoping");

const account = readFileSync(join(root, "functions/api/account.js"), "utf8");
for (const required of ["seller_invites", "accepted_by_user_id IS NULL", "revoked_at IS NULL", "expires_at >", "INSERT INTO seller_accounts"]) {
  if (!account.includes(required)) errors.push("Seller onboarding protection missing: " + required);
}
const browserAuth = readFileSync(join(root, "auth.js"), "utf8");
const refreshBlock = browserAuth.split("async function refreshAccount()")[1]?.split("async function acceptInvite()")[0] || "";
if (refreshBlock.includes("caixaflow:auth-changed")) errors.push("Account refresh must not recursively dispatch auth-change events");
const publicRegistration = readFileSync(join(root, "functions/api/register/[token].js"), "utf8");
if (!publicRegistration.includes("public_registration_rate_limits")) errors.push("Public registration must use D1 rate limiting");
if (!publicRegistration.includes("s.subscription_status IN ('active','trialing')")) errors.push("Public customer registration must require an active/trialing seller");
for (const file of ["functions/api/customers.js", "functions/api/receivables.js", "functions/api/registration-link.js"]) {
  const source = readFileSync(join(root, file), "utf8");
  if (!source.includes('["active", "trialing"].includes(seller.account.subscription_status)')) {
    errors.push("Seller endpoint must enforce active/trialing subscription: " + file);
  }
}
const adminSellers = readFileSync(join(root, "functions/api/admin/sellers.js"), "utf8");
if (!adminSellers.includes("isPlatformAdmin") || !adminSellers.includes("admin_subscription_override") || !adminSellers.includes("reason")) {
  errors.push("Admin seller changes must be owner-only and audited with a reason");
}
if (publicRegistration.includes("FROM receivables") || publicRegistration.includes("amount_minor")) errors.push("Public registration must not expose receivable data");

const migration2 = readFileSync(join(root, "migrations/0002_seller_accounts_and_public_registration.sql"), "utf8");
for (const required of ["seller_accounts", "seller_invites", "public_registration_links", "public_registration_events"]) {
  if (!migration2.includes("CREATE TABLE IF NOT EXISTS " + required)) errors.push("Migration 0002 missing table: " + required);
}
const migration3 = readFileSync(join(root, "migrations/0003_public_registration_rate_limits.sql"), "utf8");
if (!migration3.includes("public_registration_rate_limits")) errors.push("Migration 0003 missing rate-limit storage");

for (const file of ["auth.js", "public-registration.js", "functions/_lib/auth.js"]) {
  const content = readFileSync(join(root, file), "utf8");
  if (/sb_secret_[A-Za-z0-9_-]+|service_role.{0,30}[A-Za-z0-9_-]{20,}/i.test(content)) errors.push("Possible Supabase secret committed in " + file);
}
if (errors.length) {
  for (const error of errors) console.error("FAIL:", error);
  process.exit(1);
}
console.log("CaixaFlow static, syntax and tenant-security checks passed.");
