import { DeviceAccess } from "../auth/screens/DeviceAccess.web";
import { ScreenAction } from "./ActionDock.web";
import { Landscape } from "./Landscape.web";
import { ThemeChoices } from "../office/ThemeChoices.web";
import { SoundSettings } from "../sounds/SoundSettings.web";
import { useCallback, useState } from "react";
import { officeApi, type Availability } from "./admin";
import { authStore } from "../auth/store/authStore";
import { PushSettings } from "../portal/PushSettings.web";
import { InstallApp } from "./InstallApp.web";
import { Go, Icon, Failure, useSubmit, useResource, useToken } from "./ui.web";
import { localTime, toInstant } from "./dates";
import { Info, Review, StepForm } from "./Flow.web";
import { when, zoneName } from "./OfficeFields.web";

export function Hours() {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => officeApi(token).availability(), [token]),
    false,
  );
  if (error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Carregando horários…</p>;
  return <HoursEditor initial={data} token={token} />;
}

const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function HoursSummary({ rules }: { rules: Availability }) {
  return (
    <div className="co-input-stack">
      <Review
        rows={[
          ["Fuso", zoneName(rules.timezone)],
          ["Dias", rules.weekdays.map((n) => days[n - 1]).join(" · ")],
          ["Expediente", rules.start + " – " + rules.end],
          ["Consulta", rules.slot_minutes + " min"],
          ["Intervalo", rules.break_minutes + " min"],
          ["Bloqueios", rules.blocks.length || "Nenhum"],
        ]}
      />
      {rules.blocks.map((b, index) => (
        <p key={index}>
          {when(localTime(b.start_at, rules.timezone))} —{" "}
          {when(localTime(b.end_at, rules.timezone))}
        </p>
      ))}
    </div>
  );
}

