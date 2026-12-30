import { sessionDrafts } from "../../auth/storage/authSessionStorage";
import { Ionicons } from "@expo/vector-icons";
import {
  startTransition,
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Text, View } from "react-native";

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
import { DateField } from "../../../shared/ui/ClassicDate";
import { takeOfficeTarget } from "../../../shared/officeTarget";
import { useNotificationsStore } from "../../notifications/hooks/useNotificationsStore";
import { useAuthStore } from "../../auth/hooks/useAuthStore";
import { authStore } from "../../auth/store/authStore";
import {
  createPatientsApiClient,
  type PatientsApiClient,
} from "../../patients/api/patientsApiClient";
import type { PatientListItem } from "../../patients/api/types";
import {
  ActivityTemplatesApiError,
  createActivityTemplatesApiClient,
  type ActivityTemplatesApiClient,
} from "../api/activityTemplatesApiClient";
import type {
  ActivityDetail,
  ActivityStatus,
  ActivityRecurrenceRule,
  ActivityTemplateAssignPayload,
  ActivityTemplateCreatePayload,
  ActivityTemplateListItem,
  ActivityType,
  TemplateSendMode,
} from "../api/types";
import { createActivitiesApiClient, type ActivitiesApiClient } from "../api/activitiesApiClient";

type WorkspaceIntent = "activity" | "document";
type ComposerStep =
  | "intent"
  | "title"
  | "description"
  | "instructions"
  | "resource"
  | "patient"
  | "due"
  | "recurrence"
  | "send"
  | "confirm"
  | "result";

type SubmitState = "idle" | "loading" | "success" | "queued" | "error";

type QueueOperationKind = "create_and_assign" | "update_and_assign";
type IconName = ComponentProps<typeof Ionicons>["name"];

interface ActivitiesComposerDraft {
  intent: WorkspaceIntent;
  activityType: ActivityType;
  title: string;
  description: string;
  instructions: string;
  resourceUrl: string;
  patientId: string;
  dueEnabled: boolean;
  dueDateKey: string;
  dueTime: string;
  recurrenceRule: ActivityRecurrenceRule;
  recurrenceInterval: string;
  recurrenceEndDateKey: string;
  recurrenceWeekdays: number[];
  sendMode: TemplateSendMode;
  scheduledDateKey: string;
  scheduledTime: string;
  additionalNote: string;
}

interface ComposerPersistencePayload {
  isComposerVisible: boolean;
  currentStep: ComposerStep;
  editingTemplateId: string | null;
  draft: ActivitiesComposerDraft;
}

interface PendingQueueItem {
  id: string;
  createdAt: string;
  kind: QueueOperationKind;
  templateId: string | null;
  templatePayload: ActivityTemplateCreatePayload;
  assignPayload: ActivityTemplateAssignPayload;
  idempotencyKey: string;
}

interface ComposerErrors {
  intent?: string;
  title?: string;
  resourceUrl?: string;
  patientId?: string;
  dueDateKey?: string;
  dueTime?: string;
  recurrenceInterval?: string;
  scheduledDateKey?: string;
  scheduledTime?: string;
}

interface PsychologistActivitiesScreenProps {
  templatesClient?: ActivityTemplatesApiClient;
  patientsClient?: PatientsApiClient;
  apiClient?: ActivitiesApiClient;
}

interface SubmitFeedback {
  status: SubmitState;
  title: string;
  message: string;
}

const activitiesApiClient = createActivitiesApiClient();
const templatesApiClient = createActivityTemplatesApiClient();
const patientsApiClient = createPatientsApiClient();

const COMPOSER_STORAGE_KEY = "cori:activities:composer:v1";
const QUEUE_STORAGE_KEY = "cori:activities:queue:v1";

const REALTIME_WORKSPACE_EVENTS = new Set<string>([
  "activity_assigned",
  "activity_resend",
  "activity_cancel",
  "activity_reopen",
  "activity_complete",
  "activity_start",
]);

const COMPOSER_STEPS: ComposerStep[] = [
  "intent",
  "title",
  "description",
  "instructions",
  "resource",
  "patient",
  "due",
  "recurrence",
  "send",
  "confirm",
];

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
  { value: 0, label: "Dom" },
];

const ACTIVITY_TYPE_OPTIONS: Array<{
  value: ActivityType;
  label: string;
  iconName: IconName;
  description: string;
}> = [
  {
    value: "simple_task",
    label: "Tarefa simples",
    iconName: "checkmark-done-outline",
    description: "Atividade pontual com objetivo claro.",
  },
  {
    value: "guided_meditation",
    label: "Meditação guiada",
    iconName: "leaf-outline",
    description: "Prática de respiração e foco.",
  },
  {
    value: "habit",
    label: "Hábito",
    iconName: "repeat-outline",
    description: "Rotina com repetição.",
  },
  {
    value: "document_reading",
    label: "Leitura ou documento",
    iconName: "document-text-outline",
    description: "Leitura, material externo ou link de apoio.",
  },
];

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTimeKey(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function addDays(date: Date, amount: number): Date {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + amount);
  return nextDate;
}

function defaultDueDate(): Date {
  const next = addDays(new Date(), 1);
  next.setHours(18, 0, 0, 0);
  return next;
}

function defaultScheduledDate(): Date {
  const next = addDays(new Date(), 0);
  next.setMinutes(next.getMinutes() + 20);
  next.setSeconds(0, 0);
  return next;
}

