import { Stack } from "expo-router";
import { AppBootstrap } from "../bootstrap/AppBootstrap";
import { Launch } from "../features/office/Welcome.web";

export default function WebRootLayout() {
  return (
    <AppBootstrap>
      <Stack screenOptions={{ headerShown: false, animation: "none" }} />
      <Launch />
    </AppBootstrap>
  );
}
