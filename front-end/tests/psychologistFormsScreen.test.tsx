import React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

import type { FormsApiClient } from "../src/features/forms/api/formsApiClient";
import type {
  ClinicalFormCreateResult,
  ClinicalFormListItem,
} from "../src/features/forms/api/types";
import type { PatientsApiClient } from "../src/features/patients/api/patientsApiClient";
import { PsychologistFormsScreen } from "../src/features/forms/screens/PsychologistFormsScreen";

const mockAuthState = {
  hydrated: true,
  status: "authenticated" as const,
  tokens: {
    accessToken: "access-token",
  },
  profile: {
    onboardingCompleted: true,
  },
};

jest.mock("../src/features/auth/hooks/useAuthStore", () => ({
  useAuthStore: (selector: (state: typeof mockAuthState) => unknown) => selector(mockAuthState),
}));

jest.mock("expo-router", () => ({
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

describe("psychologist forms screen", () => {
  it("creates form draft from builder", async () => {
    const baseListItem: ClinicalFormListItem = {
      id: "form-1",
      patientId: "patient-1",
      patientName: "Paciente Forms",
      psychologistId: "psy-1",
      status: "draft",
      title: "Check-in inicial",
      subtitle: null,
      publishedAt: null,
      scheduledSendAt: null,
      assignedAt: null,
      submittedAt: null,
      reviewedAt: null,
    };

    const createResult: ClinicalFormCreateResult = {
      ...baseListItem,
      tenantId: "tenant-1",
      header: null,
      sections: [],
      responseData: null,
      openedAt: null,
      partialSavedAt: null,
      reviewedByUserId: null,
      reviewNote: null,
      createdAt: "2026-03-18T10:00:00Z",
      updatedAt: "2026-03-18T10:00:00Z",
      patientAccessToken: "token-publico-1",
      patientAccessLink: "http://localhost:8081/paciente/formularios#token=token-publico-1",
    };

    const formsClient: FormsApiClient = {
      createForm: jest.fn(async () => createResult),
      listForms: jest.fn(async () => [baseListItem]),
      listReceivedResponses: jest.fn(async () => []),
      getForm: jest.fn(async () => createResult),
      updateForm: jest.fn(async () => createResult),
      applyPsychologistAction: jest.fn(async () => createResult),
      listTimelineEvents: jest.fn(async () => []),
      listPublicForms: jest.fn(),
      applyPublicAction: jest.fn(),
      runDispatchScheduler: jest.fn(async () => ({
        processed: 0,
        dispatched: 0,
      })),
    };

    const patientsClient: PatientsApiClient = {
      list: jest.fn(async () => [
        {
          id: "patient-1",
          fullName: "Paciente Forms",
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
        React.createElement(PsychologistFormsScreen, {
          apiClient: formsClient,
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
    const change = async (id: string, value: string) => {
      await act(async () => {
        findByTestId(root, id).props.onChangeText(value);
      });
    };
    await press("forms-new");
    await press("forms-step-next");
    expect(root.findAllByProps({ testID: "forms-title" })).toHaveLength(0);
    await press("forms-patient-patient-1");
    await press("forms-step-next");
    await change("forms-title", "Formulario semanal");
    await press("forms-exit");
    await press("forms-resume");
    expect(findByTestId(root, "forms-title").props.value).toBe("Formulario semanal");
    await press("forms-step-next");
    await change("forms-question-label", "Como voce esta hoje?");
    await press("forms-step-next");
    await press("forms-step-next");
    await press("forms-add-question");
    await press("forms-more");
    await change("forms-question-label", "Qual sua energia?");
    await press("forms-step-next");
    await press("forms-type-scale");
    await press("forms-step-next");
    await change("forms-max", "0");
    await press("forms-step-next");
    expect(root.findAllByProps({ testID: "forms-add-question" })).toHaveLength(0);
    await change("forms-max", "10");
    await press("forms-step-next");
    await press("forms-add-question");
    expect(formsClient.createForm).not.toHaveBeenCalled();
    await press("forms-create");

    expect(formsClient.createForm).toHaveBeenCalledWith(
      "access-token",
      expect.objectContaining({
        title: "Formulario semanal",
        patientId: "patient-1",
        sections: [
          expect.objectContaining({
            questions: [
              expect.objectContaining({ label: "Como voce esta hoje?", fieldType: "short_text" }),
              expect.objectContaining({
                label: "Qual sua energia?",
                fieldType: "scale",
                scaleMin: 1,
                scaleMax: 10,
              }),
            ],
          }),
        ],
      }),
    );
    expect(JSON.stringify(tree!.toJSON())).not.toContain("token-publico-1");
    await press("form-send-form-1");
    expect(formsClient.applyPsychologistAction).not.toHaveBeenCalled();
    await press("form-action-confirm");
    expect(formsClient.applyPsychologistAction).toHaveBeenCalledWith("access-token", "form-1", {
      action: "send",
    });
  });
});
