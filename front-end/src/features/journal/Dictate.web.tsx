import { useRef, useState, useEffect } from "react";
import { Icon } from "../office/ui.web";
import { localPortuguese, punctuate, type Engine, type Recognition } from "./speech";

type Props = { active: boolean; listen: (on: boolean) => void; add: (s: string) => void };
export function Dictate({ active, listen, add }: Props) {
  const [message, say] = useState("");
  const [live, show] = useState("");
  const recording = useRef<Recognition | null>(null);
  const alive = useRef(false);
  const want = useRef(false);
  const writing = useRef(add);
  writing.current = add;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      want.current = false;
      recording.current?.abort();
      recording.current = null;
    };
  }, []);
  function end() {
    want.current = false;
    recording.current = null;
    show("");
    listen(false);
  }
  async function start() {
    say("");
    listen(true);
    want.current = true;
    const engines = window as Window & {
      SpeechRecognition?: Engine;
      webkitSpeechRecognition?: Engine;
    };
    try {
      const local = await localPortuguese(
        engines.SpeechRecognition ?? engines.webkitSpeechRecognition,
      );
      if (!alive.current || !want.current) return;
      if (!local) {
        say(
          "O ditado local em português não está disponível neste aparelho. Você pode digitar sua nota.",
        );
        end();
        return;
      }
      recording.current = local;
      let progressed = false;
      local.onresult = (e) => {
        if (recording.current !== local) return;
        let partial = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          if (result.isFinal) {
            const words = punctuate(result[0].transcript);
            if (words) {
              progressed = true;
              writing.current(words);
            }
          } else partial += result[0].transcript;
        }
        show(partial);
      };
      local.onerror = (e) => {
        if (recording.current !== local) return;
        say(
          e.error === "not-allowed"
            ? "Acesso ao microfone negado. Você pode digitar."
            : "Ditado interrompido. Confira o texto antes de continuar.",
        );
        end();
      };
      local.onend = () => {
        if (recording.current !== local) return;
        if (want.current && progressed && alive.current && !document.hidden) {
          progressed = false;
          try {
            local.start();
            return;
          } catch {
            say("Toque em Ditar para continuar.");
          }
        }
        end();
      };
      local.start();
    } catch {
      if (alive.current) {
        end();
        say("Não foi possível iniciar o ditado local.");
      }
    }
  }
  function stop() {
    want.current = false;
    if (recording.current) recording.current.stop();
    else end();
  }
  return (
    <>
      <div className="jr-rec">
        <button
          type="button"
          aria-pressed={active}
          onClick={() => (active ? stop() : void start())}
        >
          <Icon name={active ? "stop-circle-outline" : "mic-outline"} />
          {active ? "Parar ditado" : "Ditar em português"}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {active && (
        <div role="status" className="jr-dictation">
          {live
            ? live
                .trim()
                .split(/\s+/)
                .map((word, i) => <span key={i + word}>{word} </span>)
            : "Preparando ou ouvindo…"}{" "}
        </div>
      )}
    </>
  );
}
