import {
  getAuthenticatedUser, getSellerContext, isPlatformAdmin, json, readJson, sameOrigin, sha256Hex,
} from "../_lib/auth.js";

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  if (request.method === "GET") {
    if (isPlatformAdmin(user, env)) return json({ role: "platform_admin", email: user.email });
    try {
      const seller = await getSellerContext(env.DB, user, env);
      if (!seller) return json({ role: "unprovisioned", invitation_required: true, email: user.email });
      return json({
        role: "seller",
        email: user.email,
        seller: {
          display_name: seller.account.display_name,
          subscription_plan: seller.account.subscription_plan,
          subscription_status: seller.account.subscription_status,
          current_period_start: seller.account.current_period_start,
          current_period_end: seller.account.current_period_end,
        },
      });
    } catch (error) {
      console.error("CaixaFlow account lookup failed", error);
      return json({ error: "Could not load account." }, 500);
    }
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "GET, POST" });
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);

  if (isPlatformAdmin(user, env)) return json({ role: "platform_admin" });
  let current;
  try { current = await getSellerContext(env.DB, user, env); }
  catch (error) {
    console.error("CaixaFlow seller workspace check failed", error);
    return json({ error: "Could not verify seller workspace." }, 500);
  }
  if (current) return json({ role: "seller", already_provisioned: true });

  const parsed = await readJson(request, 4096);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const token = typeof parsed.value.invite_token === "string" ? parsed.value.invite_token.trim().toLowerCase() : "";
  const displayName = typeof parsed.value.display_name === "string" ? parsed.value.display_name.trim() : "";
  if (!/^[a-f0-9]{64}$/.test(token) || displayName.length > 120) {
    return json({ error: "A valid seller invitation and display name are required." }, 400);
  }

  const tokenHash = await sha256Hex(token);
  const workspaceId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const name = displayName || (user.email ? user.email.split("@")[0].slice(0, 120) : "Meu negócio");

  try {
    const results = await env.DB.batch([
      env.DB.prepare(
        `UPDATE seller_invites
         SET accepted_by_user_id = ?, accepted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE token_hash = ? AND accepted_by_user_id IS NULL AND revoked_at IS NULL
           AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')`
      ).bind(user.id, tokenHash),
      env.DB.prepare(
        `INSERT INTO workspaces (id, name)
         SELECT ?, ? WHERE EXISTS (
           SELECT 1 FROM seller_invites WHERE token_hash = ? AND accepted_by_user_id = ?
         )`
      ).bind(workspaceId, name, tokenHash, user.id),
      env.DB.prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         SELECT ?, ?, 'owner' WHERE EXISTS (
           SELECT 1 FROM seller_invites WHERE token_hash = ? AND accepted_by_user_id = ?
         )`
      ).bind(workspaceId, user.id, tokenHash, user.id),
      env.DB.prepare(
        `INSERT INTO seller_accounts (user_id, workspace_id, display_name, subscription_plan, subscription_status)
         SELECT ?, ?, ?, 'monthly', 'pending' WHERE EXISTS (
           SELECT 1 FROM seller_invites WHERE token_hash = ? AND accepted_by_user_id = ?
         )`
      ).bind(user.id, workspaceId, name, tokenHash, user.id),
      env.DB.prepare(
        `INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action)
         SELECT ?, ?, ?, 'workspace', ?, 'seller_account_created'
         WHERE EXISTS (SELECT 1 FROM seller_accounts WHERE user_id = ? AND workspace_id = ?)`
      ).bind(auditId, workspaceId, user.id, workspaceId, user.id, workspaceId),
    ]);
    if ((results[0]?.meta?.changes || 0) !== 1 || (results[3]?.meta?.changes || 0) !== 1) {
      const retry = await getSellerContext(env.DB, user, env).catch(() => null);
      if (retry) return json({ role: "seller", already_provisioned: true });
      return json({ error: "Invitation is invalid, expired, revoked, or already used." }, 403);
    }
    return json({ role: "seller", created: true, subscription_status: "pending" }, 201);
  } catch (error) {
    console.error("CaixaFlow seller onboarding failed", error);
    return json({ error: "Could not create seller account." }, 500);
  }
}
