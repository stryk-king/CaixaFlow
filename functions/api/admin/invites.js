import {
  getAuthenticatedUser, isPlatformAdmin, json, randomToken, readJson, sameOrigin, sha256Hex,
} from "../../_lib/auth.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST" });
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  if (!isPlatformAdmin(user, env)) return json({ error: "Platform administrator access required." }, 403);

  const parsed = await readJson(request, 2048);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const days = parsed.value.expires_in_days === undefined ? 7 : parsed.value.expires_in_days;
  if (!Number.isInteger(days) || days < 1 || days > 14) {
    return json({ error: "expires_in_days must be an integer between 1 and 14." }, 400);
  }

  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO seller_invites (id, token_hash, created_by_user_id, expires_at) VALUES (?, ?, ?, ?)"
    ).bind(id, tokenHash, user.id, expiresAt).run();
    const inviteUrl = new URL("/", request.url);
    inviteUrl.searchParams.set("invite", token);
    return json({ invite_url: inviteUrl.toString(), expires_at: expiresAt }, 201);
  } catch (error) {
    console.error("CaixaFlow invite creation failed", error);
    return json({ error: "Could not create seller invitation." }, 500);
  }
}
