import { useEffect } from "react";
import { authStore } from "../features/auth/store/authStore";
import { Stack } from "expo-router";

import { AppBootstrap } from "../bootstrap/AppBootstrap";
import { screenMotionContract } from "../shared/ui/screenMotionContract";

export default function RootLayout() {
  useEffect(() => authStore.actions.watchDevice(), []);
  return (
    <AppBootstrap>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: screenMotionContract.stackAnimation,
        }}
      />
    </AppBootstrap>
  );
}
