import { NativeModules, Platform } from "react-native";
import { devApiHostname, isDevRuntime, resolveApiBaseUrl } from "./apiUrl";

type SourceCodeModule = {
  scriptURL?: string;
  getConstants?: () => { scriptURL?: string };
};

function metroHostname(): string | null {
  const source = NativeModules.SourceCode as SourceCodeModule | undefined;
  const scriptURL = source?.scriptURL ?? source?.getConstants?.()?.scriptURL;
  if (!scriptURL) return null;
  try {
    const { hostname } = new URL(scriptURL);
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return hostname;
    }
  } catch {
    return null;
  }
  return null;
}

function pageHostname(): string | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  return window.location.hostname;
}

export function apiBaseUrl(): string {
  return resolveApiBaseUrl({
    envUrl: process.env.EXPO_PUBLIC_API_URL,
    metroHost: devApiHostname(metroHostname(), pageHostname()),
    isDev: isDevRuntime(),
  });
}
