// Public entry point for an explicit browser login. The API remains protected by Access.
export async function onRequest({ request, env }) {
  if (!env.ACCESS_ISSUER || !env.ACCESS_AUD) {
    return new Response("Cloudflare Access login is not configured.", { status: 503 });
  }

  const teamDomain = new URL(String(env.ACCESS_ISSUER).replace(/\/+$/, "")).origin;
  const redirectURL = new URL("/", request.url).toString();
  const loginURL = new URL("/cdn-cgi/access/login/" + encodeURIComponent(env.ACCESS_AUD), teamDomain);
  loginURL.searchParams.set("redirect_url", redirectURL);

  return new Response(null, {
    status: 302,
    headers: { Location: loginURL.toString(), "Cache-Control": "no-store" },
  });
}
