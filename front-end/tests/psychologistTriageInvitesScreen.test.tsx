import React from "react";
import { act, create } from "react-test-renderer";
import { PsychologistTriageInvitesScreen } from "../src/features/triage/screens/PsychologistTriageInvitesScreen";
import type { TriageApiClient } from "../src/features/triage/api/triageApiClient";
import { rememberOfficeTarget } from "../src/shared/officeTarget";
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

const intakeId = "aaaa1111-bbbb-cccc-dddd-123456789abc";
async function start() {
  const api: TriageApiClient = {
    getQueue: jest.fn().mockResolvedValue([]),
    getTimelineEvents: jest.fn().mockResolvedValue([]),
    getIntakeDetail: jest.fn().mockResolvedValue({
      intakeId,
      status: "submitted",
      patientFullName: "Paciente de teste",
      customQuestions: [],
    }),
    reviewIntake: jest.fn().mockResolvedValue({}),
    createInvite: jest.fn().mockResolvedValue({
      intakeId,
      inviteToken: "private",
      inviteLink: "https://example.invalid/#token=private",
      inviteExpiresAt: "2027-03-11T14:00:00Z",
    }),
    getPublicIntake: jest.fn(),
    submitPublicIntake: jest.fn(),
  };
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<PsychologistTriageInvitesScreen apiClient={api} />);
  });
  const field = (testID: string) => tree.root.findByProps({ testID });
  return {
    tree,
    field,
    api,
    press: async (id: string) => {
      await act(async () => {
        field(id).props.onPress();
      });
    },
    type: async (id: string, text: string) => {
      await act(async () => {
        field(id).props.onChangeText(text);
      });
    },
  };
}
it("preserves one question at a time and hides the private invitation", async () => {
  const { tree, api, field, press, type } = await start();
  await press("triage-new");
  await press("triage-custom_triage");
  await press("triage-step-next");
  await type("triage-expiry", "721");
  await press("triage-step-next");
  expect(field("triage-expiry").props.value).toBe("721");
  await type("triage-expiry", "48");
  await press("triage-step-next");
  await type("triage-message", "Olá!");
  await press("triage-step-next");
  await type("triage-question", "Qual horário prefere?");
  await press("triage-step-next");
  await press("triage-more");
  await type("triage-question", "Qual é o objetivo?");
  await press("triage-exit");
  await press("triage-resume");
  expect(field("triage-question").props.value).toBe("Qual é o objetivo?");
  await press("triage-step-next");
  expect(api.createInvite).not.toHaveBeenCalled();
  await press("triage-create");
  expect(api.createInvite).toHaveBeenCalledWith("access-token", {
    mode: "custom_triage",
    expiresInHours: 48,
    inviteMessage: "Olá!",
    customQuestions: [
      { prompt: "Qual horário prefere?", required: true },
      { prompt: "Qual é o objetivo?", required: true },
    ],
  });
  expect(JSON.stringify(tree.toJSON())).not.toContain("private");
});
it("opens a scoped notice and never invents a rejection note", async () => {
  rememberOfficeTarget("owner", "intake", intakeId);
  const { api, press, type } = await start();
  expect(api.getIntakeDetail).toHaveBeenCalledWith("access-token", intakeId);
  await press("triage-reject");
  await press("triage-review-step-next");
  expect(api.reviewIntake).not.toHaveBeenCalled();
  await type("triage-note", "Motivo de teste");
  await press("triage-review-step-next");
  expect(api.reviewIntake).not.toHaveBeenCalled();
  await press("triage-review-step-next");
  expect(api.reviewIntake).toHaveBeenCalledWith("access-token", intakeId, {
    action: "reject",
    note: "Motivo de teste",
  });
});
it("discards an unfinished invite only after confirmation", async () => {
  const { api, press, field } = await start();
  await press("triage-new");
  await press("triage-custom_triage");
  await press("triage-exit");
  await press("triage-discard");
  await press("triage-new");
  expect(field("triage-simple_invite").props.selected).toBe(true);
  expect(api.createInvite).not.toHaveBeenCalled();
});
