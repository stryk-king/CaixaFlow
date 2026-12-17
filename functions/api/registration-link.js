import { getAuthenticatedUser, getSellerContext, json, randomToken, sameOrigin, sha256Hex } from "../_lib/auth.js";
export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  if (!["GET", "POST"].includes(request.method)) return json({ error: "Method not allowed." }, 405, { allow: "GET, POST" });
  if (request.method === "POST" && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  const seller = await getSellerContext(env.DB, user, env).catch(() => null);
  if (!seller) return json({ error: "An active seller account is required." }, 403);
  if (!["active", "trialing"].includes(seller.account.subscription_status)) return json({ error: "A subscription in active or trialing status is required." }, 402);
  if (request.method === "GET") {
    const link = await env.DB.prepare(
      "SELECT active, created_at, rotated_at FROM public_registration_links WHERE workspace_id = ? LIMIT 1"
    ).bind(seller.workspace.id).first();
    return json({ active: !!link?.active, created_at: link?.created_at || null, rotated_at: link?.rotated_at || null });
  }
  const token = randomToken(32), tokenHash = await sha256Hex(token), id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO public_registration_links (id, workspace_id, token_hash, active)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(workspace_id) DO UPDATE SET
         id = excluded.id, token_hash = excluded.token_hash, active = 1,
         rotated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
    ).bind(id, seller.workspace.id, tokenHash).run();
    const url = new URL("/", request.url);
    url.searchParams.set("cadastro", token);
    return json({ url: url.toString() }, 201);
  } catch (error) {
    console.error("CaixaFlow registration link creation failed", error);
    return json({ error: "Could not create public registration link." }, 500);
  }
}
