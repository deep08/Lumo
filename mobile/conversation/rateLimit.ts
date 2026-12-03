export type ChatLimitScope = "device" | "ip" | "global";
export type ChatLimitWindow = "hourly" | "daily";

export type ChatLimitDetails = {
  scope: ChatLimitScope;
  window: ChatLimitWindow;
  retryAfterSeconds: number;
};

export function formatLimitRemaining(seconds: number): string {
  const safe = Number.isFinite(seconds) ? seconds : 1;
  const minutes = Math.max(1, Math.ceil(safe / 60));
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const extraMinutes = minutes % 60;
  const hourText = hours === 1 ? "1 hour" : `${hours} hours`;
  if (extraMinutes === 0) return hourText;
  const minuteText = extraMinutes === 1 ? "1 minute" : `${extraMinutes} minutes`;
  return `${hourText} ${minuteText}`;
}

export function chatLimitMessage(limit: ChatLimitDetails): string {
  const remaining = formatLimitRemaining(limit.retryAfterSeconds);
  if (limit.scope !== "device") {
    return `Lumo is temporarily unavailable. You can try again in ${remaining}.`;
  }
  const period = limit.window === "daily" ? "daily" : "hourly";
  return `You've reached your ${period} message limit. You can chat with me again in ${remaining}.`;
}

export function chatLimitFromPayload(value: unknown): ChatLimitDetails | null {
  if (!value || typeof value !== "object") return null;
  const limit = value as { scope?: unknown; window?: unknown; retry_after_seconds?: unknown };
  const scope = limit.scope;
  const window = limit.window;
  const retryAfterSeconds = limit.retry_after_seconds;
  if (scope !== "device" && scope !== "ip" && scope !== "global") return null;
  if (window !== "hourly" && window !== "daily") return null;
  if (typeof retryAfterSeconds !== "number" || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
    return null;
  }
  return { scope, window, retryAfterSeconds };
}
