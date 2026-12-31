import type {
  FormTemplateListItem,
  TemplateSendMode as FormTemplateSendMode,
} from "../../../forms/api/types";
import type { PatientListItem } from "../../../patients/api/types";

export type AgendaAssignMode = "session" | "form";

export type AgendaAssignFlowStatus = "idle" | "loading" | "success" | "error";

export interface AgendaAssignResult {
  ok: boolean;
  message: string;
}

export interface AssignSessionDraft {
  patientId: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  notes: string;
}

export interface AssignFormDraft {
  templateId: string;
  patientId: string;
  sendMode: FormTemplateSendMode;
  scheduledDateKey: string;
  scheduledTime: string;
  additionalNote: string;
}

export interface AgendaAssignSheetProps {
  visible: boolean;
  selectedDateKey: string;
  patients: PatientListItem[];
  formTemplates: FormTemplateListItem[];
  loadingTemplates: boolean;
  flowStatusByMode: Record<AgendaAssignMode, AgendaAssignFlowStatus>;
  errorMessageByMode: Partial<Record<AgendaAssignMode, string | null>>;
  onClose: () => void;
  onAssignSession: (draft: AssignSessionDraft) => Promise<AgendaAssignResult>;
  onAssignForm: (draft: AssignFormDraft) => Promise<AgendaAssignResult>;
  onOpenFormTemplates: () => void;
}
