import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { apiBaseUrl } from "./apiBase";
import {
  AnalyticsEventName,
  analyticsPlatformName,
} from "./analyticsEvents";
import { getDeviceToken } from "./deviceToken";

const EVENT_TIMEOUT_MS = 2500;

type AnalyticsBody = {
  event_id: string;
  session_id: string;
  event_name: AnalyticsEventName;
  occurred_at: string;
  platform: "ios" | "android" | "web";
  properties: Record<string, string | number | boolean>;
};

let sessionId: string | null = null;

function createId(): string {
  try {
    const uuid = Crypto.randomUUID();
    if (typeof uuid === "string" && uuid.includes("-")) return uuid;
  } catch {
    // Fall through to the runtime UUID, then drop the event if neither exists.
  }
  const fallback = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (fallback) return fallback();
  throw new Error("uuid unavailable");
}

export function analyticsSessionId(): string {
  if (!sessionId) sessionId = createId();
  return sessionId;
}

export function analyticsPlatform(): "ios" | "android" | "web" | null {
  return analyticsPlatformName(Platform.OS);
}

export function analyticsRequestHeaders(): Record<string, string> {
  try {
    const headers: Record<string, string> = {};
    const platform = analyticsPlatform();
    if (platform) headers["X-Lumo-Platform"] = platform;
    headers["X-Lumo-Session"] = analyticsSessionId();
    return headers;
  } catch {
    return {};
  }
}

// Callers must not await this. A tracking failure cannot affect chat, taps, or rendering.
export function track(
  eventName: AnalyticsEventName,
  properties: Record<string, string | number | boolean> = {},
): void {
  try {
    const platform = analyticsPlatform();
    if (!platform) return;
    const body: AnalyticsBody = {
      event_id: createId(),
      session_id: analyticsSessionId(),
      event_name: eventName,
      occurred_at: new Date().toISOString(),
      platform,
      properties,
    };
    void deliver(body);
  } catch {
    // Analytics is optional.
  }
}

async function deliver(body: AnalyticsBody): Promise<void> {
  try {
    const result = await postEvent(body);
    if (result === "retry") await postEvent(body);
  } catch {
    // The product keeps going when the event cannot be stored.
  }
}

async function postEvent(body: AnalyticsBody): Promise<"ok" | "retry"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EVENT_TIMEOUT_MS);
  try {
    const deviceToken = await getDeviceToken();
    const response = await fetch(`${apiBaseUrl()}/api/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.ok) return "ok";
    if (response.status >= 500) return "retry";
    return "ok";
  } catch {
    return "retry";
  } finally {
    clearTimeout(timer);
  }
}
