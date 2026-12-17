import test from "node:test";
import assert from "node:assert/strict";
import { getAuthenticatedUser, getSellerContext, isPlatformAdmin } from "../functions/_lib/auth.js";

const encoder = new TextEncoder();
const UUID = "8ef02f04-7d80-4da1-97eb-c45fa9c3f6bb";
const OTHER_UUID = "d7e3b4c2-0a11-4f26-89c2-bac0b6b1a5aa";
const toBase64Url = (bytes) => Buffer.from(bytes).toString("base64url");
const encodeJson = (value) => toBase64Url(encoder.encode(JSON.stringify(value)));

function claims(issuer, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: issuer,
    aud: "authenticated",
    role: "authenticated",
    sub: UUID,
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
}

async function ecdsaToken(keyPair, jwk, payload) {
  const header = { alg: "ES256", typ: "JWT", kid: jwk.kid };
  const unsigned = encodeJson(header) + "." + encodeJson(payload);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, encoder.encode(unsigned)
  );
  return unsigned + "." + toBase64Url(new Uint8Array(signature));
}

async function rsaToken(keyPair, jwk, payload) {
  const header = { alg: "RS256", typ: "JWT", kid: jwk.kid };
  const unsigned = encodeJson(header) + "." + encodeJson(payload);
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, keyPair.privateKey, encoder.encode(unsigned)
  );
  return unsigned + "." + toBase64Url(new Uint8Array(signature));
}

async function hmacToken(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const unsigned = encodeJson({ alg: "HS256", typ: "JWT" }) + "." + encodeJson(payload);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(unsigned));
  return unsigned + "." + toBase64Url(new Uint8Array(signature));
}

function request(token) {
  return new Request("https://caixaflow.test/api/account", {
    headers: { authorization: "Bearer " + token },
  });
}

test("verifies ES256 Supabase JWT with the matching published JWK", async () => {
  const previousFetch = globalThis.fetch;
  try {
    const issuer = "https://test-project.supabase.co/auth/v1";
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    jwk.kid = "test-key";
    jwk.alg = "ES256";
    jwk.use = "sig";
    jwk.key_ops = ["verify"];
    globalThis.fetch = async (url) => {
      assert.equal(String(url), "https://test-project.supabase.co/auth/v1/.well-known/jwks.json");
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    };
    const token = await ecdsaToken(pair, jwk, claims(issuer));
    const user = await getAuthenticatedUser(request(token), {
      SUPABASE_URL: "https://test-project.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
    });
    assert.deepEqual(user, { id: UUID, email: null });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("verifies RS256 Supabase JWT with an RSA JWK", async () => {
  const previousFetch = globalThis.fetch;
  try {
    const issuer = "https://rsa-project.supabase.co/auth/v1";
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true, ["sign", "verify"]
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    jwk.kid = "rsa-test-key";
    jwk.alg = "RS256";
    jwk.use = "sig";
    jwk.key_ops = ["verify"];
    globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    const token = await rsaToken(pair, jwk, claims(issuer));
    const user = await getAuthenticatedUser(request(token), {
      SUPABASE_URL: "https://rsa-project.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
    });
    assert.deepEqual(user, { id: UUID, email: null });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("rejects invalid issuer, audience, expiry and signature", async () => {
  const previousFetch = globalThis.fetch;
  try {
    const issuer = "https://claims-project.supabase.co/auth/v1";
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    jwk.kid = "claims-key";
    jwk.alg = "ES256";
    globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    const env = { SUPABASE_URL: "https://claims-project.supabase.co", SUPABASE_ANON_KEY: "test_public_key" };
    const wrongIssuer = await ecdsaToken(pair, jwk, claims(issuer, { iss: "https://attacker.example/auth/v1" }));
    const wrongAudience = await ecdsaToken(pair, jwk, claims(issuer, { aud: "anon" }));
    const expired = await ecdsaToken(pair, jwk, claims(issuer, { exp: Math.floor(Date.now() / 1000) - 1 }));
    const valid = await ecdsaToken(pair, jwk, claims(issuer));
    const pieces = valid.split(".");
    pieces[2] = toBase64Url(crypto.getRandomValues(new Uint8Array(64)));
    for (const token of [wrongIssuer, wrongAudience, expired, pieces.join(".")]) {
      assert.equal(await getAuthenticatedUser(request(token), env), null);
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("verifies HS256 tokens through Supabase Auth and binds subject to returned user", async () => {
  const previousFetch = globalThis.fetch;
  try {
    const issuer = "https://hs-project.supabase.co/auth/v1";
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const token = await hmacToken(secret, claims(issuer));
    const env = { SUPABASE_URL: "https://hs-project.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key" };
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), "https://hs-project.supabase.co/auth/v1/user");
      assert.equal(options.headers.authorization, "Bearer " + token);
      return new Response(JSON.stringify({ id: UUID, email: "seller@example.test" }), { status: 200 });
    };
    assert.deepEqual(await getAuthenticatedUser(request(token), env), { id: UUID, email: "seller@example.test" });

    globalThis.fetch = async () => new Response(JSON.stringify({ id: OTHER_UUID, email: "other@example.test" }), { status: 200 });
    assert.equal(await getAuthenticatedUser(request(token), env), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("platform owner cannot resolve a seller wallet", async () => {
  const db = {
    prepare() { throw new Error("Admin check should stop before querying seller tables"); },
  };
  const user = { id: UUID, email: "owner@example.test" };
  const env = { PLATFORM_OWNER_USER_ID: UUID };
  assert.equal(isPlatformAdmin(user, env), true);
  assert.equal(await getSellerContext(db, user, env), null);
  assert.equal(isPlatformAdmin({ id: OTHER_UUID }, env), false);
});

test("seller context comes only from the authenticated user and requires owner membership", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          statements.push({ sql, values });
          return {
            async first() {
              if (sql.includes("FROM seller_accounts")) {
                assert.deepEqual(values, [UUID]);
                return { user_id: UUID, workspace_id: "seller-workspace-1", display_name: "Loja", subscription_plan: "monthly", subscription_status: "pending" };
              }
              if (sql.includes("FROM workspace_members")) {
                assert.deepEqual(values, ["seller-workspace-1", UUID]);
                return { role: "owner" };
              }
              throw new Error("Unexpected SQL");
            },
          };
        },
      };
    },
  };
  const seller = await getSellerContext(db, { id: UUID }, { PLATFORM_OWNER_USER_ID: OTHER_UUID });
  assert.equal(seller.workspace.id, "seller-workspace-1");
  assert.equal(seller.workspace.role, "owner");
  assert.equal(statements.length, 2);
});
