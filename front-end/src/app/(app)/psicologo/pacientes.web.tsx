import { useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { PsychologistPatientsScreen } from "../../../features/patients/screens/PsychologistPatientsScreen";
import { createPatientsApiClient } from "../../../features/patients/api/patientsApiClient";
import type {
  PatientContactChannel,
  PatientUpdatePayload,
} from "../../../features/patients/api/types";
import {
  Icon,
  Failure,
  Go,
  useResource,
  useToken,
  useSubmit,
} from "../../../features/office/ui.web";

import { Review, StepForm } from "../../../features/office/Flow.web";
import "../../../features/office/officeFields.css";

const api = createPatientsApiClient();
const channels = { email: "E-mail", phone: "Telefone", whatsapp: "WhatsApp" };
function Contact({ id, close, done }: { id: string; close: () => void; done: () => void }) {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => (id === "new" ? Promise.resolve(null) : api.get(token, id)), [id, token]),
    false,
  );
  const { busy, run, notice } = useSubmit();
  if (data === undefined)
    return (
      <section>
        {error ? <Failure message={error} again={retry} /> : <p role="status">Buscando contato…</p>}
        <button onClick={close}>Voltar</button>
      </section>
    );
  return (
    <StepForm
      onClose={close}
      busy={busy}
      notice={notice}
      submitLabel="Salvar contato"
      steps={[
        {
          title: "Qual é o nome completo?",
          help: "Use o nome que identifica a pessoa na agenda e no financeiro. O nome de preferência vem a seguir.",
          body: (
            <div className="co-input-stack">
              <input
                aria-label="Nome completo"
                autoComplete="off"
                name="name"
                required
                minLength={3}
                maxLength={180}
                defaultValue={data?.fullName}
              />
              {data && (
                <button
                  className="co-quiet danger"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Arquivar o contato de " +
                          data.fullName +
                          "? O histórico será preservado e o acesso ao portal será interrompido.",
                      )
                    )
                      void run(async () => {
                        await api.archive(token, id);
                        done();
                      });
                  }}
                >
                  <Icon name="archive-outline" /> Arquivar
                </button>
              )}
            </div>
          ),
          validate: (form) =>
            String(new FormData(form).get("name")).trim().length < 3
              ? "O nome precisa ter pelo menos três caracteres."
              : undefined,
        },
        {
          title: "Como prefere ser chamado?",
          help: "O nome de preferência é opcional. Se ficar em branco, o portal usa o nome completo.",
          body: (
            <input
              aria-label="Nome de preferência"
              name="preferred"
              placeholder="Opcional"
              autoComplete="off"
              maxLength={120}
              defaultValue={data?.preferredName ?? ""}
            />
          ),
        },
        {
          title: "Qual é o e-mail do paciente?",
          help: "Só informe o e-mail se a pessoa tiver concordado em compartilhá-lo. É possível cadastrar sem e-mail.",
          body: (
            <input
              aria-label="E-mail"
              name="email"
              type="email"
              placeholder="Opcional"
              autoComplete="off"
              autoCapitalize="none"
              maxLength={255}
              defaultValue={data?.email ?? ""}
            />
          ),
        },
        {
          title: "Qual é o telefone?",
          help: "Inclua o DDD. Aceito entre 8 e 15 dígitos, com ou sem o código do país.",
          body: (
            <input
              aria-label="Telefone"
              name="phone"
              type="tel"
              placeholder="Opcional"
              autoComplete="off"
              maxLength={40}
              defaultValue={data?.phone ?? ""}
            />
          ),
          validate: (form) => {
            const number = String(new FormData(form).get("phone")).trim();
            return number &&
              (!/^[+() .0-9-]+$/.test(number) || !/^\d{8,15}$/.test(number.replace(/\D/g, "")))
              ? "Confira o telefone e use entre 8 e 15 dígitos."
              : undefined;
          },
        },
        {
          title: "Qual é o canal preferido?",
          help: "Este registro serve para consultar a preferência de contato. Salvar não envia mensagens.",
          body: (
            <div className="co-options" role="radiogroup" aria-label="Canal preferido">
              {Object.entries(channels).map(([value, label]) => (
                <label key={value}>
                  <Icon
                    name={
                      value === "phone"
                        ? "call-outline"
                        : value === "email"
                          ? "mail-outline"
                          : "logo-whatsapp"
                    }
                  />
                  {label}
                  <input
                    required
                    type="radio"
                    name="channel"
                    value={value}
                    defaultChecked={(data?.preferredContactChannel ?? "phone") === value}
                  />
                </label>
              ))}
            </div>
          ),
        },
        {
          title: "Confira o contato",
          help: "O cadastro organiza os dados de contato. A ativação do acesso é feita separadamente.",
          body: (values: FormData) => {
            const email = String(values.get("email")).trim().toLowerCase();
            const phone = String(values.get("phone")).trim();
            const channel = values.get("channel") as PatientContactChannel;
            return (
              <div className="co-input-stack">
                <Review
                  rows={[
                    ["Nome", String(values.get("name")).trim()],
                    ["Preferência", String(values.get("preferred")).trim() || "Nome completo"],
                    ["E-mail", email || "Sem e-mail"],
                    ["Telefone", phone || "Sem telefone"],
                    ["Canal", channels[channel]],
                  ]}
                />
                {data && email !== (data.email ?? "").toLowerCase() && (
                  <p className="co-warning">
                    Mudar o e-mail invalida os códigos de ativação pendentes.
                  </p>
                )}
                <p>Salvar o contato não envia convites.</p>
              </div>
            );
          },
        },
      ]}
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const text = (name: string) => values.get(name)?.toString().trim() || undefined;
        const payload: PatientUpdatePayload = {
          fullName: text("name") ?? "",
          preferredName: text("preferred"),
          phone: text("phone"),
          email: text("email"),
          preferredContactChannel: text("channel") as PatientContactChannel,
          birthDate: data?.birthDate ?? undefined,
          pronouns: data?.pronouns ?? undefined,
          emergencyContactName: data?.emergencyContactName ?? undefined,
          emergencyContactPhone: data?.emergencyContactPhone ?? undefined,
          communicationNotes: data?.communicationNotes ?? undefined,
        };
        void run(async () => {
          if (data) await api.update(token, id, payload);
          else await api.create(token, payload);
          done();
        });
      }}
    />
  );
}

