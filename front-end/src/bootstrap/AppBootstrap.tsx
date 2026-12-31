import { resetSound } from "../features/sounds/cues";
import { Lora_400Regular } from "@expo-google-fonts/lora/400Regular";
import { useFonts } from "expo-font";
import { useEffect } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { clearPatientCache } from "../features/patients/screens/PsychologistPatientsScreen";
import { notificationsStore } from "../features/notifications/store/notificationsStore";
import { useAuthStore } from "../features/auth/hooks/useAuthStore";
import { authStore } from "../features/auth/store/authStore";
import { sessionStore } from "../features/session/store/sessionStore";
import { realtimeStore } from "../features/realtime/store/realtimeStore";
import { applyGlobalTypographyContract } from "../shared/ui/typography";

interface AppBootstrapProps {
  children: React.ReactNode;
}

export function AppBootstrap({ children }: AppBootstrapProps) {
  const [fontsLoaded, fontError] = useFonts({
    Lora_400Regular,
  });
  const hydrated = useAuthStore((state) => state.hydrated);
  const status = useAuthStore((state) => state.status);
  const profile = useAuthStore((state) => state.profile);
  const role = useAuthStore((s) => s.role);
  const expiresIn = useAuthStore((state) => state.tokens?.accessExpiresIn);
  const accessToken = useAuthStore((state) => state.tokens?.accessToken ?? null);

  useEffect(() => {
    if (fontsLoaded) {
      applyGlobalTypographyContract();
    }
  }, [fontsLoaded]);

  useEffect(() => {
    void authStore.actions.hydrate();
  }, []);

  useEffect(() => {
    if (!expiresIn || !accessToken) return;
    const timer = setTimeout(
      () => {
        void authStore.actions.refreshSession().catch(() => undefined);
      },
      Math.max(1, expiresIn - 45) * 1000,
    );
    return () => clearTimeout(timer);
  }, [expiresIn, accessToken]);

  useEffect(() => {
    if (
      status !== "authenticated" ||
      accessToken === null ||
      role === null ||
      (role === "psychologist" && !profile?.psychologistId)
    ) {
      resetSound();
      clearPatientCache();
      sessionStore.actions.clear();
      notificationsStore.actions.clear();
      realtimeStore.actions.clear();
      return;
    }

    const stop = realtimeStore.subscribe(() => {
      if (realtimeStore.getState().revoked) authStore.actions.invalidate(accessToken);
    });
    realtimeStore.actions.connect({
      accessToken,
      channel: role === "psychologist" && profile ? `tenant:${profile.tenantId}` : null,
    });

    return () => {
      stop();
      realtimeStore.actions.disconnect();
    };
  }, [status, accessToken, profile, role]);

  if ((!fontsLoaded && !fontError) || !hydrated) {
    return (
      <View style={styles.container}>
        <ActivityIndicator
          size="large"
          color={Platform.OS === "web" ? "var(--green)" : "#554485"}
        />
        <Text style={styles.label}>
          {fontsLoaded ? "Recuperando sessão..." : "Carregando fontes..."}
        </Text>
      </View>
    );
  }

  return <SafeAreaProvider>{children}</SafeAreaProvider>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Platform.OS === "web" ? "var(--paper)" : "#F4F1FA",
    gap: 12,
  },
  label: {
    color: Platform.OS === "web" ? "var(--ink)" : "#251F40",
    fontSize: 15,
    fontWeight: "600",
  },
});
