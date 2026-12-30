import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { rememberOfficeTarget } from "../../../shared/officeTarget";
import {
  Button,
  Field,
  Flow,
  Message,
  Page,
  People,
  Section,
  Summary,
  ui,
} from "../../../shared/ui/ClassicFlow";
import { useAuthStore } from "../../auth/hooks/useAuthStore";
import {
  createPatientsApiClient,
  type PatientsApiClient,
} from "../../patients/api/patientsApiClient";
import type { PatientListItem } from "../../patients/api/types";
import {
  createNotificationsApiClient,
  type NotificationsApiClient,
  type OfficeNotice,
} from "../api/notificationsApiClient";
import type {
  NotificationCategory,
  NotificationDelivery,
  NotificationPreferences,
  UnifiedTimelineEvent,
} from "../api/types";
import { useNotificationsStore } from "../hooks/useNotificationsStore";

const notificationsApiClient = createNotificationsApiClient();
const patientsApiClient = createPatientsApiClient();
const filters: Record<NotificationCategory, string> = {
  sessions: "Consultas",
  activities: "Atividades",
  forms: "Formulários",
  documents: "Documentos",
  notifications: "Avisos",
  app_usage: "Uso do app",
};
const types: Record<OfficeNotice["entity_type"], string> = {
  activity: "Atividade",
  form: "Formulário",
  document: "Documento",
  session: "Consulta",
  intake: "Triagem",
};
const titles: Record<string, string> = {
  session_created: "Consulta marcada",
  session_confirm: "Consulta confirmada",
  session_confirmed_by_patient: "Consulta confirmada pelo paciente",
  session_reschedule: "Consulta reagendada",
  session_rescheduled_by_patient: "Reagendamento pelo paciente",
  session_canceled_by_patient: "Cancelamento pelo paciente",
  session_cancel: "Consulta cancelada",
  session_complete: "Consulta realizada",
  session_no_show: "Falta registrada",
  session_reminder: "Lembrete de consulta",
  activity_assigned: "Atividade enviada",
  activity_complete: "Atividade concluída",
  activity_open: "Atividade aberta",
  activity_start: "Atividade iniciada",
  activity_pause: "Atividade pausada",
  activity_resend: "Atividade reenviada",
  activity_cancel: "Atividade cancelada",
  activity_reopen: "Atividade reaberta",
  form_assigned: "Formulário enviado",
  form_submitted: "Nova resposta ao formulário",
  form_reviewed: "Formulário revisado",
  document_shared: "Documento compartilhado",
  intake_submitted: "Triagem para revisar",
};
const deliveryLabels = {
  queued: "Na fila",
  sent: "Enviado",
  delivered: "Entregue",
  opened: "Aberto",
  action_taken: "Ação registrada",
  failed: "Falha",
};
const shareSteps = [
  [
    "Qual é o código do documento?",
    "Use o código do material já combinado com o paciente. Esta etapa não envia um arquivo.",
  ],
  ["Qual é o título?", "Use um nome curto para identificar o material."],
  ["Confirme o compartilhamento", "O aviso será registrado para o paciente selecionado."],
];
const privacy: Record<string, string> = {
  access: "Solicitação de acesso aos dados",
  correction: "Solicitação de correção de dados",
  deletion: "Solicitação de exclusão de dados",
};
const allFilters = Object.keys(filters).filter(
  (k) => Platform.OS !== "web" || k !== "forms",
) as NotificationCategory[];
export function PsychologistTimelineScreen({
  apiClient = notificationsApiClient,
  patientsClient = patientsApiClient,
}: {
  apiClient?: NotificationsApiClient;
  patientsClient?: PatientsApiClient;
}) {
  const router = useRouter();
  const push = useRef(router.push);
  push.current = router.push;
  const token = useAuthStore((s) => s.tokens?.accessToken ?? null);
  const userId = useAuthStore((s) => s.profile?.userId ?? "");
  const latest = useNotificationsStore((s) => s.items[0]?.id);
  const [inbox, setInbox] = useState(true);
  const [notices, setNotices] = useState<OfficeNotice[]>([]);
  const [people, setPeople] = useState<PatientListItem[]>([]);
  const names = useMemo(() => new Map(people.map((item) => [item.id, item.fullName])), [people]);
  const [selected, choose] = useState("");
  const [categories, setCategories] = useState(allFilters);
  const [history, setHistory] = useState<UnifiedTimelineEvent[]>([]);
  const [deliveries, setDeliveries] = useState<NotificationDelivery[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [document, setDocument] = useState<OfficeNotice | null>(null);
  const [step, setStep] = useState(0);
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const lock = useRef(false);
  const inboxVersion = useRef(0);
  const detailVersion = useRef(0);
  const pending = useRef<string | null>(null);
  const loadHistory = useCallback(async () => {
    if (!token || !selected || inbox) return;
    const request = ++detailVersion.current;
    setLoading(true);
    setError(null);
    try {
      const [rows, tracking, prefs] = await Promise.all([
        apiClient.listUnifiedTimeline(token, selected, { categories, limit: 250 }),
        apiClient.listPatientNotifications(token, selected, 250),
        apiClient.getPatientPreferences(token, selected),
      ]);
      if (request === detailVersion.current) {
        setHistory(rows.filter((t) => Platform.OS !== "web" || t.category !== "forms"));
        setDeliveries(tracking.filter((t) => Platform.OS !== "web" || t.category !== "forms"));
        setPreferences(prefs);
      }
    } catch {
      if (request === detailVersion.current) setError("Não foi possível carregar o histórico.");
    } finally {
      if (request === detailVersion.current) setLoading(false);
    }
  }, [token, apiClient, selected, inbox, categories]);
  const loadInbox = useCallback(async () => {
    if (!token) return;
    const version = ++inboxVersion.current;
    try {
      const [list, patients] = await Promise.all([
        apiClient.listOfficeNotices?.(token) ?? [],
        patientsClient.list(token),
      ]);
      if (version !== inboxVersion.current) return;
      setPeople(patients);
      setNotices(list.filter((n) => Platform.OS !== "web" || n.entity_type !== "form"));
      const hint = pending.current;
      if (hint && !step) {
        pending.current = null;
        setInbox(true);
        setDocument(null);
        const target = list.find(
          (item) => item.id === hint && (Platform.OS !== "web" || item.entity_type !== "form"),
        );
        if (target) {
          if (target.entity_type === "document") setDocument(target);
          else {
            const path = rememberOfficeTarget(userId, target.entity_type, target.entity_id);
            if (path) push.current(path);
          }
        }
      }
    } catch {
      if (version === inboxVersion.current) setError("Não foi possível carregar os avisos.");
    }
  }, [apiClient, patientsClient, token, userId, step]);
  useEffect(() => {
    const receive = () => {
      try {
        const hint = window.sessionStorage.getItem("cori.pending");
        if (hint) {
          window.sessionStorage.removeItem("cori.pending");
          pending.current = hint;
        }
      } catch {
        /* Storage can be unavailable in private browsing. */
      }
      void loadInbox();
    };
    if (typeof window === "undefined") {
      void loadInbox();
      return;
    }
    receive();
    window.addEventListener("cori:pending", receive);
    return () => window.removeEventListener("cori:pending", receive);
  }, [loadInbox, latest]);
  useEffect(() => {
    void loadHistory();
  }, [loadHistory, latest]);
  const open = (item: OfficeNotice) => {
    if (item.entity_type === "document") {
      setDocument(item);
      return;
    }
    const path = rememberOfficeTarget(userId, item.entity_type, item.entity_id);
    if (path) push.current(path);
    else setError("Este item não está disponível.");
  };
  const clear = () => {
    setError(null);
    setInfo(null);
  };
  const changePatient = (id: string) => {
    if (id === selected) return;
    ++detailVersion.current;
    setHistory([]);
    setDeliveries([]);
    setPreferences(null);
    clear();
    choose(id);
  };
  const leave = () => {
    setStep(0);
    setTitle("");
    setCode("");
    clear();
  };
  const advance = async () => {
    if (!token || !selected || lock.current) return;
    clear();
    if (step === 1 && !/^[a-zA-Z0-9_-]{2,120}$/.test(code.trim())) {
      setError("Use de 2 a 120 letras, números, traços ou sublinhados.");
      return;
    }
    if (step === 2 && title.trim().length < 2) {
      setError("Use ao menos 2 caracteres no título.");
      return;
    }
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await apiClient.shareDocument(token, selected, code.trim(), { documentTitle: title.trim() });
      leave();
      setInfo("Compartilhamento registrado.");
      await loadHistory();
    } catch {
      setError("Não foi possível compartilhar o documento.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const toggle = (item: NotificationCategory) => {
    if (categories.length === 1 && categories.includes(item)) {
      setError("Mantenha ao menos um filtro.");
      return;
    }
    setCategories(
      categories.includes(item)
        ? categories.filter((value) => value !== item)
        : [...categories, item],
    );
  };
  if (step)
    return (
      <Page step={step}>
        <Flow
          id="timeline"
          step={step}
          total={3}
          title={shareSteps[step - 1][0]}
          help={shareSteps[step - 1][1]}
          error={error}
          busy={busy}
          dirty={!!code || !!title}
          close={leave}
          back={
            step > 1
              ? () => {
                  clear();
                  setStep(step - 1);
                }
              : undefined
          }
          next={() => void advance()}
          nextID={step === 3 ? "timeline-share-document" : undefined}
          nextLabel={step === 3 ? "Compartilhar documento" : undefined}
        >
          {step === 1 ? (
            <Field
              label="Código do documento"
              testID="timeline-document-id"
              value={code}
              maxLength={120}
              autoCapitalize="none"
              onChangeText={setCode}
            />
          ) : null}
          {step === 2 ? (
            <Field
              label="Título"
              testID="timeline-document-title"
              value={title}
              maxLength={200}
              onChangeText={setTitle}
            />
          ) : null}
          {step === 3 ? (
            <>
              <Summary label="Paciente" value={names.get(selected)} />
              <Summary label="Documento" value={title.trim()} />
              <Summary label="Código" value={code.trim()} />
            </>
          ) : null}
        </Flow>
      </Page>
    );
  if (document)
    return (
      <Page step="document">
        <View style={ui.card}>
          <Section
            title="Documento compartilhado"
            help="Este registro confirma o compartilhamento. O arquivo não fica anexado ao aviso."
          />
          <Summary label="Paciente" value={names.get(document.patient_id ?? "")} />
          <Summary label="Código" value={document.entity_id} />
          <Summary label="Data" value={new Date(document.created_at).toLocaleString("pt-BR")} />
          <Button
            label="Voltar aos avisos"
            onPress={() => {
              setDocument(null);
              setInbox(true);
            }}
          />
        </View>
      </Page>
    );
  return (
    <Page step={inbox ? "inbox" : "history"}>
      <View style={ui.row}>
        <Button
          label="Avisos"
          selected={inbox}
          onPress={() => {
            clear();
            setInbox(true);
            void loadInbox();
          }}
        />
        <Button
          label="Por paciente"
          testID="timeline-history"
          selected={!inbox}
          onPress={() => {
            clear();
            setInbox(false);
          }}
        />
      </View>
      <Message info={info} error={error} />
      {inbox ? (
        <View style={ui.card}>
          <Section
            title="Avisos recentes"
            help="Toque em um aviso para abrir o item. Em Por paciente, você também pode consultar o histórico e compartilhar documentos."
          />
          <Button
            label="Atualizar avisos"
            onPress={() => {
              clear();
              void loadInbox();
            }}
          />
          {!notices.length ? <Text style={ui.meta}>Nenhum aviso disponível.</Text> : null}
          {notices.map((item, i) => (
            <View key={item.id} style={ui.line}>
              <Text style={ui.meta}>{new Date(item.created_at).toLocaleString("pt-BR")}</Text>
              <Button
                label={[
                  titles[item.event_type] ?? types[item.entity_type],
                  names.get(item.patient_id ?? ""),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                testID={"office-notice-" + i}
                onPress={() => open(item)}
              />
            </View>
          ))}
        </View>
      ) : (
        <>
          <View style={ui.card}>
            <Section
              title="Escolha o paciente"
              help="O histórico e as entregas são mostrados para uma pessoa por vez."
            />
            <People
              patients={people}
              prefix="timeline-patient"
              selected={selected}
              choose={changePatient}
            />
          </View>
          {selected ? (
            <>
              <View style={ui.card}>
                <Section title="Histórico" help="Selecione as categorias que deseja consultar." />
                <View style={ui.row}>
                  {allFilters.map((category) => (
                    <Button
                      key={category}
                      label={filters[category]}
                      selected={categories.includes(category)}
                      onPress={() => toggle(category)}
                      testID={"timeline-filter-" + category}
                    />
                  ))}
                </View>
                <Button
                  label={loading ? "Carregando…" : "Atualizar histórico"}
                  disabled={loading}
                  testID="timeline-load"
                  onPress={() => void loadHistory()}
                />
                <Button
                  label="Compartilhar documento"
                  testID="timeline-new"
                  primary
                  onPress={() => {
                    clear();
                    setStep(1);
                  }}
                />
                {history.length === 0 ? (
                  <Text style={ui.meta}>Sem registros para os filtros atuais.</Text>
                ) : (
                  history.map((event) => {
                    const item = notices.find(
                      (notice) => notice.id === event.notificationDeliveryId,
                    );
                    return (
                      <View key={event.id} style={ui.line}>
                        <Text style={ui.heading}>
                          {event.eventType === "privacy_requested"
                            ? (privacy[String(event.payload.kind)] ?? "Solicitação de privacidade")
                            : (event.naturalTitle ??
                              event.naturalEventLabel ??
                              titles[event.eventType] ??
                              filters[event.category])}
                        </Text>
                        <Text style={ui.meta}>
                          {new Date(event.createdAt).toLocaleString("pt-BR")}
                          {event.actorLabel ? " · " + event.actorLabel : ""}
                        </Text>
                        {item ? <Button label="Abrir item" onPress={() => open(item)} /> : null}
                      </View>
                    );
                  })
                )}
              </View>
              <View style={ui.card}>
                <Section
                  title="Entregas"
                  help="O estado indica se o aviso foi entregue ou aberto pelo paciente."
                />
                {preferences ? (
                  <Text style={ui.meta}>
                    Limite de {preferences.maxNotificationsPerHour} avisos por hora ·{" "}
                    {preferences.source === "explicit"
                      ? "Preferência individual"
                      : "Padrão do consultório"}
                  </Text>
                ) : null}
                {!deliveries.length ? (
                  <Text style={ui.meta}>Nenhuma entrega registrada.</Text>
                ) : (
                  deliveries.map((delivery) => {
                    const match = notices.find((item) => item.id === delivery.id);
                    return (
                      <View key={delivery.id} style={ui.line}>
                        <Text style={ui.heading}>{delivery.naturalTitle ?? delivery.title}</Text>
                        <Text style={ui.meta}>
                          {deliveryLabels[delivery.status]} ·{" "}
                          {new Date(delivery.createdAt).toLocaleString("pt-BR")}
                        </Text>
                        {match ? <Button label="Abrir item" onPress={() => open(match)} /> : null}
                      </View>
                    );
                  })
                )}
              </View>
            </>
          ) : null}
        </>
      )}
    </Page>
  );
}
