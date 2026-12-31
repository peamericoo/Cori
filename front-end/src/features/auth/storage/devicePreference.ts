// Only the sign-in preference is durable. The browser and the server own
// credentials. In particular, no account hint is necessary for WebAuthn.
const key = "cori:device-option";
export type DevicePreference = "passkey" | "automatic" | "forget" | null;

export function readDevicePreference(): DevicePreference {
  try {
    const value = localStorage.getItem(key);
    return value === "passkey" || value === "automatic" || value === "forget" ? value : null;
  } catch {
    return null;
  }
}

export function writeDevicePreference(value: DevicePreference): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return readDevicePreference() === value;
  } catch {
    // At quota, removing the opt-in still prevents the next launch from resuming.
    try {
      localStorage.removeItem(key);
    } catch {
      /* Storage is disabled. */
    }
    return false;
  }
}

export function observeDevicePreference(change: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) change();
  };
  window.addEventListener("storage", listener);
  window.addEventListener("online", change);
  window.addEventListener("pageshow", change);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("online", change);
    window.removeEventListener("pageshow", change);
  };
}

// A rotated cookie is shared by all tabs on this origin. The lock keeps a
// late response in one tab from overwriting the next tab's Set-Cookie.
export async function withDeviceLock<T>(run: () => Promise<T>): Promise<T> {
  return navigator.locks?.request ? navigator.locks.request("cori:sign-in", run) : run();
}
