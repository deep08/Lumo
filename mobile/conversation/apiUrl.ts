export const API_PORT = 5001;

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