function createDefaultDraft(patientId: string): ActivitiesComposerDraft {
  const due = defaultDueDate();
  const scheduled = defaultScheduledDate();

  return {
    intent: "activity",
    activityType: "simple_task",
    title: "",
    description: "",
    instructions: "",
    resourceUrl: "",
    patientId,
    dueEnabled: true,
    dueDateKey: toDateKey(due),
    dueTime: toTimeKey(due),
    recurrenceRule: "none",
    recurrenceInterval: "1",
    recurrenceEndDateKey: "",
    recurrenceWeekdays: [1, 2, 3, 4, 5],
    sendMode: "immediate",
    scheduledDateKey: toDateKey(scheduled),
    scheduledTime: toTimeKey(scheduled),
    additionalNote: "",
  };
}

function isDateKeyValid(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTimeValid(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) {
    return false;
  }

  const [hourRaw, minuteRaw] = value.split(":");
  const hour = Number.parseInt(hourRaw, 10);
  const minute = Number.parseInt(minuteRaw, 10);

  return (
    Number.isFinite(hour) &&
    Number.isFinite(minute) &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59
  );
}

function toLocalDate(dateKey: string, timeKey: string): Date | null {
  if (!isDateKeyValid(dateKey) || !isTimeValid(timeKey)) {
    return null;
  }

  const [yearRaw, monthRaw, dayRaw] = dateKey.split("-");
  const [hourRaw, minuteRaw] = timeKey.split(":");

  const parsed = new Date(
    Number.parseInt(yearRaw, 10),
    Number.parseInt(monthRaw, 10) - 1,
    Number.parseInt(dayRaw, 10),
    Number.parseInt(hourRaw, 10),
    Number.parseInt(minuteRaw, 10),
    0,
    0,
  );

  if (
    Number.isNaN(parsed.getTime()) ||
    toDateKey(parsed) !== dateKey ||
    toTimeKey(parsed) !== timeKey
  ) {
    return null;
  }
  return parsed;
}

function toIsoFromDateAndTime(dateKey: string, timeKey: string): string | null {
  const parsed = toLocalDate(dateKey, timeKey);
  if (parsed === null) {
    return null;
  }
  return parsed.toISOString();
}

function toFriendlyDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return "Data inválida";
  }
  return parsed.toLocaleString("pt-BR");
}