function HoursEditor({ initial, token }: { initial: Availability; token: string }) {
  const [saved, setSaved] = useState(initial);
  const [editing, edit] = useState(false);
  const [blocks, setBlocks] = useState(initial.blocks);
  const [tz, setTz] = useState(initial.timezone);
  const [issue, warn] = useState("");
  const { run, notice, busy, reset } = useSubmit();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const summary = (
    <section className="co-config">
      <header className="co-vista">
        <Landscape scene="hours" />
        <h1>Disponibilidade</h1>
      </header>
      <ScreenAction>
        <button
          className="co-primary"
          onClick={() => {
            setBlocks(saved.blocks);
            setTz(saved.timezone);
            setFrom("");
            setTo("");
            warn("");
            reset();
            edit(true);
          }}
        >
          <Icon name="pencil-outline" /> Editar horários
        </button>
      </ScreenAction>
      {!editing && notice}
      <div className="co-sheet">
        <HoursSummary rules={saved} />
        <div className="co-info-line">
          <span>Regras da agenda</span>
          <Info label="Regras da agenda">
            Estes horários valem para novas reservas e reagendamentos. Ao bloquear um período, as
            consultas que já existem continuam na agenda.
          </Info>
        </div>
      </div>
    </section>
  );
  if (!editing) return summary;
  const zones = [
    ...new Set([
      saved.timezone,
      "America/Sao_Paulo",
      "America/Fortaleza",
      "America/Recife",
      "America/Bahia",
      "America/Manaus",
      "America/Cuiaba",
      "America/Rio_Branco",
      "America/Noronha",
      "UTC",
      ...Intl.supportedValuesOf("timeZone"),
    ]),
  ];
  function schedule(values: FormData): Availability {
    return {
      timezone: tz,
      weekdays: values.getAll("days").map(Number),
      start: String(values.get("from")),
      end: String(values.get("to")),
      slot_minutes: Number(values.get("duration")),
      break_minutes: Number(values.get("break")),
      notice_hours: saved.notice_hours,
      enabled: false,
      blocks,
    };
  }
  const form = (
    <StepForm
      busy={busy}
      submitLabel="Salvar horários"
      notice={notice}
      onClose={() => {
        reset();
        edit(false);
      }}
      steps={[
        {
          title: "Qual é o fuso do consultório?",
          help: "Sua agenda e a do paciente usam o horário desta região, mesmo em viagens.",
          body: (
            <select aria-label="Fuso horário" value={tz} onChange={(e) => setTz(e.target.value)}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          ),
        },
        {
          title: "Em quais dias você atende?",
          help: "Escolha os dias habituais de atendimento. Você pode reservar folgas e feriados na etapa de bloqueios.",
          body: (
            <div className="co-options co-weekdays" role="group" aria-label="Dias da semana">
              {days.map((day, i) => (
                <label key={day}>
                  {day}
                  <input
                    type="checkbox"
                    name="days"
                    value={i + 1}
                    defaultChecked={saved.weekdays.includes(i + 1)}
                  />
                </label>
              ))}
            </div>
          ),
          validate: (form) =>
            new FormData(form).has("days")
              ? undefined
              : "Escolha pelo menos um dia de atendimento.",
        },
        {
          title: "Qual é o horário de atendimento?",
          help: "Use o mesmo período para os dias selecionados. O início e o fim devem estar no mesmo dia.",
          body: (
            <div className="co-input-stack">
              <label>
                Início
                <input required type="time" name="from" defaultValue={saved.start} />
              </label>
              <label>
                Fim
                <input required type="time" name="to" defaultValue={saved.end} />
              </label>
              <p>Horário de {zoneName(tz)}</p>
            </div>
          ),
          validate: (form) => {
            const { start, end } = schedule(new FormData(form));
            if (start >= end) return "O fim do expediente precisa ser posterior ao início.";
          },
        },
        {
          title: "Quanto dura cada consulta?",
          help: "Esta duração sugere o término das consultas na agenda. Use entre 10 e 240 minutos.",
          body: (
            <label>
              Duração em minutos
              <input
                type="number"
                inputMode="numeric"
                name="duration"
                required
                min={10}
                max={240}
                defaultValue={saved.slot_minutes}
              />
            </label>
          ),
          validate: (form) => {
            const { start, end, slot_minutes } = schedule(new FormData(form));
            const minutes = (time: string) => 60 * Number(time.slice(0, 2)) + Number(time.slice(3));
            if (minutes(end) - minutes(start) < slot_minutes)
              return "A consulta precisa caber no período de atendimento.";
          },
        },
        {
          title: "Quanto tempo deixar entre consultas?",
          help: "Reserve até 120 minutos para a pausa entre atendimentos. Use zero para horários seguidos.",
          body: (
            <label>
              Intervalo em minutos
              <input
                type="number"
                inputMode="numeric"
                name="break"
                required
                min={0}
                max={120}
                defaultValue={saved.break_minutes}
              />
            </label>
          ),
        },
        {
          title: "Quer bloquear algum período?",
          help: "Bloqueie um período de folga ou férias. Para manter a agenda como está, deixe as duas datas em branco e continue.",
          body: (
            <div className="co-input-stack">
              <label>
                Bloquear a partir de
                <input
                  type="datetime-local"
                  value={from}
                  onChange={(e) => {
                    warn("");
                    setFrom(e.target.value);
                  }}
                />
              </label>
              <label>
                Bloquear até
                <input
                  type="datetime-local"
                  value={to}
                  onChange={(e) => {
                    warn("");
                    setTo(e.target.value);
                  }}
                />
              </label>
              {issue && <Failure message={issue} />}
              <button
                type="button"
                onClick={() => {
                  if (blocks.length >= 200) {
                    warn("A agenda comporta até 200 bloqueios.");
                    return;
                  }
                  try {
                    if (!from || !to || from >= to) throw new Error();
                    const start_at = toInstant(from, tz),
                      end_at = toInstant(to, tz);
                    if (
                      blocks.some(
                        (b) =>
                          Date.parse(b.start_at) === Date.parse(start_at) &&
                          Date.parse(b.end_at) === Date.parse(end_at),
                      )
                    ) {
                      warn("Este período já está na lista.");
                      return;
                    }
                    setBlocks([...blocks, { start_at, end_at }]);
                    setFrom("");
                    setTo("");
                    warn("");
                  } catch {
                    warn("Confira o início e o fim do bloqueio.");
                  }
                }}
              >
                <Icon name="add-circle-outline" /> Adicionar bloqueio
              </button>
              {blocks.map((b, i) => (
                <div className="co-block" key={i}>
                  <span>
                    {when(localTime(b.start_at, tz))}
                    <br />
                    {when(localTime(b.end_at, tz))}
                  </span>
                  <button
                    type="button"
                    aria-label={"Remover bloqueio de " + when(localTime(b.start_at, tz))}
                    onClick={() => {
                      setBlocks(blocks.filter((_, idx) => i !== idx));
                      warn("");
                    }}
                  >
                    <Icon name="trash-outline" /> Remover
                  </button>
                </div>
              ))}
            </div>
          ),
          validate: () =>
            from || to ? "Adicione o bloqueio ou limpe as duas datas para continuar." : undefined,
        },
        {
          title: "Confira os horários",
          help: "Ao salvar, estas regras passam a valer para novas reservas e reagendamentos.",
          body: (values: FormData) => (
            <div className="co-input-stack">
              <HoursSummary rules={schedule(values)} />
              <p>As consultas já marcadas permanecem na agenda.</p>
            </div>
          ),
        },
      ]}
      onSubmit={(e, dismiss) => {
        e.preventDefault();
        const rules = schedule(new FormData(e.currentTarget));
        void run(async () => {
          const result = await officeApi(token).updateHours(rules);
          setSaved(result);
          dismiss(() => edit(false));
        });
      }}
    />
  );
  return (
    <>
      {summary}
      {form}
    </>
  );
}

