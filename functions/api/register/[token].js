import { json, readJson, sha256Hex, sameOrigin } from "../../_lib/auth.js";
function normalizePhone(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim(), phone = raw.replace(/\D/g, "");
  return raw.length <= 30 && phone.length >= 8 && phone.length <= 20 ? phone : null;
}
export async function onRequest({ request, env, params }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST" });
  if (!env.DB) return json({ error: "Registration service is unavailable." }, 503);
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const token = typeof params?.token === "string" ? params.token.toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: "Registration link is invalid." }, 404);
  const tokenHash = await sha256Hex(token);
  const link = await env.DB.prepare(
    `SELECT l.workspace_id
     FROM public_registration_links l
     JOIN seller_accounts s ON s.workspace_id = l.workspace_id
     WHERE l.token_hash = ? AND l.active = 1
       AND s.subscription_status IN ('active','trialing')
     LIMIT 1`
  ).bind(tokenHash).first();
  if (!link) return json({ error: "Registration link is invalid or inactive." }, 404);

  const ip = (request.headers.get("CF-Connecting-IP") || "unknown").slice(0, 64);
  const rateKey = await sha256Hex(tokenHash + ":" + ip);
  const windowStart = Math.floor(Date.now() / 60000);
  try {
    const rate = await env.DB.prepare(
      `INSERT INTO public_registration_rate_limits (rate_key, window_start, request_count)
       VALUES (?, ?, 1)
       ON CONFLICT(rate_key) DO UPDATE SET
         request_count = CASE WHEN window_start = ? THEN request_count + 1 ELSE 1 END,
         window_start = excluded.window_start,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       RETURNING request_count`
    ).bind(rateKey, windowStart, windowStart).first();
    if (!rate || rate.request_count > 5) return json({ error: "Muitas tentativas. Tente novamente em um minuto." }, 429);
  } catch (error) {
    console.error("CaixaFlow registration rate limit failed", error);
    return json({ error: "Public registration is not initialized yet." }, 503);
  }

  const parsed = await readJson(request, 4096);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const name = typeof parsed.value.name === "string" ? parsed.value.name.trim() : "";
  const phone = normalizePhone(parsed.value.phone);
  if (!name || name.length > 160 || !phone) return json({ error: "Informe um nome e telefone válidos." }, 400);

  try {
    const newCustomerId = crypto.randomUUID();
    const eventId = await sha256Hex(link.workspace_id + ":" + phone);
    const auditId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO customers (id, workspace_id, display_name, phone)
         SELECT ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM customers WHERE workspace_id = ? AND phone = ?)`
      ).bind(newCustomerId, link.workspace_id, name, phone, link.workspace_id, phone),
      env.DB.prepare(
        `INSERT OR IGNORE INTO public_registration_events (id, workspace_id, customer_id)
         SELECT ?, ?, id FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1`
      ).bind(eventId, link.workspace_id, link.workspace_id, phone),
      env.DB.prepare(
        `INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action)
         SELECT ?, ?, 'public-registration', 'customer', id, 'public_self_registered'
         FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1`
      ).bind(auditId, link.workspace_id, link.workspace_id, phone),
    ]);
    return json({ ok: true, message: "Cadastro recebido. O vendedor poderá localizar seu cadastro." }, 201);
  } catch (error) {
    console.error("CaixaFlow public customer registration failed", error);
    return json({ error: "Não foi possível concluir o cadastro." }, 500);
  }
}
