import { createAuthApiClient } from "../api/authApiClient";
import { createDeviceAccess } from "../api/deviceAccess";
import { authSessionStorage } from "../storage/authSessionStorage";
import {
  observeDevicePreference,
  readDevicePreference,
  writeDevicePreference,
  withDeviceLock,
} from "../storage/devicePreference";
import { createAuthStore } from "./createAuthStore";

export const authStore = createAuthStore({
  apiClient: createAuthApiClient(),
  storage: authSessionStorage,
  device:
    typeof document === "undefined"
      ? undefined
      : {
          api: createDeviceAccess(),
          read: readDevicePreference,
          write: writeDevicePreference,
          listen: observeDevicePreference,
          lock: withDeviceLock,
        },
});
