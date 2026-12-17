import { json, supabaseConfig } from "../_lib/auth.js";

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { allow: "GET" });
  const config = supabaseConfig(env);
  if (!config) return json({ auth_enabled: false });
  return json({ auth_enabled: true, supabase_url: config.url, supabase_anon_key: config.anonKey });
}
