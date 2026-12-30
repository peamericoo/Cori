import { useSyncExternalStore } from "react";
import { owlCall } from "./owl";
import { Info } from "../office/Flow.web";
import { Icon } from "../office/ui.web";
import { cue, readSound, setLevel, subscribeSound, switchSound } from "./cues";
import "./sound.css";

export function SoundSettings({
  compact = false,
  inline = false,
}: {
  compact?: boolean;
  inline?: boolean;
}) {
  const { enabled, level, unavailable } = useSyncExternalStore(
    subscribeSound,
    readSound,
    readSound,
  );
  const toggle = (
    <button
      type="button"
      aria-pressed={enabled}
      aria-label={enabled ? "Silenciar sons da Cori" : "Ativar sons da Cori"}
      onClick={() => switchSound(!enabled)}
    >
      <Icon name={enabled ? "volume-medium-outline" : "volume-mute-outline"} />
      {!compact && (enabled ? "Som ligado" : "Som desligado")}
    </button>
  );
  const problem = unavailable && (
    <p role="status">O áudio não está disponível agora. Você pode continuar em silêncio.</p>
  );
  if (compact)
    return (
      <div className="co-sound-mini">
        {toggle}
        {problem}
      </div>
    );
  return (
    <section aria-label="Sons da Cori" className="co-sound">
      {!inline && <strong>Sons da Cori</strong>}
      <div>
        {toggle}
        <button type="button" onClick={() => void cue("saved", true)} disabled={!level}>
          <Icon name="play-outline" />
          Ouvir prévia
        </button>
      </div>
      <button
        type="button"
        disabled={!level}
        onClick={() => {
          if (!enabled) switchSound(true);
          void owlCall();
        }}
      >
        <Icon name="musical-notes-outline" />
        {enabled ? "Ouvir a Cori" : "Ativar e ouvir a Cori"}
      </button>
      <div style={{ alignItems: "center" }}>
        <label style={{ flex: 1, minWidth: 160 }}>
          Volume
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value={level}
            onChange={(e) => setLevel(e.target.valueAsNumber)}
          />
          <span>{level}%</span>
        </label>
        <Info label="Sobre os sons">
          Os sons duram só nesta sessão, com o app aberto. Você pode ouvir uma prévia antes de
          ativar.
        </Info>
      </div>
      {problem}
    </section>
  );
}
