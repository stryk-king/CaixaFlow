const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const base64url = (value) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
};

async function verifyAccessJwt(request, env) {
  const token = request.headers.get("CF-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_ISSUER || !env.ACCESS_AUD) return null;
  const issuer = String(env.ACCESS_ISSUER).replace(/\/+$/, "");

  const parts = token.split(".");
  if (parts.length !== 3) return null;

  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(base64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(base64url(parts[1])));
  } catch { return null; }

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== issuer || !audiences.includes(env.ACCESS_AUD) || !claims.sub ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf && claims.nbf > now)) return null;

  let keys;
  try {
    const response = await fetch(issuer + "/cdn-cgi/access/certs", {
      headers: { "accept": "application/json" },
      cf: { cacheTtl: 300, cacheEverything: true },
    });
    if (!response.ok) return null;
    keys = await response.json();
  } catch { return null; }

  const jwk = keys.keys?.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return null;

  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
    const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, base64url(parts[2]), signed);
    return valid ? { id: String(claims.sub), email: typeof claims.email === "string" ? claims.email : null } : null;
  } catch { return null; }
}

async function getWorkspace(db, userId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  const suffix = [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  const workspaceId = "ws_" + suffix;
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO workspaces (id, name) VALUES (?, ?)").bind(workspaceId, "Meu negócio"),
    db.prepare("INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'owner')").bind(workspaceId, userId),
  ]);
  const member = await db.prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?").bind(workspaceId, userId).first();
  if (!member) throw new Error("Workspace membership could not be established");
  return { id: workspaceId, role: member.role };
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeContact(body) {
  const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const email = rawEmail || null;
  const phone = rawPhone ? rawPhone.replace(/\\D/g, "") : null;
  if ((email && (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) ||
      (rawPhone && (rawPhone.length > 30 || !phone || phone.length < 8 || phone.length > 20))) return null;
  return { email, phone };
}

export async function onRequest(context) {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  // This is only a post-Access redirect. Data endpoints still require a valid JWT.
  if (method === "GET" && new URL(request.url).searchParams.get("login") === "1") {
    return Response.redirect(new URL("/", request.url), 302);
  }

  if (!env.DB) return json({ error: "Database binding is not configured." }, 503);
  const user = await verifyAccessJwt(request, env);
  if (!user) return json({ error: "Authentication required." }, 401);

  if (!["GET", "POST", "PATCH"].includes(method)) {
    return json({ error: "Method not allowed." }, 405);
  }
  if (method !== "GET" && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);

  try {
    const workspace = await getWorkspace(env.DB, user.id);
    if (method !== "GET" && !["owner", "admin", "member"].includes(workspace.role)) {
      return json({ error: "Insufficient workspace permissions." }, 403);
    }

    if (method === "GET") {
      const result = await env.DB.prepare(
        `SELECT r.id, c.display_name AS customer, c.email, c.phone, r.description, r.amount_minor,
                r.currency, r.due_date, r.status, r.paid_at, r.created_at, r.updated_at
         FROM receivables r
         JOIN customers c ON c.workspace_id = r.workspace_id AND c.id = r.customer_id
         WHERE r.workspace_id = ?
         ORDER BY r.due_date ASC, r.created_at DESC
         LIMIT 500`
      ).bind(workspace.id).all();
      return json({ workspace: { role: workspace.role }, receivables: result.results || [] });
    }

    const contentLength = Number(request.headers.get("Content-Length") || "0");
    if (contentLength > 8192) return json({ error: "Request body too large." }, 413);
    let body;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 8192) return json({ error: "Request body too large." }, 413);
      body = JSON.parse(raw);
    } catch { return json({ error: "Invalid JSON." }, 400); }

    if (method === "POST") {
      const customer = typeof body.customer === "string" ? body.customer.trim() : "";
      const description = typeof body.description === "string" && body.description.trim()
        ? body.description.trim() : "Cobrança";
      const amount = body.amount_minor;
      const currency = body.currency;
      const dueDate = body.due_date;
      const contact = normalizeContact(body);
      if (!customer || customer.length > 160 || description.length > 240 ||
          !Number.isSafeInteger(amount) || amount <= 0 ||
          !["BRL", "USD"].includes(currency) || !validDate(dueDate) || !contact) {
        return json({ error: "Invalid customer, contact details, description, amount, currency, or due date." }, 400);
      }

      let emailMatch = null, phoneMatch = null;
      if (contact.email) emailMatch = await env.DB.prepare(
        "SELECT id FROM customers WHERE workspace_id = ? AND lower(email) = ? LIMIT 1"
      ).bind(workspace.id, contact.email).first();
      if (contact.phone) phoneMatch = await env.DB.prepare(
        "SELECT id FROM customers WHERE workspace_id = ? AND phone = ? LIMIT 1"
      ).bind(workspace.id, contact.phone).first();
      if (emailMatch && phoneMatch && emailMatch.id !== phoneMatch.id) {
        return json({ error: "Customer contact details match different profiles. Resolve duplicate customer records first." }, 409);
      }

      const matched = emailMatch || phoneMatch;
      const customerId = matched ? matched.id : crypto.randomUUID();
      const receivableId = crypto.randomUUID();
      const auditId = crypto.randomUUID();
      const statements = [];
      if (matched) {
        statements.push(env.DB.prepare(
          "UPDATE customers SET display_name = ?, email = COALESCE(?, email), phone = COALESCE(?, phone), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?"
        ).bind(customer, contact.email, contact.phone, customerId, workspace.id));
      } else {
        statements.push(env.DB.prepare(
          "INSERT INTO customers (id, workspace_id, display_name, email, phone) VALUES (?, ?, ?, ?, ?)"
        ).bind(customerId, workspace.id, customer, contact.email, contact.phone));
      }
      statements.push(env.DB.prepare(
        "INSERT INTO receivables (id, workspace_id, customer_id, description, amount_minor, currency, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(receivableId, workspace.id, customerId, description, amount, currency, dueDate));
      statements.push(env.DB.prepare(
        "INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, 'created')"
      ).bind(auditId, workspace.id, user.id, receivableId));
      await env.DB.batch(statements);
      return json({ id: receivableId, customer_id: customerId, reused_customer: !!matched }, 201);
    }

    if (method === "PATCH") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return json({ error: "Invalid receivable id." }, 400);
      const existing = await env.DB.prepare(
        "SELECT r.id, r.customer_id FROM receivables r WHERE r.id = ? AND r.workspace_id = ?"
      ).bind(id, workspace.id).first();
      if (!existing) return json({ error: "Receivable not found." }, 404);

      if (body.action === "update") {
        const customer = typeof body.customer === "string" ? body.customer.trim() : "";
        const amount = body.amount_minor;
        const currency = body.currency;
        const dueDate = body.due_date;
        const contact = normalizeContact(body);
        if (!customer || customer.length > 160 || !Number.isSafeInteger(amount) || amount <= 0 ||
            !["BRL", "USD"].includes(currency) || !validDate(dueDate) || !contact) {
          return json({ error: "Invalid customer, contact details, amount, currency, or due date." }, 400);
        }
        const auditId = crypto.randomUUID();
        await env.DB.batch([
          env.DB.prepare("UPDATE customers SET display_name = ?, email = ?, phone = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?").bind(customer, contact.email, contact.phone, existing.customer_id, workspace.id),
          env.DB.prepare("UPDATE receivables SET amount_minor = ?, currency = ?, due_date = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?").bind(amount, currency, dueDate, id, workspace.id),
          env.DB.prepare("INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, 'updated')").bind(auditId, workspace.id, user.id, id),
        ]);
        return json({ ok: true });
      }

      const status = body.status;
      if (!["open", "paid", "cancelled"].includes(status)) return json({ error: "Invalid receivable status." }, 400);
      const paidAt = status === "paid" ? new Date().toISOString() : null;
      const auditId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE receivables SET status = ?, paid_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND workspace_id = ?"
        ).bind(status, paidAt, id, workspace.id),
        env.DB.prepare(
          "INSERT INTO audit_events (id, workspace_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, ?, 'receivable', ?, ?)"
        ).bind(auditId, workspace.id, user.id, id, status === "paid" ? "marked_paid" : status === "cancelled" ? "cancelled" : "reopened"),
      ]);
      return json({ ok: true });
    }

    return json({ error: "Method not allowed." }, 405);
  } catch (error) {
    console.error("CaixaFlow API error", error);
    return json({ error: "Internal server error." }, 500);
  }
}
