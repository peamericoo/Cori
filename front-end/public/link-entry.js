// Runs before the router can copy credentials into navigation state or browser history.
(() => {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  function pending(value) {
    const id =
      typeof value === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)
        ? value.toLowerCase()
        : "inbox";
    try {
      window.sessionStorage.setItem("cori.pending", id);
    } catch {
      /* optional */
    }
    window.dispatchEvent(new CustomEvent("cori:pending", { detail: id }));
  }
  window.navigator?.serviceWorker?.addEventListener("message", (event) => {
    if (
      event.source === window.navigator.serviceWorker.controller &&
      event.data?.type === "cori:pending"
    )
      pending(event.data.notice);
  });
  if (url.pathname === "/" && fragment.has("aviso")) {
    window.history.replaceState(null, "", "/");
    pending(fragment.get("aviso"));
    return;
  }
  const values = [...url.searchParams.getAll("token"), ...fragment.getAll("token")];
  if (!values.length) return;
  url.searchParams.delete("token");
  window.history.replaceState(null, "", url.pathname + url.search);
  const path = url.pathname.replace(/\/$/, "");
  if (values.length !== 1 || !values[0] || values[0].length > 1024) return;
  if (
    !/^\/paciente\/(convite|inbox|preferencias-notificacao|sessoes|atividades|formularios)$/.test(
      path,
    )
  )
    return;
  // The classic tab navigator mounts several pages at once. Only the intended page may claim it.
  window.coriReadLink = (destination) => (destination === path ? values[0] : undefined);
  window.setTimeout(() => {
    delete window.coriReadLink;
  }, 30000);
})();