export default function Patients() {
  const { modo } = useLocalSearchParams();
  return modo === "original" ? <PsychologistPatientsScreen /> : <Directory />;
}
function Directory() {
  const token = useToken();
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<PatientContactChannel | undefined>();
  const [id, edit] = useState("");
  const [saved, setSaved] = useState(false);
  const { data, error, retry } = useResource(
    useCallback(
      () => api.list(token, { search, preferredContactChannel: channel }),
      [token, search, channel],
    ),
  );
  return (
    <section>
      <header>
        <div>
          <h1>Pacientes</h1>
        </div>
        <button
          className="co-primary"
          onClick={() => {
            edit("new");
            setSaved(false);
          }}
        >
          <Icon name="person-add-outline" />
          Novo paciente
        </button>
      </header>
      {error && <Failure message={error} again={retry} />}
      {saved && (
        <p className="co-success" role="status">
          Contatos atualizados.
        </p>
      )}
      <div className="co-sheet">
        <div className="co-actions">
          <input
            type="search"
            aria-label="Buscar contatos"
            placeholder="Buscar contatos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="Filtrar canal"
            value={channel ?? ""}
            onChange={(e) =>
              setChannel((e.target.value || undefined) as PatientContactChannel | undefined)
            }
          >
            <option value="">Todos os canais</option>
            {Object.entries(channels).map(([v, k]) => (
              <option value={v} key={v}>
                {k}
              </option>
            ))}
          </select>
        </div>
        {data?.length === 0 && <p className="co-empty">Nenhum contato encontrado.</p>}
        {data?.map((person) => (
          <div className="co-row" key={person.id}>
            <div>
              <strong>{person.fullName}</strong>
              {person.preferredName && person.preferredName !== person.fullName && (
                <p>{person.preferredName}</p>
              )}
            </div>
            <p>
              {channels[person.preferredContactChannel]} ·{" "}
              {person.preferredContactChannel === "email"
                ? (person.email ?? "Sem e-mail")
                : (person.phone ?? "Sem telefone")}
            </p>
            <button
              onClick={() => {
                edit(person.id);
                setSaved(false);
              }}
              aria-label={"Editar contato de " + person.fullName}
            >
              <Icon name="pencil-outline" />
              Editar
            </button>
          </div>
        ))}
        <footer>
          <Go path="/psicologo/pacientes?modo=original">
            Histórico e detalhes dos pacientes
            <Icon name="arrow-forward" />
          </Go>
        </footer>
      </div>
      {id && (
        <Contact
          id={id}
          close={() => edit("")}
          done={() => {
            setSaved(true);
            edit("");
            retry();
          }}
        />
      )}
    </section>
  );
}
