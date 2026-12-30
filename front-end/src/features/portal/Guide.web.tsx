import { SoundSettings } from "../sounds/SoundSettings.web";
import { cue } from "../sounds/cues";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../office/ui.web";
import { guideIndex } from "./model";

export const destinations: [string, IconName][] = [
  ["Início", "home-outline"],
  ["Horários", "time-outline"],
  ["Materiais", "albums-outline"],
  ["Avisos", "notifications-outline"],
  ["Conta", "person-outline"],
];
const steps: [number, string, string, number][] = [
  [0, "Oi, eu sou a Cori.", "Vamos explorar o app juntos?", 0],
  [0, "Sua próxima consulta", "Confirme ou troque o horário aqui.", 2],
  [1, "Horários livres", "Escolha um dia e toque na hora que prefere.", 3],
  [2, "Materiais", "Abra uma atividade ou retome um rascunho.", 1],
  [3, "Avisos", "Confira as novidades do consultório.", 7],
  [4, "Sua conta", "Ajuste os avisos, o som e as cores.", 8],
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
export function useGuide(owner: string, navigate: (tab: number) => void) {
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
      setVisible(value === null);
    })();
    return () => {
      active = false;
    };
  }, [owner]);
  function move(next: number, show = true) {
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
  const [tab, title, text, pose] = steps[index] ?? steps[0];
  return {
    pause: () => {
      if (visible) move(index, false);
    },
    active: visible ? tab : -1,
    restart: (
      <div className="pt-row">
        {index < steps.length && !visible && (
          <button onClick={() => move(index)}>
            <Icon name="play-outline" />
            Retomar guia
          </button>
        )}
        <button
          onClick={() => {
            void cue("hello");
            move(0);
          }}
        >
          <Icon name="refresh-outline" />
          Rever guia
        </button>
      </div>
    ),
    panel: visible && (
      <section className="pt-guide" aria-label="Guia da Cori">
        <div className="pt-dialogue">
          <div className="pt-character" aria-hidden="true">
            <svg viewBox="0 0 110 110" fill="currentColor">
              <path d="M88 4Q89 14 96 15Q89 16 88 26Q86 16 80 15Q86 14 88 4M9 33Q10 39 15 40Q10 41 9 47Q8 41 3 40Q8 39 9 33M104 34Q105 40 109 41Q105 41 104 47Q103 41 99 41Q103 40 104 34" />
            </svg>
            <img key={index} alt="" src={"/guide/cori" + pose + ".png"} />
          </div>
          <div className="pt-speech" aria-live="polite" aria-atomic="true">
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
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
          <div className="pt-commands">
            <SoundSettings compact />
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
                void cue(index === steps.length - 1 ? "saved" : "step");
                move(index + 1);
              }}
            >
              {index === steps.length - 1 ? "Concluir" : "Avançar"}
              <Icon name="caret-forward" size={14} />
            </button>
          </div>
        </div>
      </section>
    ),
  };
}