function buildIdempotencyKey(): string {
  return `activity-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isTokenInvalidMessage(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const normalized = error.message.toLowerCase();
  return (
    normalized.includes("token invalido") ||
    normalized.includes("token inv\u00e1lido") ||
    normalized.includes("unauthorized")
  );
}

function isRetryableQueueError(error: unknown): boolean {
  if (error instanceof ActivityTemplatesApiError) {
    return error.statusCode >= 500;
  }
  if (error instanceof TypeError) {
    return true;
  }

  if (error instanceof Error) {
    const normalized = error.message.toLowerCase();
    return normalized.includes("network") || normalized.includes("failed to fetch");
  }

  return false;
}

function iconForTemplateType(type: ActivityType): IconName {
  const found = ACTIVITY_TYPE_OPTIONS.find((option) => option.value === type);
  return found?.iconName ?? "book-outline";
}

function labelForTemplateType(type: ActivityType): string {
  const found = ACTIVITY_TYPE_OPTIONS.find((option) => option.value === type);
  return found?.label ?? "Atividade";
}

function normalizeWeekdays(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const parsed = value
    .map((item) => (typeof item === "number" ? item : Number.parseInt(String(item), 10)))
    .filter((item) => Number.isFinite(item) && item >= 0 && item <= 6);
  return [...new Set(parsed)];
}

function normalizeQueuePayload(value: unknown): PendingQueueItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const queue: PendingQueueItem[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      continue;
    }

    const raw = item as Partial<PendingQueueItem>;
    if (
      typeof raw.id !== "string" ||
      typeof raw.createdAt !== "string" ||
      (raw.kind !== "create_and_assign" && raw.kind !== "update_and_assign") ||
      typeof raw.idempotencyKey !== "string" ||
      typeof raw.templatePayload !== "object" ||
      raw.templatePayload === null ||
      typeof raw.assignPayload !== "object" ||
      raw.assignPayload === null
    ) {
      continue;
    }

    queue.push({
      id: raw.id,
      createdAt: raw.createdAt,
      kind: raw.kind,
      templateId: typeof raw.templateId === "string" ? raw.templateId : null,
      templatePayload: raw.templatePayload,
      assignPayload: raw.assignPayload,
      idempotencyKey: raw.idempotencyKey,
    });
  }

  return queue;
}

const activityStatus: Record<ActivityStatus, string> = {
  scheduled: "Agendada",
  assigned: "Enviada",
  opened: "Aberta",
  in_progress: "Em andamento",
  paused: "Pausada",
  completed: "Concluída",
  canceled: "Cancelada",
  overdue: "Em atraso",
};
const questions: Record<ComposerStep, [string, string]> = {
  intent: ["Que tipo de atividade?", "Escolha uma tarefa, meditação, hábito ou leitura."],
  title: ["Como se chama a atividade?", "O título aparece para o paciente e na lista de modelos."],
  description: ["Qual é o objetivo?", "O paciente verá esta descrição."],
  instructions: ["Como realizar a atividade?", "Prefira passos simples e breves."],
  resource: [
    "Quer incluir um material?",
    "Cole o endereço de um material que o paciente possa acessar.",
  ],
  patient: ["Quem vai receber?", "Escolha uma pessoa e confira o nome antes de enviar."],
  due: ["Qual é o prazo?", "A data usa o horário deste aparelho."],
  recurrence: [
    "Quando a atividade se repete?",
    "O intervalo define a próxima data após a conclusão. Os dias preferidos ficam registrados no modelo.",
  ],
  send: ["Quando enviar?", "O envio deve acontecer antes do prazo de conclusão."],
  confirm: [
    "Confira a atividade",
    "A confirmação salva o modelo e atribui a atividade à pessoa escolhida.",
  ],
  result: ["Resultado", "Você pode acompanhar a atividade pelos avisos."],
};
const recurrenceLabels: Record<ActivityRecurrenceRule, string> = {
  none: "Não repetir",
  daily: "Diariamente",
  weekly: "Semanalmente",
};

function parseTemplateToDraft(
  template: ActivityTemplateListItem,
  patientId: string,
): ActivitiesComposerDraft {
  const due = defaultDueDate();
  const scheduled = defaultScheduledDate();
  const config = template.configuration as Record<string, unknown>;

  const savedWeekdays = normalizeWeekdays(config.recurrence_weekdays);
  const savedRecurrenceRule =
    config.recurrence_rule === "daily" || config.recurrence_rule === "weekly"
      ? (config.recurrence_rule as ActivityRecurrenceRule)
      : "none";
  const savedRecurrenceInterval =
    typeof config.recurrence_interval === "number" && config.recurrence_interval > 0
      ? String(Math.floor(config.recurrence_interval))
      : "1";

  return {
    intent: template.activityType === "document_reading" ? "document" : "activity",
    activityType: template.activityType,
    title: template.title,
    description: template.description ?? "",
    instructions: template.instructions ?? "",
    resourceUrl: template.documentUrl ?? "",
    patientId,
    dueEnabled: true,
    dueDateKey: toDateKey(due),
    dueTime: toTimeKey(due),
    recurrenceRule: savedRecurrenceRule,
    recurrenceInterval: savedRecurrenceInterval,
    recurrenceEndDateKey: "",
    recurrenceWeekdays: savedWeekdays.length > 0 ? savedWeekdays : [1, 2, 3, 4, 5],
    sendMode: "immediate",
    scheduledDateKey: toDateKey(scheduled),
    scheduledTime: toTimeKey(scheduled),
    additionalNote:
      typeof config.assignment_note_default === "string" ? config.assignment_note_default : "",
  };
}

export function PsychologistActivitiesScreen({
  apiClient = activitiesApiClient,
  templatesClient = templatesApiClient,
  patientsClient = patientsApiClient,
}: PsychologistActivitiesScreenProps) {
  const accessToken = useAuthStore((state) => state.tokens?.accessToken ?? null);
  const latestNotification = useNotificationsStore((state) => state.items[0] ?? null);

  const [patients, setPatients] = useState<PatientListItem[]>([]);
  const [templates, setTemplates] = useState<ActivityTemplateListItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isComposerVisible, setIsComposerVisible] = useState(false);
  const [currentStep, setCurrentStep] = useState<ComposerStep>("intent");
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [composerErrors, setComposerErrors] = useState<ComposerErrors>({});
  const [submitFeedback, setSubmitFeedback] = useState<SubmitFeedback>({
    status: "idle",
    title: "",
    message: "",
  });

  const [pendingQueue, setPendingQueue] = useState<PendingQueueItem[]>([]);
  const [queueHydrated, setQueueHydrated] = useState(false);
  const [composerHydrated, setComposerHydrated] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const userId = useAuthStore((state) => state.profile?.userId ?? "");
  const [selectedActivity, selectActivity] = useState<ActivityDetail | null>(null);
  const submitting = useRef(false);
  useEffect(() => {
    if (!userId || !accessToken) return;
    const target = takeOfficeTarget(userId, "activity");
    if (!target) return;
    void apiClient
      .getActivity(accessToken, target)
      .then((item) => {
        if (item.id === target) selectActivity(item);
      })
      .catch(() => setError("Atividade indisponível."));
  }, [userId, accessToken, apiClient]);

  const queueProcessingRef = useRef(false);
  const lastHandledRealtimeNotificationIdRef = useRef<string | null>(null);

  const [draft, setDraft] = useState<ActivitiesComposerDraft>(() => createDefaultDraft(""));

  const runWithTokenRetry = useCallback(
    async <TResult,>(operation: (token: string) => Promise<TResult>): Promise<TResult> => {
      if (accessToken === null) {
        throw new Error("Sessão expirada. Entre novamente.");
      }

      try {
        return await operation(accessToken);
      } catch (requestError) {
        if (!isTokenInvalidMessage(requestError)) {
          throw requestError;
        }

        try {
          await authStore.actions.refreshSession();
        } catch {
          await authStore.actions.logout();
          throw new Error("Sessão expirada. Entre novamente para continuar.");
        }

        const refreshedToken = authStore.getState().tokens?.accessToken ?? null;
        if (refreshedToken === null) {
          throw new Error("Sessão expirada. Entre novamente para continuar.");
        }

        return operation(refreshedToken);
      }
    },
    [accessToken],
  );

  const loadWorkspace = useCallback(async () => {
    if (accessToken === null) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const [patientsResult, templatesResult] = await Promise.all([
        runWithTokenRetry((token) => patientsClient.list(token)),
        runWithTokenRetry((token) =>
          templatesClient.listTemplates(token, {
            includeArchived: false,
            limit: 200,
            offset: 0,
          }),
        ),
      ]);

      startTransition(() => {
        setPatients(patientsResult);
        setTemplates(
          [...templatesResult].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
        );
      });
    } catch {
      setError("Não foi possível carregar as atividades.");
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, patientsClient, runWithTokenRetry, templatesClient]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      try {
        const [rawComposer, rawQueue] = await Promise.all([
          sessionDrafts.getItem(COMPOSER_STORAGE_KEY),
          sessionDrafts.getItem(QUEUE_STORAGE_KEY),
        ]);

        if (!mounted) {
          return;
        }

        if (rawComposer !== null) {
          const parsed = JSON.parse(rawComposer) as Partial<ComposerPersistencePayload>;
          if (typeof parsed === "object" && parsed !== null) {
            if (parsed.draft) {
              setDraft(parsed.draft);
            }
            if (parsed.currentStep) {
              setCurrentStep(parsed.currentStep);
            }
            if (typeof parsed.isComposerVisible === "boolean") {
              setIsComposerVisible(parsed.isComposerVisible);
            }
            if (typeof parsed.editingTemplateId === "string") {
              setEditingTemplateId(parsed.editingTemplateId);
            }
          }
        }

        if (rawQueue !== null) {
          const parsedQueue = normalizeQueuePayload(JSON.parse(rawQueue));
          setPendingQueue(parsedQueue);
        }
      } catch {
        // noop: fallback para estado inicial
      } finally {
        if (mounted) {
          setComposerHydrated(true);
          setQueueHydrated(true);
        }
      }
    };

    void hydrate();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!composerHydrated) {
      return;
    }

    const payload: ComposerPersistencePayload = {
      isComposerVisible,
      currentStep,
      editingTemplateId,
      draft,
    };

    void sessionDrafts.setItem(COMPOSER_STORAGE_KEY, JSON.stringify(payload));
  }, [composerHydrated, currentStep, draft, editingTemplateId, isComposerVisible]);

  useEffect(() => {
    if (!queueHydrated) {
      return;
    }
    void sessionDrafts.setItem(QUEUE_STORAGE_KEY, JSON.stringify(pendingQueue));
  }, [pendingQueue, queueHydrated]);

  useEffect(() => {
    if (
      latestNotification === null ||
      latestNotification.eventType === null ||
      latestNotification.eventType === undefined
    ) {
      return;
    }

    if (!REALTIME_WORKSPACE_EVENTS.has(latestNotification.eventType)) {
      return;
    }

    if (lastHandledRealtimeNotificationIdRef.current === latestNotification.id) {
      return;
    }

    lastHandledRealtimeNotificationIdRef.current = latestNotification.id;
    void loadWorkspace();
  }, [latestNotification, loadWorkspace]);

  const flushPendingQueue = useCallback(async () => {
    if (accessToken === null || pendingQueue.length === 0 || queueProcessingRef.current) {
      return;
    }

    queueProcessingRef.current = true;

    let completed = 0;
    const nextQueue: PendingQueueItem[] = [];

    for (const queued of pendingQueue) {
      const item = { ...queued };
      try {
        await runWithTokenRetry(async (token) => {
          if (item.kind === "create_and_assign") {
            const createdTemplate = await templatesClient.createTemplate(
              token,
              item.templatePayload,
            );
            item.templateId = createdTemplate.id;
            item.kind = "update_and_assign";
            await templatesClient.assignTemplate(
              token,
              createdTemplate.id,
              item.assignPayload,
              item.idempotencyKey,
            );
            return;
          }

          if (item.templateId === null) {
            throw new Error("Item da fila sem template para atualização.");
          }

          await templatesClient.updateTemplate(token, item.templateId, item.templatePayload);
          await templatesClient.assignTemplate(
            token,
            item.templateId,
            item.assignPayload,
            item.idempotencyKey,
          );
        });

        completed += 1;
      } catch (requestError) {
        if (isRetryableQueueError(requestError)) {
          nextQueue.push(item);
          continue;
        }

        setError("Um envio não foi aceito. Revise a atividade antes de repetir.");
      }
    }

    if (completed > 0) {
      setInfo(`${completed} item(ns) da fila processados com sucesso.`);
      await loadWorkspace();
    }

    setPendingQueue((current) => [
      ...nextQueue,
      ...current.filter((item) => !pendingQueue.some((old) => old.id === item.id)),
    ]);
    queueProcessingRef.current = false;
  }, [accessToken, loadWorkspace, pendingQueue, runWithTokenRetry, templatesClient]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const retry = () => void flushPendingQueue();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [flushPendingQueue]);

  const stepIndex = useMemo(() => {
    const index = COMPOSER_STEPS.indexOf(currentStep);
    if (index < 0) {
      return 1;
    }
    return index + 1;
  }, [currentStep]);

  const totalSteps = COMPOSER_STEPS.length;

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === editingTemplateId) ?? null,
    [editingTemplateId, templates],
  );

  const openNewComposer = useCallback(() => {
    const firstPatientId = "";
    setEditingTemplateId(null);
    setComposerErrors({});
    setSubmitFeedback({ status: "idle", title: "", message: "" });

    setDraft(createDefaultDraft(firstPatientId));
    setCurrentStep("intent");
    setIsComposerVisible(true);
    setInfo(null);
    setError(null);
  }, []);

  const openTemplateComposer = useCallback((template: ActivityTemplateListItem) => {
    const firstPatientId = "";
    setDraft(parseTemplateToDraft(template, firstPatientId));
    setEditingTemplateId(template.id);
    setCurrentStep("title");
    setComposerErrors({});
    setSubmitFeedback({ status: "idle", title: "", message: "" });

    setIsComposerVisible(true);
    setInfo(null);
    setError(null);
  }, []);

  const closeComposer = useCallback(() => {
    setIsComposerVisible(false);
    setEditingTemplateId(null);
    setDraft(createDefaultDraft(""));
    setCurrentStep("intent");
    setComposerErrors({});
  }, []);

  const updateDraft = useCallback(
    <TKey extends keyof ActivitiesComposerDraft>(
      key: TKey,
      value: ActivitiesComposerDraft[TKey],
    ) => {
      setDraft((current) => ({ ...current, [key]: value }));
      setComposerErrors((current) => ({ ...current, [key]: undefined }));
    },
    [],
  );

  const toggleWeekday = useCallback((dayValue: number) => {
    setDraft((current) => {
      const exists = current.recurrenceWeekdays.includes(dayValue);
      if (exists) {
        return {
          ...current,
          recurrenceWeekdays: current.recurrenceWeekdays.filter((item) => item !== dayValue),
        };
      }
      return {
        ...current,
        recurrenceWeekdays: [...current.recurrenceWeekdays, dayValue].sort((a, b) => a - b),
      };
    });
  }, []);

  const validateStep = useCallback(
    (step: ComposerStep): boolean => {
      const nextErrors: ComposerErrors = {};

      if (step === "intent") {
        if (draft.intent !== "activity" && draft.intent !== "document") {
          nextErrors.intent = "Selecione o tipo de item para continuar.";
        }
      }

      if (step === "title") {
        if (draft.title.trim().length < 3) {
          nextErrors.title = "Use ao menos 3 caracteres no título.";
        }
      }

      if (step === "resource" && draft.resourceUrl.trim().length > 0) {
        if (!/^https?:\/\//i.test(draft.resourceUrl.trim())) {
          nextErrors.resourceUrl = "Use um endereço que comece com https:// ou http://.";
        }
      }

      if (step === "patient") {
        if (!patients.some((patient) => patient.id === draft.patientId)) {
          nextErrors.patientId = "Selecione um paciente antes de continuar.";
        }
      }

      if (step === "due" && draft.dueEnabled) {
        if ((toLocalDate(draft.dueDateKey, draft.dueTime)?.getTime() ?? 0) <= Date.now()) {
          nextErrors.dueDateKey = "Escolha uma data e hora futuras.";
        }
        if (!isTimeValid(draft.dueTime)) {
          nextErrors.dueTime = "Hora inválida. Use HH:mm.";
        }
      }

      if (step === "recurrence" && draft.recurrenceRule !== "none") {
        const interval = Number(draft.recurrenceInterval);
        if (!Number.isInteger(interval) || interval <= 0 || interval > 30) {
          nextErrors.recurrenceInterval = "Escolha um intervalo inteiro de 1 a 30.";
        }
      }

      if (step === "send" && draft.sendMode === "scheduled") {
        if (!isDateKeyValid(draft.scheduledDateKey)) {
          nextErrors.scheduledDateKey = "Data inválida para envio agendado.";
        }
        if (!isTimeValid(draft.scheduledTime)) {
          nextErrors.scheduledTime = "Hora inválida para envio agendado.";
        }

        const scheduled = toLocalDate(draft.scheduledDateKey, draft.scheduledTime);
        if (scheduled === null || scheduled.getTime() <= Date.now()) {
          nextErrors.scheduledTime = "O envio agendado precisa estar no futuro.";
        }
      }

      if (step === "send" && draft.sendMode === "scheduled") {
        const due = draft.dueEnabled
          ? toLocalDate(draft.dueDateKey, draft.dueTime)
          : defaultDueDate();
        const send = toLocalDate(draft.scheduledDateKey, draft.scheduledTime);
        if (due && send && send >= due)
          nextErrors.scheduledTime = "Programe o envio antes do prazo de conclusão.";
      }
      setComposerErrors(nextErrors);
      return Object.keys(nextErrors).length === 0;
    },
    [draft, patients],
  );

  const moveStep = useCallback(
    (direction: "next" | "back") => {
      if (currentStep === "result") {
        return;
      }

      const currentIndex = COMPOSER_STEPS.indexOf(currentStep);
      if (currentIndex < 0) {
        return;
      }

      if (direction === "next") {
        if (!validateStep(currentStep)) {
          return;
        }
        const nextIndex = Math.min(COMPOSER_STEPS.length - 1, currentIndex + 1);
        setCurrentStep(COMPOSER_STEPS[nextIndex]);
        return;
      }

      const previousIndex = Math.max(0, currentIndex - 1);
      setCurrentStep(COMPOSER_STEPS[previousIndex]);
    },
    [currentStep, validateStep],
  );

  const buildTemplatePayload = useCallback((): ActivityTemplateCreatePayload => {
    const activityType: ActivityType =
      draft.intent === "document" ? "document_reading" : draft.activityType;

    const recurrenceInterval = Math.max(1, Number.parseInt(draft.recurrenceInterval, 10) || 1);

    const configuration: Record<string, unknown> = {
      composer_version: "workspace_v1",
      recurrence_rule: draft.recurrenceRule,
      recurrence_interval: recurrenceInterval,
      recurrence_weekdays: draft.recurrenceRule === "weekly" ? draft.recurrenceWeekdays : [],
      assignment_note_default: draft.additionalNote.trim(),
    };

    return {
      title: draft.title.trim(),
      description: draft.description.trim() || undefined,
      instructions: draft.instructions.trim() || undefined,
      documentUrl: draft.resourceUrl.trim() || undefined,
      configuration,
      activityType,
    };
  }, [draft]);

  const buildAssignPayload = useCallback((): ActivityTemplateAssignPayload => {
    const dueIso =
      draft.dueEnabled && isDateKeyValid(draft.dueDateKey) && isTimeValid(draft.dueTime)
        ? toIsoFromDateAndTime(draft.dueDateKey, draft.dueTime)
        : null;

    const fallbackDue = defaultDueDate().toISOString();

    const recurrenceInterval = Math.max(1, Number.parseInt(draft.recurrenceInterval, 10) || 1);

    return {
      patientId: draft.patientId,
      sendMode: draft.sendMode,
      scheduledSendAt:
        draft.sendMode === "scheduled"
          ? (toIsoFromDateAndTime(draft.scheduledDateKey, draft.scheduledTime) ?? undefined)
          : undefined,
      dueAt: dueIso ?? fallbackDue,
      overrides: {
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        instructions: draft.instructions.trim() || undefined,
        documentUrl: draft.resourceUrl.trim() || undefined,
        activityType: draft.intent === "document" ? "document_reading" : draft.activityType,
        recurrenceRule: draft.recurrenceRule,
        recurrenceInterval,
        recurrenceEndAt:
          draft.recurrenceEndDateKey.trim().length > 0
            ? `${draft.recurrenceEndDateKey}T23:59:00.000Z`
            : undefined,
        configuration: {
          recurrence_weekdays: draft.recurrenceRule === "weekly" ? draft.recurrenceWeekdays : [],
          assignment_note_default: draft.additionalNote.trim(),
        },
      },
    };
  }, [draft]);

  const enqueueFailedOperation = useCallback((item: PendingQueueItem) => {
    setPendingQueue((current) => [...current, item]);
    setSubmitFeedback({
      status: "queued",
      title: "Envio pendente",
      message: "Mantenha a sessão aberta. Tente sincronizar quando a conexão voltar.",
    });
    setInfo("Envio aguardando conexão.");
  }, []);

  const submitComposer = useCallback(async () => {
    if (submitting.current) return;
    const invalid = COMPOSER_STEPS.find((step) => !validateStep(step));
    if (invalid) {
      setCurrentStep(invalid);
      return;
    }
    submitting.current = true;

    setIsSubmitting(true);
    setError(null);
    setInfo(null);
    setCurrentStep("result");
    setSubmitFeedback({
      status: "loading",
      title: "Salvando atividade",
      message: "Aguarde a confirmação.",
    });

    const templatePayload = buildTemplatePayload();
    const assignPayload = buildAssignPayload();
    const idempotencyKey = buildIdempotencyKey();
    let savedId = editingTemplateId;

    try {
      const templateId =
        editingTemplateId === null
          ? (
              await runWithTokenRetry((token) =>
                templatesClient.createTemplate(token, templatePayload),
              )
            ).id
          : (
              await runWithTokenRetry((token) =>
                templatesClient.updateTemplate(token, editingTemplateId, templatePayload),
              )
            ).id;

      savedId = templateId;
      setEditingTemplateId(templateId);
      await runWithTokenRetry((token) =>
        templatesClient.assignTemplate(token, templateId, assignPayload, idempotencyKey),
      );

      await loadWorkspace();
      setSubmitFeedback({
        status: "success",
        title: "Atividade salva",
        message: "Modelo salvo. Confira os dados do envio abaixo.",
      });
      setEditingTemplateId(templateId);
    } catch (requestError) {
      if (isRetryableQueueError(requestError)) {
        enqueueFailedOperation({
          id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: new Date().toISOString(),
          kind: savedId === null ? "create_and_assign" : "update_and_assign",
          templateId: savedId,
          templatePayload,
          assignPayload,
          idempotencyKey,
        });
      } else {
        const message = "Não foi possível confirmar o envio. Confira os dados e tente novamente.";
        setSubmitFeedback({
          status: "error",
          title: "Envio não confirmado",
          message,
        });
        setError(message);
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }, [
    buildAssignPayload,
    buildTemplatePayload,
    editingTemplateId,
    enqueueFailedOperation,
    loadWorkspace,
    runWithTokenRetry,
    templatesClient,
    validateStep,
  ]);

  const selectedPatient = useMemo(
    () => patients.find((patient) => patient.id === draft.patientId) ?? null,
    [draft.patientId, patients],
  );

  const duePreview = useMemo(() => {
    if (!draft.dueEnabled) {
      return "Amanhã às 18h";
    }
    const iso = toIsoFromDateAndTime(draft.dueDateKey, draft.dueTime);
    return iso === null ? "Prazo inválido" : toFriendlyDate(iso);
  }, [draft.dueDateKey, draft.dueEnabled, draft.dueTime]);

  const sendPreview = useMemo(() => {
    if (draft.sendMode === "immediate") {
      return "Imediato";
    }
    const iso = toIsoFromDateAndTime(draft.scheduledDateKey, draft.scheduledTime);
    return iso === null ? "Agendamento inválido" : `Agendado para ${toFriendlyDate(iso)}.`;
  }, [draft.scheduledDateKey, draft.scheduledTime, draft.sendMode]);

  const go = (to: ComposerStep) => {
    setComposerErrors({});
    setCurrentStep(to);
  };
  const assignment = (
    <>
      <Summary
        label="Paciente"
        value={selectedPatient?.fullName}
        edit={currentStep === "confirm" ? () => go("patient") : undefined}
      />
      <Summary
        label="Título"
        value={draft.title}
        edit={currentStep === "confirm" ? () => go("title") : undefined}
      />
      <Summary
        label="Prazo"
        value={duePreview}
        edit={currentStep === "confirm" ? () => go("due") : undefined}
      />
      <Summary
        label="Envio"
        value={sendPreview}
        edit={currentStep === "confirm" ? () => go("send") : undefined}
      />
    </>
  );
  if (selectedActivity)
    return (
      <Page step="activity">
        <View style={ui.card}>
          <Section
            title={selectedActivity.title}
            help="Este é o registro da atividade atribuída ao paciente."
          />
          <Summary label="Paciente" value={selectedActivity.patientName} />
          <Summary label="Situação" value={activityStatus[selectedActivity.status]} />
          <Summary label="Prazo" value={toFriendlyDate(selectedActivity.dueAt)} />
          <Summary label="Objetivo" value={selectedActivity.description} />
          <Summary label="Instruções" value={selectedActivity.instructions} />
          <Summary label="Material" value={selectedActivity.documentUrl} />
          <Summary label="Retorno" value={selectedActivity.feedbackNote} />
          <Button primary label="Ver atividades" onPress={() => selectActivity(null)} />
        </View>
      </Page>
    );
  if (!isComposerVisible)
    return (
      <Page step="list">
        <Message error={error} info={info} />
        {pendingQueue.length ? (
          <View style={ui.mutedBox}>
            <Text style={ui.heading}>{pendingQueue.length} na fila desta sessão</Text>
            <Button label="Sincronizar agora" onPress={() => void flushPendingQueue()} />
          </View>
        ) : null}
        <Button
          primary
          label="Criar atividade"
          testID="activities-create-card"
          onPress={openNewComposer}
          disabled={!composerHydrated}
        />
        <View style={ui.card}>
          <Section
            title="Modelos"
            help="Abra um modelo para ajustar as instruções e escolher quem vai receber a atividade."
          />
          {!templates.length ? (
            <Text style={ui.meta}>
              {isLoading ? "Carregando…" : "Você ainda não criou modelos."}
            </Text>
          ) : null}
          {templates.map((item) => (
            <View key={item.id} style={ui.line}>
              <View style={ui.row}>
                <Ionicons name={iconForTemplateType(item.activityType)} size={20} color="#548c7d" />
                <Text style={ui.meta}>{labelForTemplateType(item.activityType)}</Text>
              </View>
              <Text style={ui.heading}>{item.title}</Text>
              <Text style={ui.meta}>Atualizado em {toFriendlyDate(item.updatedAt)}</Text>
              <Button
                label="Usar modelo"
                testID={"activity-item-" + item.id}
                onPress={() => openTemplateComposer(item)}
              />
            </View>
          ))}
        </View>
      </Page>
    );
  if (currentStep === "result")
    return (
      <Page step={currentStep}>
        <View style={ui.card}>
          <Text style={ui.title} accessibilityLiveRegion="polite">
            {submitFeedback.title || "Confira a atividade"}
          </Text>
          <Text style={ui.text}>{submitFeedback.message}</Text>
          {assignment}
          {submitFeedback.status === "error" || submitFeedback.status === "idle" ? (
            <Button label="Voltar à revisão" primary onPress={() => go("confirm")} />
          ) : !isSubmitting ? (
            <>
              <Button label="Nova atividade" primary onPress={openNewComposer} />
              <Button label="Voltar aos modelos" onPress={closeComposer} />
            </>
          ) : null}
        </View>
      </Page>
    );
  const confirm = currentStep === "confirm";
  return (
    <Page step={currentStep}>
      <Flow
        id="activities"
        title={questions[currentStep][0]}
        help={
          currentStep === "intent"
            ? (ACTIVITY_TYPE_OPTIONS.find((item) => item.value === draft.activityType)
                ?.description ?? questions.intent[1])
            : questions[currentStep][1]
        }
        step={stepIndex}
        total={totalSteps}
        error={Object.values(composerErrors).find(Boolean)}
        back={
          stepIndex > 1
            ? () => {
                setComposerErrors({});
                moveStep("back");
              }
            : undefined
        }
        next={confirm ? () => void submitComposer() : () => moveStep("next")}
        nextLabel={
          confirm
            ? draft.sendMode === "scheduled"
              ? "Salvar e agendar"
              : "Salvar e enviar"
            : undefined
        }
        nextID={confirm ? "activities-create-submit" : undefined}
        dirty={currentStep !== "intent" || draft.activityType !== "simple_task" || !!draft.title}
        close={closeComposer}
        busy={isSubmitting}
      >
        {currentStep === "intent"
          ? ACTIVITY_TYPE_OPTIONS.map((item) => (
              <Button
                key={item.value}
                label={item.label}
                testID={"activity-type-" + item.value}
                selected={draft.activityType === item.value}
                onPress={() => {
                  updateDraft(
                    "intent",
                    item.value === "document_reading" ? "document" : "activity",
                  );
                  updateDraft("activityType", item.value);
                }}
              />
            ))
          : null}
        {currentStep === "title" ? (
          <Field
            label="Título"
            testID="activities-form-title"
            value={draft.title}
            maxLength={180}
            onChangeText={(value) => updateDraft("title", value)}
            placeholder="Exercício de respiração"
          />
        ) : null}
        {currentStep === "description" ? (
          <Field
            label="Descrição (opcional)"
            value={draft.description}
            maxLength={1000}
            multiline
            onChangeText={(value) => updateDraft("description", value)}
          />
        ) : null}
        {currentStep === "instructions" ? (
          <Field
            label="Instruções (opcional)"
            value={draft.instructions}
            maxLength={2000}
            multiline
            onChangeText={(value) => updateDraft("instructions", value)}
          />
        ) : null}
        {currentStep === "resource" ? (
          <Field
            label="Link (opcional)"
            autoCapitalize="none"
            keyboardType="url"
            maxLength={500}
            value={draft.resourceUrl}
            onChangeText={(value) => updateDraft("resourceUrl", value)}
            placeholder="https://"
          />
        ) : null}
        {currentStep === "patient" ? (
          <People
            patients={patients}
            selected={draft.patientId}
            prefix="activities-form-patient"
            choose={(id) => updateDraft("patientId", id)}
          />
        ) : null}
        {currentStep === "due" ? (
          <>
            <Button
              label="Escolher prazo"
              selected={draft.dueEnabled}
              onPress={() => updateDraft("dueEnabled", true)}
            />
            <Button
              label="Amanhã às 18h"
              selected={!draft.dueEnabled}
              onPress={() => updateDraft("dueEnabled", false)}
            />
            {draft.dueEnabled ? (
              <View style={ui.row}>
                <DateField
                  label="Data"
                  kind="date"
                  testID="activities-due-date"
                  value={draft.dueDateKey}
                  onChange={(value) => updateDraft("dueDateKey", value)}
                />
                <DateField
                  label="Hora local"
                  kind="time"
                  value={draft.dueTime}
                  onChange={(value) => updateDraft("dueTime", value)}
                />
              </View>
            ) : null}
          </>
        ) : null}
        {currentStep === "recurrence" ? (
          <>
            <View style={ui.row}>
              {(Object.keys(recurrenceLabels) as ActivityRecurrenceRule[]).map((rule) => (
                <Button
                  key={rule}
                  selected={draft.recurrenceRule === rule}
                  label={recurrenceLabels[rule]}
                  onPress={() => updateDraft("recurrenceRule", rule)}
                />
              ))}
            </View>
            {draft.recurrenceRule !== "none" ? (
              <Field
                label={
                  draft.recurrenceRule === "daily" ? "Intervalo em dias" : "Intervalo em semanas"
                }
                value={draft.recurrenceInterval}
                onChangeText={(value) => updateDraft("recurrenceInterval", value)}
                keyboardType="number-pad"
                maxLength={2}
              />
            ) : null}
            {draft.recurrenceRule === "weekly" ? (
              <>
                <Text style={ui.heading}>Dias preferidos (opcional)</Text>
                <View style={ui.row}>
                  {WEEKDAY_OPTIONS.map((day) => (
                    <Button
                      key={day.value}
                      label={day.label}
                      selected={draft.recurrenceWeekdays.includes(day.value)}
                      onPress={() => toggleWeekday(day.value)}
                    />
                  ))}
                </View>
              </>
            ) : null}
          </>
        ) : null}
        {currentStep === "send" ? (
          <>
            <Button
              label="Agora"
              selected={draft.sendMode === "immediate"}
              onPress={() => updateDraft("sendMode", "immediate")}
            />
            <Button
              label="Agendar"
              selected={draft.sendMode === "scheduled"}
              testID="activities-schedule"
              onPress={() => updateDraft("sendMode", "scheduled")}
            />
            {draft.sendMode === "scheduled" ? (
              <View style={ui.row}>
                <DateField
                  label="Data"
                  kind="date"
                  value={draft.scheduledDateKey}
                  onChange={(value) => updateDraft("scheduledDateKey", value)}
                />
                <DateField
                  label="Hora local"
                  kind="time"
                  value={draft.scheduledTime}
                  onChange={(value) => updateDraft("scheduledTime", value)}
                />
              </View>
            ) : null}
          </>
        ) : null}
        {confirm ? (
          <>
            {assignment}
            <Summary label="Tipo" value={labelForTemplateType(draft.activityType)} />
            <Summary label="Modelo que será atualizado" value={selectedTemplate?.title} />
            <Summary label="Objetivo" value={draft.description} />
            <Summary label="Instruções" value={draft.instructions} />
            <Summary label="Material" value={draft.resourceUrl} />
            <Summary
              label="Repetição"
              value={
                draft.recurrenceRule === "none"
                  ? "Não repetir"
                  : "A cada " +
                    draft.recurrenceInterval +
                    " " +
                    (draft.recurrenceRule === "daily"
                      ? draft.recurrenceInterval === "1"
                        ? "dia"
                        : "dias"
                      : draft.recurrenceInterval === "1"
                        ? "semana"
                        : "semanas")
              }
              edit={() => go("recurrence")}
            />
            {draft.recurrenceRule === "weekly" ? (
              <Summary
                label="Dias preferidos"
                value={WEEKDAY_OPTIONS.filter((item) =>
                  draft.recurrenceWeekdays.includes(item.value),
                )
                  .map((item) => item.label)
                  .join(", ")}
              />
            ) : null}
          </>
        ) : null}
      </Flow>
    </Page>
  );
}
