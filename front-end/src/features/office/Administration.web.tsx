import { ThemeChoices } from "../office/ThemeChoices.web";
import { SoundSettings } from "../sounds/SoundSettings.web";
import { useCallback, useEffect, useRef, useState } from "react";
import { officeApi, paymentTotals, type Availability, type Payment } from "./admin";
import { authStore } from "../auth/store/authStore";
import { PushSettings } from "../portal/PushSettings.web";
import { InstallApp } from "./InstallApp.web";
import { Go, Icon, Failure, useSubmit, useResource, useToken } from "./ui.web";
import { localTime, toInstant } from "./dates";
import { Info, Review, StepForm } from "./Flow.web";
import { brl, when, zoneName } from "./OfficeFields.web";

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
          ["Reservas pelo paciente", rules.enabled ? "Permitidas" : "Desativadas"],
          ["Prazo para trocar ou cancelar", rules.notice_hours + " h antes da consulta"],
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

  if (!editing)
    return (
      <section className="co-config">
        <header>
          <h1>Disponibilidade</h1>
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
        </header>
        {notice}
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
      notice_hours: Number(values.get("notice")),
      enabled: values.has("enable"),
      blocks,
    };
  }
  return (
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
          help: "Esta duração define os horários oferecidos aos pacientes. Use entre 10 e 240 minutos.",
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
          title: "O paciente pode reservar pelo app?",
          help: "Quando as reservas estão ativas, pacientes com acesso ao Cori podem escolher horários livres e remarcar pelo app.",
          body: (
            <div className="co-options">
              <label>
                Permitir reservas de horários disponíveis
                <input type="checkbox" name="enable" defaultChecked={saved.enabled} />
              </label>
            </div>
          ),
        },
        {
          title: "Até quando é possível cancelar ou trocar?",
          help: "Escolha com quantas horas de antecedência o paciente pode fazer alterações pelo app. Depois do prazo, ele precisará falar com você.",
          body: (
            <label>
              Antecedência mínima em horas
              <input
                type="number"
                inputMode="numeric"
                name="notice"
                required
                min={0}
                max={720}
                defaultValue={saved.notice_hours}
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
      onSubmit={(e) => {
        e.preventDefault();
        const rules = schedule(new FormData(e.currentTarget));
        void run(async () => {
          const result = await officeApi(token).updateHours(rules);
          setSaved(result);
          edit(false);
        });
      }}
    />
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
      <header>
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

const money = (cents: number) => brl.format(cents / 100);
export function Finance() {
  const token = useToken();
  const exporting = useRef<AbortController | null>(null);
  useEffect(() => () => exporting.current?.abort(), [token]);
  const { data, error, retry } = useResource(
    useCallback(async () => {
      const api = officeApi(token);
      const [items, rules] = await Promise.all([api.finance(), api.availability()]);
      return { items, tz: rules.timezone };
    }, [token]),
    true,
    "finance",
  );
  const [selected, select] = useState<Payment | null>(null);
  const [search, setSearch] = useState("");
  const [filter, changeFilter] = useState("all");
  const [month, setMonth] = useState("");
  const { busy, run, notice, reset } = useSubmit();
  const visible =
    data?.items.filter(
      (entry) =>
        entry.patient_name
          .toLocaleLowerCase("pt-BR")
          .includes(search.trim().toLocaleLowerCase("pt-BR")) &&
        (!month || localTime(entry.scheduled_start_at, data.tz).startsWith(month)) &&
        (filter === "all" || (filter === "paid") === entry.paid),
    ) ?? [];
  const totals = paymentTotals(visible);
  return (
    <section>
      <header>
        <div>
          <div className="co-info-line">
            <h1>Financeiro</h1>
            <Info label="Financeiro">
              Cada consulta começa em R$ 0,00. A tarifa do consultório não é lançada
              automaticamente. Os totais acompanham os filtros. Em aberto inclui consultas futuras e
              exclui cancelamentos.
            </Info>
          </div>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            if (
              !window.confirm(
                "Exportar todas as consultas, incluindo nomes e valores, sem aplicar os filtros? Guarde o arquivo em local seguro.",
              )
            )
              return;
            void run(async () => {
              const controller = new AbortController();
              exporting.current = controller;
              const file = await officeApi(token).csv(controller.signal);
              if (controller.signal.aborted || token !== authStore.getState().tokens?.accessToken) {
                throw new Error("Exportação interrompida.");
              }
              exporting.current = null;
              const link = document.createElement("a");
              link.href = URL.createObjectURL(file);
              link.download = "cori-financeiro.csv";
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            }, "Relatório gerado.");
          }}
        >
          <Icon name="download-outline" />
          Exportar CSV completo
        </button>
      </header>
      {error && <Failure message={error} again={retry} />}
      {!selected && notice}
      {data && (
        <div className="co-sheet">
          <div className="co-actions">
            <input
              type="search"
              aria-label="Nome do paciente"
              placeholder="Buscar nome"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <input
              type="month"
              aria-label="Mês"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
            <select
              aria-label="Situação"
              value={filter}
              onChange={(e) => changeFilter(e.target.value)}
            >
              <option value="all">Todas as consultas</option>
              <option value="paid">Pagas</option>
              <option value="pending">Sem pagamento</option>
            </select>
          </div>
          <div className="co-row">
            <strong>Recebido · {money(totals.received)}</strong>
            <span>Em aberto · {money(totals.outstanding)}</span>
          </div>

          {!visible.length && <p className="co-empty">Nenhuma consulta encontrada.</p>}
          {visible.map((entry) => (
            <div className="co-row" key={entry.session_id}>
              <div>
                <strong>{entry.patient_name}</strong>
                <p>
                  {new Date(entry.scheduled_start_at).toLocaleString("pt-BR", {
                    timeZone: data.tz,
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                  {entry.status === "canceled" ? " · Cancelada" : ""}
                </p>
              </div>
              <span>
                {money(entry.amount_cents)} · {entry.paid ? "Pago" : "Sem pagamento"}
              </span>
              <button
                onClick={() => {
                  select(entry);
                  reset();
                }}
                aria-label={"Editar pagamento de " + entry.patient_name}
              >
                <Icon name="pencil-outline" />
                Editar
              </button>
            </div>
          ))}
        </div>
      )}
      {selected && data && (
        <StepForm
          busy={busy}
          notice={notice}
          onClose={() => {
            select(null);
            reset();
          }}
          submitLabel="Salvar pagamento"
          steps={[
            {
              title: "Qual é o valor da consulta?",
              help: "Use o valor combinado com o paciente. Preencha zero se não houver cobrança.",
              body: (
                <div className="co-input-stack">
                  <strong>{selected.patient_name}</strong>
                  <p>{when(localTime(selected.scheduled_start_at, data.tz))}</p>
                  <label>
                    Valor em reais
                    <input
                      name="amount"
                      inputMode="decimal"
                      required
                      maxLength={10}
                      defaultValue={(selected.amount_cents / 100).toFixed(2).replace(".", ",")}
                    />
                  </label>
                </div>
              ),
              validate: (form) => {
                const amount = String(new FormData(form).get("amount")).trim().replace(",", ".");
                if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) > 1000000)
                  return "Informe um valor entre R$ 0,00 e R$ 1.000.000,00, com até duas casas decimais.";
              },
            },
            {
              title: "O pagamento já foi recebido?",
              help: "Marque apenas se o pagamento estiver confirmado. Este registro não realiza cobranças nem envia recibos.",
              body: (
                <div className="co-options">
                  <label>
                    Pagamento recebido
                    <input type="checkbox" name="paid" defaultChecked={selected.paid} />
                  </label>
                </div>
              ),
            },
            {
              title: "Confira o lançamento",
              help: "Este valor vale apenas para a consulta selecionada.",
              body: (values: FormData) => (
                <div className="co-input-stack">
                  <Review
                    rows={[
                      ["Paciente", selected.patient_name],
                      ["Consulta", when(localTime(selected.scheduled_start_at, data.tz))],
                      ["Valor", brl.format(Number(String(values.get("amount")).replace(",", ".")))],
                      ["Situação", values.has("paid") ? "Pago" : "Sem pagamento"],
                    ]}
                  />
                  {selected.status === "canceled" && (
                    <p className="co-warning">Esta consulta foi cancelada.</p>
                  )}
                </div>
              ),
            },
          ]}
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            void run(async () => {
              await officeApi(token).payment(
                selected.session_id,
                Math.round(Number(String(fields.get("amount")).replace(",", ".")) * 100),
                fields.has("paid"),
              );
              select(null);
              retry();
            }, "Pagamento atualizado.");
          }}
        />
      )}
    </section>
  );
}
