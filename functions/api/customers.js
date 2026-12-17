import { getAuthenticatedUser, getSellerContext, json, readJson, sameOrigin } from "../_lib/auth.js";
function normalizePhone(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim(), phone = raw.replace(/\D/g, "");
  return raw.length <= 30 && phone.length >= 8 && phone.length <= 20 ? phone : null;
}
export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  if (!["GET", "POST"].includes(request.method)) return json({ error: "Method not allowed." }, 405, { allow: "GET, POST" });
  if (request.method === "POST" && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  const seller = await getSellerContext(env.DB, user, env).catch(() => null);
  if (!seller) return json({ error: "An active seller account is required." }, 403);
  if (!["active", "trialing"].includes(seller.account.subscription_status)) return json({ error: "A subscription in active or trialing status is required." }, 402);
  const workspaceId = seller.workspace.id;
  if (request.method === "GET") {
    const phone = normalizePhone(new URL(request.url).searchParams.get("phone"));
    if (!phone) return json({ error: "Provide a valid phone number." }, 400);
    const row = await env.DB.prepare("SELECT id, display_name, phone, created_at FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1").bind(workspaceId, phone).first();
    return json({ customer: row || null });
  }
  const parsed = await readJson(request, 4096);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const name = typeof parsed.value.name === "string" ? parsed.value.name.trim() : "";
  const phone = normalizePhone(parsed.value.phone);
  if (!name || name.length > 160 || !phone) return json({ error: "A valid customer name and phone are required." }, 400);
  try {
    const existing = await env.DB.prepare("SELECT id FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1").bind(workspaceId, phone).first();
    if (existing) return json({ error: "A customer with this phone already exists in your wallet." }, 409);
    const id = crypto.randomUUID(), auditId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO customers (id, workspace_id, display_name, phone) VALUES (?, ?, ?, ?)").bind(id, workspaceId, name, phone),
      env.DB.prepare("INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'customer', ?, 'created')").bind(auditId, workspaceId, user.id, id),
    ]);
    return json({ id, name, phone }, 201);
  } catch (error) { console.error("CaixaFlow customer creation failed", error); return json({ error: "Could not create customer." }, 500); }
}
