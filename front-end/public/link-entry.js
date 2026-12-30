// Runs before the router can copy credentials into navigation state or browser history.
(() => {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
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
