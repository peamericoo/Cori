import { useEffect, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { OwlVoice, OwlButton } from "./Flow.web";
import { Icon } from "./ui.web";
import { owlCall } from "../sounds/owl";
import "./tools.css";

const tour = [
  [
    "sessao",
    "Olá, sou a Cori! Vamos conhecer seu consultório? Depois, toque em mim para rever qualquer parte.",
    0,
  ],
  [
    "sessao",
    "Aqui você vê como está o dia. Toque em Nova consulta para escolher quem vai atender.",
    2,
  ],
  [
    "agenda",
    "Escolha um dia e toque na consulta. Aí você pode confirmar, reagendar ou cancelar.",
    3,
  ],
  ["pacientes", "Procure pelo nome ou cadastre um paciente. Confira os dados antes de salvar.", 1],
  [
    "sessao?aba=financeiro",
    "Escolha o período. Abra uma consulta para registrar ou corrigir o pagamento.",
    5,
  ],
  [
    "sessao?aba=horarios",
    "Defina os dias e os horários em que você atende. Bloqueie as pausas e os dias de folga.",
    6,
  ],
  [
    "timeline",
    "Toque em um aviso para abrir a pendência. No histórico, acompanhe o que já aconteceu.",
    7,
  ],
  [
    "atividades",
    "Escolha um paciente e prepare uma atividade. Depois, acompanhe como ele está indo.",
    2,
  ],
  [
    "formularios",
    "Monte suas perguntas. Revise o formulário antes de enviar e volte aqui para ver as respostas.",
    3,
  ],
  [
    "triagens",
    "Crie uma triagem para o primeiro contato. Quando alguém responder, volte aqui para revisar.",
    1,
  ],
  ["configuracoes", "Confira os dados do consultório, os valores e as regras de atendimento.", 5],
  [
    "sessao?aba=acessos",
    "Aqui você ajusta a aparência, os sons e os avisos. Confira seus acessos e saia ao terminar.",
    8,
  ],
] as const;

export function OfficeGuide({
  owner,
  section,
  menu,
  hideMenu,
}: {
  owner: string;
  section: string;
  menu: boolean;
  hideMenu: () => void;
}) {
  const router = useRouter();
  const [position, update] = useState<number>();
  const key = useRef("");
  const active = useRef(section);
  const visible = useRef(false);
  visible.current = position !== undefined;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const id = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode("cori.pro.guide." + owner),
        );
        if (cancelled) return;
        key.current =
          "cori.pro.v1." +
          Array.from(new Uint8Array(id), (b) => b.toString(16).padStart(2, "0")).join("");
        if (localStorage.getItem(key.current) || sessionStorage.getItem("cori.pending")) return;
      } catch {
        /* Show once for this mounted profile. */
      }
      if (!cancelled && active.current === "sessao") update(0);
    })();
    return () => {
      cancelled = true;
    };
  }, [owner]);
  function finish() {
    update(undefined);
    try {
      if (key.current) localStorage.setItem(key.current, "seen");
    } catch {
      /* Local persistence is optional. */
    }
  }
  useEffect(() => {
    if (visible.current && (section !== active.current || menu)) finish();
    active.current = section;
  }, [section, menu]);
  function move(i: number) {
    if (i === tour.length) {
      finish();
      router.navigate("/psicologo/sessao");
      return;
    }
    void owlCall();
    const to = tour[i][0];
    if (section !== to) {
      active.current = to;
      router.navigate("/psicologo/" + to);
    }
    update(i);
  }
  useEffect(() => {
    if (!menu) return;
    function start() {
      hideMenu();
      update(0);
      active.current = "sessao";
      router.navigate("/psicologo/sessao");
      void owlCall();
    }
    window.addEventListener("cori:guide", start);
    return () => window.removeEventListener("cori:guide", start);
  }, [menu, hideMenu, router]);
  const open = position !== undefined;
  const i = position ?? 0;
  const current = Math.max(
    0,
    tour.findIndex(([route]) => route === section),
  );
  return (
    <>
      {!menu && !open && (
        <div className="co-guide-call">
          <OwlButton
            active={open}
            label={open ? "Fechar guia da Cori" : "Guia da Cori"}
            onClick={() => {
              if (open) {
                finish();
                return;
              }
              hideMenu();
              move(current);
            }}
          />
        </div>
      )}
      {open && !menu && (
        <section className="co-pro-talk" aria-label="Guia da Cori">
          <img src={"/guide/cori" + tour[i][2] + ".png"} alt="" />
          <div aria-live="polite" aria-atomic="true" key={i}>
            {tour[i][1]}
          </div>
          <span className="co-talk-actions">
            <OwlVoice />
            {i > 0 && (
              <button className="co-quiet" aria-label="Voltar no guia" onClick={() => move(i - 1)}>
                <Icon name="arrow-back-outline" />
              </button>
            )}
            <button className="co-quiet" onClick={finish}>
              Pular guia
            </button>
            <button className="co-primary" onClick={() => move(i + 1)}>
              {i === tour.length - 1 ? "Concluir" : "Avançar"}
            </button>
          </span>
        </section>
      )}
    </>
  );
}