export function AccessList() {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => officeApi(token).sessions(), [token]),
  );
  const { busy, run, notice } = useSubmit();
  return (
    <section>
      <header className="co-vista">
        <Landscape scene="access" />
        <div>
          <h1>Minha conta</h1>
        </div>
      </header>
      <div className="co-sheet co-settings">
        <Go path="/psicologo/configuracoes">
          <Icon name="settings-outline" />
          Consultório e lembretes
        </Go>
        <Go path="/psicologo/sessao?aba=horarios">
          <Icon name="time-outline" />
          Disponibilidade e bloqueios
        </Go>
        <InstallApp />
        <PushSettings token={token} />
        <ThemeChoices />
        <SoundSettings />
        <DeviceAccess />
      </div>
      <div className="co-sheet">
        <div className="co-info-line">
          <strong>Acessos</strong>
          <Info label="Acessos">
            Encerre sessões que você não reconhece. Cada dispositivo volta a pedir login quando o
            acesso termina.
          </Info>
        </div>
        {error && <Failure message={error} again={retry} />}
        {notice}
        {data?.map((access) => (
          <div className="co-row" key={access.id}>
            <div>
              <strong>{access.current ? "Esta sessão" : "Outra sessão"}</strong>
              <p>Expira em {new Date(access.expires_at).toLocaleString("pt-BR")}</p>
            </div>
            {!access.current && (
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Encerrar esta sessão?"))
                    void run(async () => {
                      await officeApi(token).revoke(access.id);
                      retry();
                    }, "Sessão encerrada.");
                }}
              >
                <Icon name="log-out-outline" />
                Encerrar
              </button>
            )}
          </div>
        ))}
        <button type="button" className="danger" onClick={() => void authStore.actions.logout()}>
          <Icon name="log-out-outline" />
          Sair deste aparelho
        </button>
      </div>
    </section>
  );
}

export { Finance } from "./Finance.web";
