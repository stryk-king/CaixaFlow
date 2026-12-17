import { getAuthenticatedUser, getSellerContext, json, readJson, sameOrigin } from "../_lib/auth.js";
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function normalizePhone(body) {
  const raw = typeof body.phone === "string" ? body.phone.trim() : "";
  const phone = raw ? raw.replace(/\D/g, "") : null;
  if (raw && (raw.length > 30 || !phone || phone.length < 8 || phone.length > 20)) return undefined;
  return phone;
}
export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  if (!["GET", "POST", "PATCH"].includes(method)) return json({ error: "Method not allowed." }, 405, { allow: "GET, POST, PATCH" });
  if (method !== "GET" && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);
  let seller;
  try { seller = await getSellerContext(env.DB, user, env); }
  catch (error) { console.error("CaixaFlow seller authorization failed", error); return json({ error: "Could not authorize seller workspace." }, 500); }
  if (!seller) return json({ error: "An active seller account is required." }, 403);
  if (!["active", "trialing"].includes(seller.account.subscription_status)) return json({ error: "A subscription in active or trialing status is required." }, 402);
  const workspaceId = seller.workspace.id;

  if (method === "GET") {
    try {
      const result = await env.DB.prepare(
        `SELECT r.id, c.display_name AS customer, c.email, c.phone, r.description, r.amount_minor,
                r.currency, r.due_date, r.status, r.paid_at, r.created_at, r.updated_at
         FROM receivables r JOIN customers c ON c.workspace_id = r.workspace_id AND c.id = r.customer_id
         WHERE r.workspace_id = ? ORDER BY r.due_date ASC, r.created_at DESC LIMIT 500`
      ).bind(workspaceId).all();
      return json({ workspace: { role: "owner" }, receivables: result.results || [] });
    } catch (error) { console.error("CaixaFlow receivables query failed", error); return json({ error: "Could not load receivables." }, 500); }
  }

  const parsed = await readJson(request, 8192);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const body = parsed.value;
  if (method === "POST") {
    const customer = typeof body.customer === "string" ? body.customer.trim() : "";
    const description = typeof body.description === "string" && body.description.trim() ? body.description.trim() : "Cobrança";
    const amount = body.amount_minor, currency = body.currency, dueDate = body.due_date, phone = normalizePhone(body);
    if (!customer || customer.length > 160 || description.length > 240 || !Number.isSafeInteger(amount) || amount <= 0 ||
        !["BRL", "USD"].includes(currency) || !validDate(dueDate) || phone === undefined) {
      return json({ error: "Invalid customer, phone, description, amount, currency, or due date." }, 400);
    }
    try {
      const matched = phone ? await env.DB.prepare("SELECT id FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1").bind(workspaceId, phone).first() : null;
      const customerId = matched ? matched.id : crypto.randomUUID(), receivableId = crypto.randomUUID(), auditId = crypto.randomUUID();
      const statements = [];
      if (matched) statements.push(env.DB.prepare(
        "UPDATE customers SET display_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?"
      ).bind(customer, customerId, workspaceId));
      else statements.push(env.DB.prepare("INSERT INTO customers (id, workspace_id, display_name, phone) VALUES (?, ?, ?, ?)").bind(customerId, workspaceId, customer, phone));
      statements.push(env.DB.prepare("INSERT INTO receivables (id, workspace_id, customer_id, description, amount_minor, currency, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(receivableId, workspaceId, customerId, description, amount, currency, dueDate));
      statements.push(env.DB.prepare("INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, 'created')").bind(auditId, workspaceId, user.id, receivableId));
      await env.DB.batch(statements);
      return json({ id: receivableId, customer_id: customerId, reused_customer: !!matched }, 201);
    } catch (error) { console.error("CaixaFlow receivable creation failed", error); return json({ error: "Could not create receivable." }, 500); }
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return json({ error: "Invalid receivable id." }, 400);
  try {
    const existing = await env.DB.prepare("SELECT id, customer_id FROM receivables WHERE id = ? AND workspace_id = ?").bind(id, workspaceId).first();
    if (!existing) return json({ error: "Receivable not found." }, 404);
    if (body.action === "update") {
      const customer = typeof body.customer === "string" ? body.customer.trim() : "";
      const amount = body.amount_minor, currency = body.currency, dueDate = body.due_date, phone = normalizePhone(body);
      if (!customer || customer.length > 160 || !Number.isSafeInteger(amount) || amount <= 0 ||
          !["BRL", "USD"].includes(currency) || !validDate(dueDate) || phone === undefined) {
        return json({ error: "Invalid customer, phone, amount, currency, or due date." }, 400);
      }
      if (phone) {
        const conflict = await env.DB.prepare(
          "SELECT id FROM customers WHERE workspace_id = ? AND phone = ? AND id <> ? LIMIT 1"
        ).bind(workspaceId, phone, existing.customer_id).first();
        if (conflict) return json({ error: "This phone number already belongs to another customer in your wallet." }, 409);
      }
      const auditId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("UPDATE customers SET display_name = ?, phone = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?").bind(customer, phone, existing.customer_id, workspaceId),
        env.DB.prepare("UPDATE receivables SET amount_minor = ?, currency = ?, due_date = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?").bind(amount, currency, dueDate, id, workspaceId),
        env.DB.prepare("INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, 'updated')").bind(auditId, workspaceId, user.id, id),
      ]);
      return json({ ok: true });
    }
    const status = body.status;
    if (!["open", "paid", "cancelled"].includes(status)) return json({ error: "Invalid receivable status." }, 400);
    const paidAt = status === "paid" ? new Date().toISOString() : null, auditId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("UPDATE receivables SET status = ?, paid_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?").bind(status, paidAt, id, workspaceId),
      env.DB.prepare("INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, ?)").bind(auditId, workspaceId, user.id, id, status === "paid" ? "marked_paid" : status === "cancelled" ? "cancelled" : "reopened"),
    ]);
    return json({ ok: true });
  } catch (error) { console.error("CaixaFlow receivable mutation failed", error); return json({ error: "Could not update receivable." }, 500); }
}
