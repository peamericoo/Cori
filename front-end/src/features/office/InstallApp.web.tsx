import { useEffect, useState } from "react";
import { Icon, Dialog } from "./ui.web";

declare global {
  interface Window {
    coriInstallPrompt?: { prompt: () => Promise<unknown> };
    coriInstallFailed?: boolean;
  }
}

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [help, showHelp] = useState(false);
  const [failed, setFailed] = useState(Boolean(window.coriInstallFailed));
  const [installed, setInstalled] = useState(
    matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
  );
  useEffect(() => {
    const success = () => setInstalled(true);
    const failure = () => setFailed(true);
    window.addEventListener("appinstalled", success);
    window.addEventListener("cori:install-failed", failure);
    return () => {
      window.removeEventListener("appinstalled", success);
      window.removeEventListener("cori:install-failed", failure);
    };
  }, []);
  if (installed) return null;
  return (
    <>
      <button
        type="button"
        className="co-quiet"
        aria-label="Instalar o Cori"
        onClick={async () => {
          const prompt = window.coriInstallPrompt;
          if (!prompt || failed) {
            showHelp(true);
            return;
          }
          delete window.coriInstallPrompt;
          try {
            await prompt.prompt();
          } catch {
            showHelp(true);
          }
        }}
      >
        <Icon name={compact ? "download-outline" : "phone-portrait-outline"} />
        {!compact && "Instalar o Cori"}
      </button>
      {help && (
        <Dialog title="Cori na tela de início" close={() => showHelp(false)}>
          {failed || !window.isSecureContext || !("serviceWorker" in navigator) ? (
            <p role="alert">
              A instalação está indisponível. Confira sua conexão e abra o Cori por HTTPS em um
              navegador atualizado.
            </p>
          ) : (
            <>
              <p>
                <strong>iPhone ou iPad</strong>
              </p>
              <p>
                No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Se aparecer a
                opção, escolha Abrir como App Web.
              </p>
              <p>
                <strong>Android</strong>
              </p>
              <p>
                No Chrome, abra o menu e escolha Instalar aplicativo ou Adicionar à tela inicial.
              </p>
              <p>
                Você precisa de internet para consultar sua agenda. Em um aparelho compartilhado,
                saia da conta após o uso.
              </p>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
