import { Disclosure } from "../office/Disclosure.web";
import { useResults } from "../office/Cascade.web";
import { useState } from "react";
import { dateLabel, move } from "../office/dates";
import { Icon } from "../office/ui.web";
import { visitLabel, monthGrid, clinicDate, clock, type Visit } from "./model";

export function Month({ visits, zone }: { visits: Visit[]; zone: string }) {
  const today = clinicDate(new Date(), zone);
  const [day, setDay] = useState(today);
  const month = monthGrid(day.slice(0, 7), 0);
  useResults(".pt-calendar[open]", month.key);
  const byDay = new Map<string, Visit[]>();
  for (const item of visits) {
    const key = clinicDate(item.scheduled_start_at, zone);
    if (!key.startsWith(month.key)) continue;
    const items = byDay.get(key) ?? [];
    items.push(item);
    byDay.set(key, items);
  }
  function next(delta: number) {
    setDay(monthGrid(month.key, delta).days[0]);
  }
  const selected = byDay.get(day) ?? [];
  const monday = move(today, -((new Date(today).getUTCDay() + 6) % 7));
  const marked = new Set(
    visits
      .filter((v) => v.status !== "canceled")
      .map((v) => clinicDate(v.scheduled_start_at, zone)),
  );
  const week = Array.from({ length: 7 }, (_, i) => move(monday, i));
  return (
    <Disclosure className="pt-calendar">
      <summary aria-label="Calendário de consultas">
        <span className="pt-week-heading">
          Calendário <Icon name="chevron-down-outline" size={18} />
        </span>
        <span className="pt-week-track" aria-hidden="true">
          <span className="pt-week">
            {week.map((d) => (
              <span
                key={d}
                className={(d === today ? "today " : "") + (marked.has(d) ? "has-visit" : "")}
              >
                <span>{dateLabel(d, { weekday: "short" }).slice(0, 3)}</span>
                <b>{Number(d.slice(-2))}</b>
              </span>
            ))}
          </span>
        </span>
      </summary>
      <div className="pt-row">
        <button aria-label="Mês anterior" className="co-quiet" onClick={() => next(-1)}>
          <Icon name="chevron-back-outline" />
        </button>
        <strong aria-live="polite">{dateLabel(day, { month: "long", year: "numeric" })}</strong>
        <button aria-label="Próximo mês" className="co-quiet" onClick={() => next(1)}>
          <Icon name="chevron-forward-outline" />
        </button>
      </div>
      <div className="pt-month">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((w) => (
          <span key={w} aria-hidden="true">
            {w}
          </span>
        ))}
        {month.days.map((d, i) => {
          const marked = byDay.has(d);
          return (
            <button
              key={d}
              style={{ gridColumn: i === 0 ? month.offset + 1 : undefined }}
              className={marked ? "has-visit" : ""}
              aria-label={dateLabel(d) + (marked ? ", com registro" : "")}
              aria-pressed={day === d}
              aria-current={d === today ? "date" : undefined}
              onClick={() => setDay(d)}
            >
              {Number(d.slice(-2))}
            </button>
          );
        })}
      </div>
      <section aria-live="polite">
        <strong>{dateLabel(day)}</strong>
        {selected.length ? (
          selected.map((v) => (
            <p key={v.id}>
              {clock(v.scheduled_start_at, zone)} · {visitLabel(v)}
            </p>
          ))
        ) : (
          <p>Nenhuma consulta neste dia.</p>
        )}
      </section>
      <button className="co-quiet" onClick={() => setDay(today)}>
        Hoje
      </button>
    </Disclosure>
  );
}
