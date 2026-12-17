(() => {
  const $ = (s) => document.querySelector(s);
  const SESSION = "caixaflow-auth-session", INVITE = "caixaflow-pending-invite";
  let config = null, account = null, session = null;
  function readSession() { try { session = JSON.parse(sessionStorage.getItem(SESSION) || "null"); } catch { session = null; } return session; }
  function saveSession(data) {
    if (!data?.access_token || !data?.refresh_token) throw new Error("A resposta de autenticação não trouxe uma sessão válida.");
    session = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
  }
  function clearSession() { session = null; account = null; sessionStorage.removeItem(SESSION); }
  async function loadConfig() {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar a configuração de autenticação.");
    config = await response.json();
    if (!config.auth_enabled || !config.supabase_url || !config.supabase_anon_key) throw new Error("A autenticação ainda não foi configurada no ambiente do CaixaFlow.");
    config.supabase_url = config.supabase_url.replace(/\/+$/, "");
  }
  async function authRequest(path, body, token) {
    if (!config) await loadConfig();
    const headers = { apikey: config.supabase_anon_key, "content-type": "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    const response = await fetch(config.supabase_url + "/auth/v1/" + path, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" });
    let data = {}; try { data = await response.json(); } catch {}
    if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Falha na autenticação.");
    return data;
  }
  async function getAccessToken() {
    if (!session) readSession();
    if (!session) return null;
    if (session.expires_at > Date.now() + 60000) return session.access_token;
    try {
      saveSession(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh_token }));
      return session.access_token;
    } catch {
      clearSession();
      renderAccount();
      showStatus("Sua sessão expirou. Entre novamente.", true);
      window.dispatchEvent(new CustomEvent("caixaflow:auth-changed", { detail: null }));
      throw new Error("Sua sessão expirou. Entre novamente.");
    }
  }
  async function appRequest(path, method = "GET", body) {
    const token = await getAccessToken();
    if (!token) throw new Error("AUTH_REQUIRED");
    const headers = { authorization: "Bearer " + token };
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    let data = {}; try { data = await response.json(); } catch {}
    if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
    return data;
  }
  function showStatus(message, isError = false) {
    const node = $("#authStatus"); if (node) { node.textContent = message; node.style.color = isError ? "var(--red)" : "var(--mint)"; }
  }
  function renderAccount() {
    const loggedIn = !!session;
    $("#authLoggedOut").hidden = loggedIn; $("#authLoggedIn").hidden = !loggedIn;
    $("#authIdentity").textContent = account?.email || "Conta autenticada";
    $("#adminTools").hidden = account?.role !== "platform_admin";
    $("#sellerTools").hidden = account?.role !== "seller";
    $("#acceptInviteBox").hidden = account?.role !== "unprovisioned";
    $("#authRole").textContent = account?.role === "platform_admin" ? "Administrador da plataforma"
      : account?.role === "seller" ? "Vendedor · carteira individual"
      : account?.role === "unprovisioned" ? "Conta criada · aguardando convite de vendedor" : "Sessão autenticada";
  }
  async function refreshAccount() {
    account = await appRequest("/api/account");
    if (account.role === "unprovisioned") {
      const pending = sessionStorage.getItem(INVITE) || "";
      if (pending && !$("#acceptInviteToken").value) $("#acceptInviteToken").value = pending;
      if (pending && !$("#signupInvite").value) $("#signupInvite").value = pending;
      showStatus("Conta autenticada. Para abrir a carteira de vendedor, aceite um convite válido da plataforma.");
    } else if (account.role === "platform_admin") showStatus("Acesso administrativo confirmado. Esta conta não possui carteira de vendedor.");
    else if (account.role === "seller") showStatus("Carteira individual carregada. Seus clientes e cobranças ficam separados dos demais vendedores.");
    renderAccount();
    return account;
  }
  async function acceptInvite() {
    const token = ($("#acceptInviteToken").value || sessionStorage.getItem(INVITE) || "").trim();
    const displayName = ($("#sellerDisplayName").value || $("#signupDisplayName").value || "").trim();
    if (!/^[a-fA-F0-9]{64}$/.test(token)) return showStatus("Informe o código de convite de 64 caracteres enviado pelo administrador.", true);
    try {
      showStatus("Validando convite e criando carteira...");
      await appRequest("/api/account", "POST", { invite_token: token, display_name: displayName });
      sessionStorage.removeItem(INVITE);
      account = await appRequest("/api/account"); renderAccount();
      showStatus("Carteira individual criada com sucesso.");
      window.dispatchEvent(new CustomEvent("caixaflow:auth-changed", { detail: account }));
    } catch (error) { showStatus(error.message, true); }
  }
  async function afterSignIn() {
    account = await refreshAccount();
    if (account.role === "unprovisioned" && sessionStorage.getItem(INVITE)) await acceptInvite();
    else window.dispatchEvent(new CustomEvent("caixaflow:auth-changed", { detail: account }));
  }
  async function passwordLogin() {
    const data = await authRequest("token?grant_type=password", { email: $("#authEmail").value.trim(), password: $("#authPassword").value });
    saveSession(data); await afterSignIn();
  }
  async function signUp() {
    const invite = $("#signupInvite").value.trim(), password = $("#authPassword").value;
    if (!/^[a-fA-F0-9]{64}$/.test(invite)) throw new Error("O cadastro exige um convite válido do administrador.");
    if (password.length < 8) throw new Error("Use uma senha com pelo menos 8 caracteres.");
    sessionStorage.setItem(INVITE, invite);
    const data = await authRequest("signup", { email: $("#authEmail").value.trim(), password, data: { display_name: $("#signupDisplayName").value.trim() } });
    if (data.access_token && data.refresh_token) { saveSession(data); await afterSignIn(); }
    else showStatus("Cadastro enviado. Confirme seu e-mail e depois entre com a mesma conta para ativar o convite.");
  }
  function b64url(bytes) {
    let s = ""; for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  async function startGoogle() {
    const invite = $("#signupInvite").value.trim();
    if (invite) { if (!/^[a-fA-F0-9]{64}$/.test(invite)) throw new Error("O código de convite está inválido."); sessionStorage.setItem(INVITE, invite); }
    if (!config) await loadConfig();
    const random = new Uint8Array(32); crypto.getRandomValues(random);
    const verifier = b64url(random), digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    sessionStorage.setItem("caixaflow-pkce-verifier", verifier);
    const url = new URL(config.supabase_url + "/auth/v1/authorize");
    url.searchParams.set("provider", "google");
    url.searchParams.set("redirect_to", window.location.origin + window.location.pathname);
    url.searchParams.set("code_challenge", b64url(new Uint8Array(digest)));
    url.searchParams.set("code_challenge_method", "s256");
    window.location.assign(url.toString());
  }
  async function handleOAuthCallback() {
    const url = new URL(window.location.href);
    const error = url.searchParams.get("error_description") || url.searchParams.get("error");
    const code = url.searchParams.get("code");
    if (error) {
      showStatus("Login Google não concluído: " + error, true);
      ["error", "error_description", "error_code"].forEach(k => url.searchParams.delete(k));
      history.replaceState({}, "", url.pathname + url.search + url.hash); return;
    }
    if (!code) return;
    const verifier = sessionStorage.getItem("caixaflow-pkce-verifier");
    sessionStorage.removeItem("caixaflow-pkce-verifier");
    if (!verifier) throw new Error("O código de verificação expirou. Inicie o login Google novamente.");
    saveSession(await authRequest("token?grant_type=pkce", { auth_code: code, code_verifier: verifier }));
    url.searchParams.delete("code"); history.replaceState({}, "", url.pathname + url.search + url.hash);
    await afterSignIn();
  }
  async function signOut() {
    try { const token = await getAccessToken(); if (token) await authRequest("logout", {}, token); } catch {}
    clearSession(); renderAccount(); showStatus("Você saiu da sua conta.");
    window.dispatchEvent(new CustomEvent("caixaflow:auth-changed", { detail: null }));
  }
  async function loadSellers() {
    const status = $("#sellerAdminStatus");
    status.textContent = "Carregando vendedores...";
    try {
      const data = await appRequest("/api/admin/sellers");
      const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
      const plans = ["monthly", "annual"];
      const statuses = ["pending", "trialing", "active", "past_due", "cancelled", "suspended"];
      $("#sellerRows").innerHTML = (data.sellers || []).map((seller) =>
        '<tr data-seller="' + escapeHtml(seller.user_id) + '">' +
        '<td><strong>' + escapeHtml(seller.display_name) + '</strong><br><small>' + escapeHtml(seller.user_id) + '</small></td>' +
        '<td><select data-plan>' + plans.map((plan) => '<option value="' + plan + '"' + (seller.subscription_plan === plan ? " selected" : "") + '>' + (plan === "monthly" ? "Mensal" : "Anual") + '</option>').join("") + '</select></td>' +
        '<td><select data-status>' + statuses.map((value) => '<option value="' + value + '"' + (seller.subscription_status === value ? " selected" : "") + '>' + value + '</option>').join("") + '</select></td>' +
        '<td><button type="button" class="btn" data-save-seller>Salvar</button></td></tr>'
      ).join("");
      status.textContent = (data.sellers || []).length + " vendedor(es) carregado(s).";
    } catch (error) {
      status.textContent = error.message;
      $("#sellerRows").innerHTML = "";
    }
  }
  async function createInvite() {
    try {
      const data = await appRequest("/api/admin/invites", "POST", { expires_in_days: 7 });
      $("#inviteResult").value = data.invite_url; $("#inviteResultBox").hidden = false;
      showStatus("Convite gerado. Copie e envie ao vendedor; ele só pode ser usado uma vez.");
    } catch (error) { showStatus(error.message, true); }
  }
  async function init() {
    const params = new URLSearchParams(location.search);
    const registrationToken = params.get("cadastro");
    if (registrationToken) {
      $("#authPanel").hidden = true; document.querySelector(".hero").hidden = true;
      document.querySelector(".stats").hidden = true; document.querySelector(".layout").hidden = true;
      document.querySelector("#notice").hidden = true; return;
    }
    const incoming = params.get("invite");
    if (incoming && /^[a-fA-F0-9]{64}$/.test(incoming)) {
      sessionStorage.setItem(INVITE, incoming);
      $("#signupInvite").value = incoming;
      params.delete("invite");
      history.replaceState({}, "", location.pathname + (params.toString() ? "?" + params.toString() : "") + location.hash);
    }
    readSession();
    $("#loginForm").addEventListener("submit", async e => { e.preventDefault(); try { showStatus("Entrando..."); await passwordLogin(); } catch (error) { showStatus(error.message, true); } });
    $("#signupButton").addEventListener("click", async () => { try { showStatus("Criando conta..."); await signUp(); } catch (error) { showStatus(error.message, true); } });
    $("#googleButton").addEventListener("click", async () => { try { showStatus("Abrindo login Google..."); await startGoogle(); } catch (error) { showStatus(error.message, true); } });
    $("#acceptInviteButton").addEventListener("click", acceptInvite);
    $("#signOutButton").addEventListener("click", signOut);
    $("#createInviteButton").addEventListener("click", createInvite);
    $("#refreshSellersButton").addEventListener("click", loadSellers);
    $("#sellerRows").addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-save-seller]");
      if (!button) return;
      const row = button.closest("tr[data-seller]");
      if (!row) return;
      const reason = $("#adminChangeReason").value.trim();
      if (reason.length < 3) {
        $("#sellerAdminStatus").textContent = "Informe um motivo para registrar a alteração.";
        $("#adminChangeReason").focus();
        return;
      }
      button.disabled = true;
      try {
        await appRequest("/api/admin/sellers", "PATCH", {
          user_id: row.dataset.seller,
          subscription_plan: row.querySelector("[data-plan]").value,
          subscription_status: row.querySelector("[data-status]").value,
          reason,
        });
        $("#sellerAdminStatus").textContent = "Plano/status atualizados e auditados.";
        await loadSellers();
      } catch (error) {
        $("#sellerAdminStatus").textContent = error.message;
        button.disabled = false;
      }
    });
    $("#customerCreateForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const data = await appRequest("/api/customers", "POST", { name: $("#newCustomerName").value.trim(), phone: $("#newCustomerPhone").value.trim() });
        $("#customerCreateStatus").textContent = "Cliente cadastrado na sua carteira.";
        $("#customerCreateForm").reset();
      } catch (error) { $("#customerCreateStatus").textContent = error.message; }
    });
    $("#customerLookupForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const phone = $("#lookupCustomerPhone").value.trim();
        const data = await appRequest("/api/customers?phone=" + encodeURIComponent(phone));
        $("#customerLookupResult").textContent = data.customer ? data.customer.display_name + " · " + data.customer.phone : "Cliente não encontrado nesta carteira.";
      } catch (error) { $("#customerLookupResult").textContent = error.message.includes("404") ? "Cliente não encontrado nesta carteira." : error.message; }
    });
    $("#generateRegistrationLink").addEventListener("click", async () => {
      try {
        const data = await appRequest("/api/registration-link", "POST", {});
        $("#publicRegistrationUrl").value = data.url;
        $("#publicRegistrationUrlBox").hidden = false;
        showStatus("Link público gerado. Você também pode transformá-lo em QR Code.");
      } catch (error) { showStatus(error.message, true); }
    });
    $("#copyRegistrationUrl").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText($("#publicRegistrationUrl").value); showStatus("Link de cadastro copiado."); }
      catch { $("#publicRegistrationUrl").select(); showStatus("Selecione e copie o link manualmente."); }
    });
    $("#copyInviteButton").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText($("#inviteResult").value); showStatus("Link de convite copiado."); }
      catch { $("#inviteResult").select(); showStatus("Selecione e copie o link manualmente."); }
    });
    $("#acceptInviteToken").value = sessionStorage.getItem(INVITE) || "";
    try {
      await loadConfig(); await handleOAuthCallback();
      if (session) await afterSignIn();
      else showStatus("Entre com seu e-mail, use o Google ou cadastre-se com um convite da plataforma.");
    } catch (error) { showStatus(error.message, true); }
    renderAccount();
  }
  window.CaixaFlowAuth = { getAccessToken, getAccount: refreshAccount };
  init();
})();
