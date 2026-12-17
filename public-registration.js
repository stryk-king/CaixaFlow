(() => {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("cadastro");
  if (!token) return;
  const panel = document.querySelector("#publicRegistrationPanel");
  if (!panel) return;
  if (!/^[a-fA-F0-9]{64}$/.test(token)) {
    panel.hidden = false;
    document.querySelector("#publicRegistrationStatus").textContent = "Este link de cadastro é inválido.";
    return;
  }
  panel.hidden = false;
  const status = document.querySelector("#publicRegistrationStatus");
  const form = document.querySelector("#publicRegistrationForm");
  const url = new URL(window.location.href);
  url.searchParams.delete("cadastro");
  history.replaceState({}, "", url.pathname + url.search + url.hash);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    status.textContent = "Enviando cadastro...";
    try {
      const response = await fetch("/api/register/" + token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: document.querySelector("#publicCustomerName").value.trim(),
          phone: document.querySelector("#publicCustomerPhone").value.trim(),
        }),
        cache: "no-store",
      });
      let data = {};
      try { data = await response.json(); } catch {}
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o cadastro.");
      form.reset();
      status.textContent = data.message || "Cadastro recebido.";
    } catch (error) {
      status.textContent = error.message;
    } finally { button.disabled = false; }
  });
})();
