import React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

import {
  createNotificationsApiClient,
  type NotificationsApiClient,
} from "../src/features/notifications/api/notificationsApiClient";
import type {
  NotificationPreferences,
  UnifiedTimelineEvent,
} from "../src/features/notifications/api/types";
import { PsychologistTimelineScreen } from "../src/features/notifications/screens/PsychologistTimelineScreen";
import {
  createPatientsApiClient,
  type PatientsApiClient,
} from "../src/features/patients/api/patientsApiClient";

const mockRouter = { push: jest.fn() };
const mockAuthState = {
  hydrated: true,
  status: "authenticated" as const,
  tokens: {
    accessToken: "access-token",
  },
  profile: {
    onboardingCompleted: true,
    userId: "owner",
  },
};

jest.mock("../src/features/auth/hooks/useAuthStore", () => ({
  useAuthStore: (selector: (state: typeof mockAuthState) => unknown) => selector(mockAuthState),
}));

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  Link: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement("Link", props, children as React.ReactNode),
}));

jest.mock("react-native", () => {
  const makeComponent = (name: string) =>
    function MockComponent(props: Record<string, unknown>) {
      return React.createElement(name, props, props.children as React.ReactNode);
    };

  return {
    Animated: jest.requireActual("./mocks/nativeMotion").Animated,
    Platform: { OS: "ios" },
    Pressable: makeComponent("Pressable"),
    ScrollView: makeComponent("ScrollView"),
    Text: makeComponent("Text"),
    TextInput: makeComponent("TextInput"),
    View: makeComponent("View"),
    StyleSheet: {
      create: (styles: unknown) => styles,
    },
  };
});

function findByTestId(root: ReactTestInstance, testID: string): ReactTestInstance {
  return root.findByProps({ testID });
}

