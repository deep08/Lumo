export const API_PORT = 5001;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function usableDevHost(host?: string | null): string | null {
  const value = host?.trim() ?? "";
  if (!value || LOOPBACK_HOSTS.has(value)) return null;
  return value;
}

export function devApiHostname(metroHost?: string | null, pageHost?: string | null): string | null {
  return usableDevHost(pageHost) ?? usableDevHost(metroHost);
}

export function resolveApiBaseUrl({
  envUrl,
  metroHost,
  isDev,
  port = API_PORT,
}: {
  envUrl?: string | null;
  metroHost?: string | null;
  isDev: boolean;
  port?: number;
}): string {
  const fromEnv = envUrl?.replace(/\/$/, "") ?? "";
  if (fromEnv) {
    if (!isDev && !/^https:\/\//i.test(fromEnv)) {
      throw new Error("production API URL must use HTTPS");
    }
    return fromEnv;
  }
  if (isDev) {
    if (metroHost) return `http://${metroHost}:${port}`;
    return `http://127.0.0.1:${port}`;
  }
  throw new Error("EXPO_PUBLIC_API_URL must be an https URL");
}

export function isDevRuntime(): boolean {
  return typeof __DEV__ !== "undefined" && Boolean(__DEV__);
}
