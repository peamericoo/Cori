import { Icon, type IconName } from "./ui.web";
import "./officeFields.css";

export const modalities = {
  online: "Online",
  presential: "Presencial",
  hybrid: "Híbrida",
};
const symbols: Record<keyof typeof modalities, IconName> = {
  online: "videocam-outline",
  presential: "location-outline",
  hybrid: "swap-horizontal-outline",
};

export function Modality({
  selected = "online",
  change,
}: {
  selected?: keyof typeof modalities;
  change?: (mode: keyof typeof modalities) => void;
}) {
  return (
    <div className="co-options" role="radiogroup" aria-label="Modalidade">
      {(Object.keys(modalities) as (keyof typeof modalities)[]).map((mode) => (
        <label key={mode}>
          <Icon name={symbols[mode]} size={21} />
          {modalities[mode]}
          <input
            type="radio"
            name="mode"
            value={mode}
            required
            {...(change
              ? { checked: selected === mode, onChange: () => change(mode) }
              : { defaultChecked: selected === mode })}
          />
        </label>
      ))}
    </div>
  );
}

export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function when(wall: string) {
  const [date, time] = wall.split("T");
  return date.split("-").reverse().join("/") + " às " + time;
}

export function zoneName(timezone: string) {
  if (timezone === "America/Sao_Paulo") return "São Paulo";
  return timezone.replace(/^America\//, "").replaceAll("_", " ");
}