describe("psychologist timeline screen", () => {
  it("loads timeline and shares document", async () => {
    const preferences: NotificationPreferences = {
      id: "rule-1",
      tenantId: "tenant-1",
      patientId: "patient-1",
      eventCategory: "all",
      enabled: true,
      inboxEnabled: true,
      pushEnabled: true,
      realtimeEnabled: true,
      quietHoursStart: null,
      quietHoursEnd: null,
      maxNotificationsPerHour: 20,
      source: "explicit",
      updatedAt: "2026-03-18T10:00:00Z",
    };
    const sharedDocumentEvent: UnifiedTimelineEvent = {
      id: "event-doc",
      category: "documents",
      eventType: "document_shared",
      actorType: "psychologist",
      actorId: "user-1",
      sessionId: null,
      formId: null,
      notificationDeliveryId: null,
      payload: {},
      createdAt: "2026-03-18T10:00:00Z",
    };

    const apiClient: NotificationsApiClient = {
      listOfficeNotices: jest.fn(async () => [
        {
          id: "notice",
          event_type: "session_scheduled",
          patient_id: "patient-1",
          entity_type: "session" as const,
          entity_id: "aaaaaaaa-1111-2222-3333-444444444444",
          created_at: "2026-03-18T10:00:00Z",
        },
      ]),
      listUnifiedTimeline: jest.fn(async () => []),
      listPatientNotifications: jest.fn(async () => []),
      getPatientPreferences: jest.fn(async () => preferences),
      updatePatientPreferences: jest.fn(),
      getTenantDefaultPreferences: jest.fn(),
      updateTenantDefaultPreferences: jest.fn(),
      shareDocument: jest.fn(async () => sharedDocumentEvent),
      listPublicInbox: jest.fn(),
      applyPublicInboxAction: jest.fn(),
      getPublicPreferences: jest.fn(),
      updatePublicPreferences: jest.fn(),
      applyPublicDocumentAction: jest.fn(),
    };

    const patientsClient: PatientsApiClient = {
      list: jest.fn(async () => [
        {
          id: "patient-1",
          fullName: "Paciente Timeline",
          preferredName: null,
          email: null,
          phone: null,
          preferredContactChannel: "whatsapp" as const,
          profileSource: "manual" as const,
          whatsappNumberValid: true,
          updatedAt: "2026-03-18T10:00:00Z",
        },
      ]),
      create: jest.fn(),
      get: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
      listChanges: jest.fn(),
      listTimelineEvents: jest.fn(),
    };

    let tree: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        React.createElement(PsychologistTimelineScreen, {
          apiClient,
          patientsClient,
        }),
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const root = tree!.root;
    const press = async (id: string) => {
      await act(async () => {
        findByTestId(root, id).props.onPress();
      });
    };
    await press("office-notice-0");
    expect(mockRouter.push).toHaveBeenCalledWith("/psicologo/agenda");
    await press("timeline-history");
    await press("timeline-patient-patient-1");
    await act(async () => {
      findByTestId(root, "timeline-filter-app_usage").props.onPress();
      findByTestId(root, "timeline-load").props.onPress();
    });

    expect(apiClient.listUnifiedTimeline).toHaveBeenCalledWith(
      "access-token",
      "patient-1",
      expect.objectContaining({
        categories: expect.arrayContaining(["sessions", "notifications"]),
      }),
    );

    await press("timeline-new");
    await act(async () =>
      findByTestId(root, "timeline-document-id").props.onChangeText("../private"),
    );
    await press("timeline-step-next");
    expect(root.findAllByProps({ testID: "timeline-document-title" })).toHaveLength(0);
    await act(async () => findByTestId(root, "timeline-document-id").props.onChangeText("doc-77"));
    await press("timeline-step-next");
    await act(async () => {
      findByTestId(root, "timeline-document-title").props.onChangeText("Plano de contingencia");
    });
    await press("timeline-step-next");
    expect(apiClient.shareDocument).not.toHaveBeenCalled();
    await act(async () => {
      findByTestId(root, "timeline-share-document").props.onPress();
    });

    expect(apiClient.shareDocument).toHaveBeenCalledWith(
      "access-token",
      "patient-1",
      "doc-77",
      expect.objectContaining({
        documentTitle: "Plano de contingencia",
      }),
    );
  });
});
it("consumes a pending hint only against the fresh authenticated inbox", async () => {
  const apiClient = createNotificationsApiClient({ fetchImpl: jest.fn() });
  const patientsClient = createPatientsApiClient({ fetchImpl: jest.fn() });
  patientsClient.list = jest.fn().mockResolvedValue([]);
  apiClient.listOfficeNotices = jest.fn().mockResolvedValue([
    {
      id: "allowed",
      event_type: "form_submitted",
      entity_type: "form",
      entity_id: "aaaa1111-bbbb-cccc-dddd-123456789abc",
      patient_id: null,
      created_at: "2026-03-18T10:00:00Z",
    },
  ]);
  const events = new Map<string, () => void>();
  const storage = new Map([["cori.pending", "not-found"]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener: (kind: string, action: () => void) => events.set(kind, action),
      removeEventListener: (kind: string) => events.delete(kind),
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        removeItem: (key: string) => storage.delete(key),
      },
    },
  });
  let tree!: ReturnType<typeof create>;
  try {
    await act(async () => {
      tree = create(
        <PsychologistTimelineScreen apiClient={apiClient} patientsClient={patientsClient} />,
      );
    });
    expect(storage.has("cori.pending")).toBe(false);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: "office-notice-0" })).toBeDefined();
    storage.set("cori.pending", "inbox");
    await act(async () => {
      events.get("cori:pending")!();
    });
    expect(mockRouter.push).not.toHaveBeenCalled();
    storage.set("cori.pending", "allowed");
    await act(async () => {
      events.get("cori:pending")!();
    });
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith("/psicologo/formularios");
    expect(storage.has("cori.pending")).toBe(false);
  } finally {
    await act(async () => tree?.unmount());
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
