import { useEffect, useRef, useState } from "react";
import { segments, type Segment, type appointmentsByStatus } from "./appointments";
import { ChangingValue } from "./ChangingValue.web";
import { localTime } from "./dates";
import { Icon } from "./ui.web";
import "./indicators.css";

type Groups = ReturnType<typeof appointmentsByStatus>;
const symbols = ["calendar-outline", "checkmark-circle-outline", "time-outline"] as const;

// One visible change per tick. Pauses cancel the clock and any transition
// in progress, retaining the current row for keyboard or pointer users.
export function Indicators({
  groups,
  tz,
  privateNames,
  selected,
  select,
  paused,
  loading,
}: {
  groups: Groups;
  tz: string;
  privateNames: boolean;
  selected: Segment | null;
  select: (next: Segment | null) => void;
  paused: boolean;
  loading: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [indices, rotate] = useState([0, 0, 0]);
  const [leaving, fade] = useState(-1);
  const queue = segments.map((name, i) => (groups[name].length > 1 ? i : "")).join("");
  const cursor = useRef(0);

  useEffect(() => {
    const root = panel.current;
    if (!queue || !root || paused || privateNames || loading) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    let visible = true;
    let hover = false;
    const delay = queue.length > 1 ? 3400 : 5700;
    function stop() {
      clearTimeout(timer);
      fade(-1);
    }
    function resume() {
      stop();
      if (!visible || document.hidden || media.matches || hover || root?.matches(":focus-within"))
        return;
      timer = window.setTimeout(() => {
        const i = Number(queue[cursor.current % queue.length]);
        fade(i);
        timer = window.setTimeout(() => {
          cursor.current++;
          rotate((current) =>
            current.map((position, index) => (index === i ? position + 1 : position)),
          );
          resume();
        }, 160);
      }, delay);
    }
    const enter = () => {
      hover = true;
      stop();
    };
    const leave = () => {
      hover = false;
      resume();
    };
    const blur = () => queueMicrotask(resume);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      resume();
    });
    observer.observe(root);
    document.addEventListener("visibilitychange", resume);
    media.addEventListener("change", resume);
    root.addEventListener("pointerenter", enter);
    root.addEventListener("pointerleave", leave);
    root.addEventListener("pointercancel", leave);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", blur);
    resume();
    return () => {
      visible = false;
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", resume);
      media.removeEventListener("change", resume);
      root.removeEventListener("pointerenter", enter);
      root.removeEventListener("pointerleave", leave);
      root.removeEventListener("pointercancel", leave);
      root.removeEventListener("focusin", stop);
      root.removeEventListener("focusout", blur);
    };
  }, [paused, privateNames, queue, loading]);

  return (
    <div
      ref={panel}
      className="co-metrics"
      role="group"
      aria-label="Filtrar consultas do dia"
      aria-busy={loading}
    >
      {segments.map((name, i) => {
        const rows = groups[name];
        const row = rows.length ? rows[indices[i] % rows.length] : undefined;
        const fullName = privateNames ? "Paciente" : row?.patientName;
        const words = fullName?.trim().split(/\s+/);
        const compact = words && words.length > 2 ? words[0] + " " + words.at(-1) : fullName;
        return (
          <button
            key={name}
            disabled={loading}
            aria-pressed={selected === name}
            aria-label={name + " · " + (loading ? "Carregando" : rows.length)}
            onClick={() => select(selected === name ? null : name)}
          >
            <span className="mi-label">
              <Icon name={symbols[i]} size={16} />
              {name}
            </span>
            <strong>
              <ChangingValue value={loading ? "–" : String(rows.length)} />
            </strong>
            <span aria-hidden="true" className="mi-caption" data-out={i === leaving}>
              {row ? (
                <>
                  <span className="mi-full">{fullName}</span>
                  <span className="mi-short">{compact}</span>
                  <time dateTime={row.scheduledStartAt}>
                    {localTime(row.scheduledStartAt, tz).slice(11)}
                  </time>
                </>
              ) : (
                <span>{loading ? "Carregando" : "Nenhuma"}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
