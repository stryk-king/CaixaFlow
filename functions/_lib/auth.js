const encoder = new TextEncoder();
let jwksCache = { issuer: "", expiresAt: 0, keys: [] };

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  },
});

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}

export function supabaseConfig(env) {
  const rawUrl = env.SUPABASE_URL;
  const anonKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  if (!rawUrl || !anonKey) return null;
  try {
    const url = new URL(String(rawUrl));
    if (url.protocol !== "https:" && url.hostname !== "localhost") return null;
    return { url: url.origin, anonKey: String(anonKey) };
  } catch {
    return null;
  }
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value) {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

export function randomToken(bytes = 32) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return [...value].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validClaims(claims, issuer) {
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return claims.iss === issuer &&
    audiences.includes("authenticated") &&
    claims.role === "authenticated" &&
    typeof claims.sub === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub) &&
    Number.isFinite(claims.exp) && claims.exp > now &&
    (!Number.isFinite(claims.nbf) || claims.nbf <= now) &&
    (!Number.isFinite(claims.iat) || claims.iat <= now + 60);
}

async function loadJwks(issuer, force = false) {
  if (!force && jwksCache.issuer === issuer && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const endpoint = issuer.replace(/\/auth\/v1$/, "") + "/auth/v1/.well-known/jwks.json";
  const response = await fetch(endpoint, { headers: { accept: "application/json" }, cf: { cacheTtl: 300, cacheEverything: true } });
  if (!response.ok) throw new Error("Supabase signing keys are unavailable");
  const data = await response.json();
  if (!Array.isArray(data.keys)) throw new Error("Supabase returned an invalid signing-key set");
  jwksCache = { issuer, expiresAt: Date.now() + 5 * 60 * 1000, keys: data.keys };
  return data.keys;
}

async function verifyAsymmetric(parts, header, issuer) {
  const algorithm = header.alg;
  if (algorithm !== "ES256" && algorithm !== "RS256") return false;
  let keys = await loadJwks(issuer);
  let jwk = keys.find((key) => key.kid === header.kid && (!key.alg || key.alg === algorithm) &&
    (!key.use || key.use === "sig") && (!key.key_ops || key.key_ops.includes("verify")));
  if (!jwk) {
    keys = await loadJwks(issuer, true);
    jwk = keys.find((key) => key.kid === header.kid && (!key.alg || key.alg === algorithm) &&
      (!key.use || key.use === "sig") && (!key.key_ops || key.key_ops.includes("verify")));
  }
  if (!jwk) return false;

  let key, verifyAlgorithm;
  if (algorithm === "ES256" && jwk.kty === "EC" && jwk.crv === "P-256") {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    verifyAlgorithm = { name: "ECDSA", hash: "SHA-256" };
  } else if (algorithm === "RS256" && jwk.kty === "RSA") {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    verifyAlgorithm = { name: "RSASSA-PKCS1-v1_5" };
  } else {
    return false;
  }

  const signed = encoder.encode(parts[0] + "." + parts[1]);
  return crypto.subtle.verify(verifyAlgorithm, key, decodeBase64Url(parts[2]), signed);
}

async function verifyWithAuthServer(config, token) {
  const response = await fetch(config.url + "/auth/v1/user", {
    headers: { apikey: config.anonKey, authorization: "Bearer " + token, accept: "application/json" },
  });
  if (!response.ok) return null;
  const user = await response.json();
  if (!user || typeof user.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) return null;
  return { id: user.id, email: typeof user.email === "string" ? user.email : null };
}

export async function getAuthenticatedUser(request, env) {
  const config = supabaseConfig(env);
  if (!config) return null;
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  const parts = match[1].split(".");
  if (parts.length !== 3) return null;

  let header, claims;
  try {
    header = decodeJsonPart(parts[0]);
    claims = decodeJsonPart(parts[1]);
  } catch {
    return null;
  }

  const issuer = config.url + "/auth/v1";
  if (!validClaims(claims, issuer)) return null;

  try {
    if (header.alg === "HS256") {
      const verifiedUser = await verifyWithAuthServer(config, match[1]);
      if (!verifiedUser || verifiedUser.id.toLowerCase() !== claims.sub.toLowerCase()) return null;
      return verifiedUser;
    }
    const valid = await verifyAsymmetric(parts, header, issuer);
    if (!valid) return null;
    return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
  } catch (error) {
    console.error("Supabase token verification failed", error);
    return null;
  }
}

export function isPlatformAdmin(user, env) {
  return !!user && !!env.PLATFORM_OWNER_USER_ID &&
    user.id.toLowerCase() === String(env.PLATFORM_OWNER_USER_ID).trim().toLowerCase();
}

export async function getSellerContext(db, user, env) {
  if (env && isPlatformAdmin(user, env)) return null;
  const account = await db.prepare(
    `SELECT user_id, workspace_id, display_name, subscription_plan, subscription_status,
            current_period_start, current_period_end
     FROM seller_accounts WHERE user_id = ? LIMIT 1`
  ).bind(user.id).first();
  if (!account) return null;
  const member = await db.prepare(
    "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ? LIMIT 1"
  ).bind(account.workspace_id, user.id).first();
  if (!member || member.role !== "owner") throw new Error("Seller workspace membership is inconsistent");
  return { account, workspace: { id: account.workspace_id, role: "owner" } };
}

export async function readJson(request, maxBytes = 8192) {
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > maxBytes) return { error: "Request body too large.", status: 413 };
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "Invalid JSON object.", status: 400 };
    return { value };
  } catch {
    return { error: "Invalid JSON.", status: 400 };
  }
}
