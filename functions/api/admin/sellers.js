import { getAuthenticatedUser, isPlatformAdmin, json, readJson, sameOrigin } from "../../_lib/auth.js";

const PLANS = ["monthly", "annual"];
const STATUSES = ["pending", "trialing", "active", "past_due", "cancelled", "suspended"];

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  if (!isPlatformAdmin(user, env)) return json({ error: "Platform administrator access required." }, 403);

  if (request.method === "GET") {
    try {
      const result = await env.DB.prepare(
        `SELECT user_id, workspace_id, display_name, subscription_plan, subscription_status,
                current_period_start, current_period_end, created_at, updated_at
         FROM seller_accounts ORDER BY created_at DESC LIMIT 500`
      ).all();
      return json({ sellers: result.results || [] });
    } catch (error) {
      console.error("CaixaFlow admin seller list failed", error);
      return json({ error: "Could not load seller accounts." }, 500);
    }
  }
  if (request.method !== "PATCH") return json({ error: "Method not allowed." }, 405, { allow: "GET, PATCH" });
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const parsed = await readJson(request, 4096);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);

  const body = parsed.value;
  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  const plan = body.subscription_plan;
  const status = body.subscription_status;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!userId || userId.length > 128 || (!PLANS.includes(plan) && !STATUSES.includes(status)) ||
      (plan !== undefined && !PLANS.includes(plan)) || (status !== undefined && !STATUSES.includes(status)) ||
      reason.length < 3 || reason.length > 500) {
    return json({ error: "Provide a seller user_id, valid plan/status changes, and an audit reason." }, 400);
  }

  try {
    const seller = await env.DB.prepare(
      "SELECT workspace_id, subscription_plan, subscription_status FROM seller_accounts WHERE user_id = ? LIMIT 1"
    ).bind(userId).first();
    if (!seller) return json({ error: "Seller account not found." }, 404);
    const nextPlan = plan || seller.subscription_plan;
    const nextStatus = status || seller.subscription_status;
    const auditId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE seller_accounts
         SET subscription_plan = ?, subscription_status = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE user_id = ? AND workspace_id = ?`
      ).bind(nextPlan, nextStatus, userId, seller.workspace_id),
      env.DB.prepare(
        `INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action, metadata_json)
         VALUES (?, ?, ?, 'workspace', ?, 'admin_subscription_override',
                 ?)`
      ).bind(auditId, seller.workspace_id, user.id, seller.workspace_id,
        JSON.stringify({
          seller_user_id: userId,
          previous_plan: seller.subscription_plan,
          new_plan: nextPlan,
          previous_status: seller.subscription_status,
          new_status: nextStatus,
          reason,
          source: "platform_owner_manual_override",
        })),
    ]);
    return json({ ok: true, user_id: userId, subscription_plan: nextPlan, subscription_status: nextStatus });
  } catch (error) {
    console.error("CaixaFlow admin seller update failed", error);
    return json({ error: "Could not update seller account." }, 500);
  }
}
