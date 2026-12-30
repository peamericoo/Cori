import { Platform } from "react-native";
import { Redirect } from "expo-router";

import { useAuthStore } from "../features/auth/hooks/useAuthStore";
import { resolveInitialRoute } from "../features/navigation/guards";

export default function IndexRoute() {
  const role = useAuthStore((s) => s.role);
  const hydrated = useAuthStore((state) => state.hydrated);
  const status = useAuthStore((state) => state.status);
  const onboardingCompleted = useAuthStore((state) => state.profile?.onboardingCompleted ?? null);

  const nextRoute = resolveInitialRoute({
    hydrated,
    role,
    status,
    onboardingCompleted,
  });

  return (
    <Redirect href={Platform.OS === "web" && status === "anonymous" ? "/entrar" : nextRoute} />
  );
}
