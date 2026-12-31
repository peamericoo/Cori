import { SoundSettings } from "../sounds/SoundSettings.web";
import { cue } from "../sounds/cues";
import { owlCall } from "../sounds/owl";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../office/ui.web";
import { guideIndex } from "./model";

export const destinations: [string, IconName][] = [
  ["Início", "home-outline"],
  ["Consultas", "calendar-outline"],
  ["Avisos", "notifications-outline"],
  ["Conta", "person-circle-outline"],
];
const steps: [number, string, string, number][] = [
  [0, "Oi, eu sou a Cori.", "Vou mostrar como usar o app. Pode me chamar a qualquer hora.", 0],
  [
    0,
    "Sua próxima consulta",
    "A psicóloga propõe um horário. Você pode confirmar ou recusar. As corujinhas abrem seu diário privado.",
    2,
  ],
  [
    1,
    "Consultas",
    "Veja suas datas e envie uma observação. Se faltou, abra a consulta em Anteriores para justificar.",
    3,
  ],
  [2, "Avisos", "Toque no aviso para abrir a consulta. Só a psicóloga pode mudar o horário.", 7],
  [3, "Sua conta", "Ajuste os avisos, o som e as cores. Para me chamar, toque na coruja.", 8],
];
async function guideKey(owner: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("cori.guide." + owner),
  );
  return (
    "guide.v1." + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}
export function useGuide(owner: string, navigate: (tab: number) => void, automatic = true) {
  const [tip, setTip] = useState<number>();
  const [key, setKey] = useState("");
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void (async () => {
      let id = "",
        value = null;
      try {
        id = await guideKey(owner);
        value = localStorage.getItem(id);
      } catch {
        /* Session-only when storage is unavailable. */
      }
      if (!active) return;
      setKey(id);
      const step = guideIndex(value, steps.length);
      setIndex(step);
      setVisible(automatic && value === null);
    })();
    return () => {
      active = false;
    };
  }, [owner, automatic]);
  function move(next: number, show = true) {
    setTip(undefined);
    const done = next === steps.length;
    if (key)
      try {
        localStorage.setItem(key, done ? "done" : String(next));
      } catch {
        /* optional */
      }
    setIndex(next);
    setVisible(show && !done);
    if (show) navigate(done ? 0 : steps[next][0]);
  }
  const [tab, title, text, pose] = steps[tip === undefined ? index : tip + 1] ?? steps[0];
  return {
    explain: (area: number) => {
      if (visible) {
        move(index, false);
        return;
      }
      if (tip !== undefined) {
        setTip(undefined);
        return;
      }
      void owlCall();
      setTip(area);
    },
    pause: () => {
      setTip(undefined);
      if (visible) move(index, false);
    },
    active: visible || tip !== undefined ? tab : -1,
    restart: (
      <div className="pt-row">
        {index < steps.length && !visible && (
          <button
            onClick={() => {
              void owlCall();
              move(index);
            }}
          >
            <Icon name="play-outline" />
            Retomar guia
          </button>
        )}
        <button
          onClick={() => {
            void owlCall();
            move(0);
          }}
        >
          <Icon name="refresh-outline" />
          Rever guia
        </button>
      </div>
    ),
    panel: (visible || tip !== undefined) && (
      <section className="pt-guide" aria-label="Guia da Cori">
        <div className="pt-dialogue">
          <div className="pt-character" aria-hidden="true">
            <svg viewBox="0 0 110 110" fill="currentColor">
              <path d="M88 4Q89 14 96 15Q89 16 88 26Q86 16 80 15Q86 14 88 4M9 33Q10 39 15 40Q10 41 9 47Q8 41 3 40Q8 39 9 33M104 34Q105 40 109 41Q105 41 104 47Q103 41 99 41Q103 40 104 34" />
            </svg>
            <img key={index} alt="" src={"/guide/cori" + pose + ".png"} />
          </div>
          <div className="pt-speech" aria-live="polite" aria-atomic="true">
            {index === 0 && tip === undefined && <strong>{title}</strong>}
            {index === 1 && tip === undefined && <strong>{title}</strong>}
            <p key={index}>{text}</p>
          </div>
          {tip === undefined && (
            <div
              className="pt-steps"
              role="progressbar"
              aria-label="Etapa do guia"
              aria-valuenow={index + 1}
              aria-valuemin={1}
              aria-valuemax={steps.length}
            >
              {steps.map((step, i) => (
                <i key={step[1]} data-current={i === index} />
              ))}
            </div>
          )}
          <div className="pt-commands">
            <SoundSettings compact />
            {tip !== undefined ? (
              <>
                <button
                  className="co-quiet pt-skip"
                  onClick={() => {
                    void owlCall();
                    move(0);
                  }}
                >
                  Ver guia
                </button>
                <button className="co-primary pt-continue" onClick={() => setTip(undefined)}>
                  Entendi
                </button>
              </>
            ) : (
              <>
                <button
                  className="co-quiet"
                  aria-label="Pausar guia"
                  onClick={() => move(index, false)}
                >
                  <Icon name="pause-outline" size={18} />
                </button>
                <button className="co-quiet pt-skip" onClick={() => move(steps.length)}>
                  Pular
                </button>
                {index > 0 && (
                  <button
                    className="co-quiet"
                    aria-label="Voltar no guia"
                    onClick={() => {
                      void cue("step");
                      move(index - 1);
                    }}
                  >
                    <Icon name="chevron-back" size={19} />
                  </button>
                )}
                <button
                  className="co-primary pt-continue"
                  onClick={() => {
                    if (index === steps.length - 1) void cue("saved");
                    else void owlCall();
                    move(index + 1);
                  }}
                >
                  {index === steps.length - 1 ? "Concluir" : "Avançar"}
                  <Icon name="caret-forward" size={14} />
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    ),
  };
}
