/* eslint-env browser */
if (window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
    window.coriInstallFailed = true;
    window.dispatchEvent(new Event("cori:install-failed"));
  });
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  window.coriInstallPrompt = event;
});
window.addEventListener("appinstalled", () => {
  delete window.coriInstallPrompt;
});
