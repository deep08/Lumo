export const MAX_RESPONSE_MS = 180_000;

export type AnalyticsEventName =
  | "session_started"
  | "shortcut_selected"
  | "message_sent"
  | "photo_attached"
  | "meal_recommendation_displayed"
  | "change_meal_clicked"
  | "recipe_opened"
  | "share_clicked"
  | "new_chat_started"
  | "ai_response_received"
  | "ai_response_failed";

export type TextLength = "none" | "short" | "medium" | "long";
export type MealTypeName = "improvement" | "complete_meal";
export type ClientFailureReason = "rate_limit" | "photo_read" | "api_error" | "network";
export type MessageInput = "text" | "shortcut" | "chip" | "change_meal";
export type KnownChip = "breakfast" | "lunch" | "dinner" | "snack" | "complete_meal";

const KNOWN_CHIPS: Record<string, KnownChip> = {
  breakfast: "breakfast",
  lunch: "lunch",
  dinner: "dinner",
  snack: "snack",
  "make it a complete meal": "complete_meal",
};

export function textLengthBucket(length: number): TextLength {
  if (!Number.isFinite(length) || length <= 0) return "none";
  if (length <= 40) return "short";
  if (length <= 160) return "medium";
  return "long";
}

export function knownChipId(label: string): KnownChip | null {
  const key = label.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(KNOWN_CHIPS, key)) return null;
  return KNOWN_CHIPS[key];
}

export function responseDurationMs(startedAt: number, now: number): number {
  const elapsed = Math.round(now - startedAt);
  if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
  if (elapsed > MAX_RESPONSE_MS) return MAX_RESPONSE_MS;
  return elapsed;
}

export function analyticsPlatformName(os: string): "ios" | "android" | "web" | null {
  if (os === "ios" || os === "android" || os === "web") return os;
  return null;
}

export function requestIncludedPhoto(messages: { role: string; imageCount: number }[]): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role !== "user") continue;
    return messages[index].imageCount > 0;
  }
  return false;
}

export function mealTypeName(value: unknown): MealTypeName | null {
  if (value === "improvement" || value === "complete_meal") return value;
  return null;
}

export function mealHasRecipe(meal: {
  recipe?: { ingredients?: unknown[]; steps?: unknown[] };
} | null | undefined): boolean {
  const ingredients = meal?.recipe?.ingredients;
  const steps = meal?.recipe?.steps;
  return Boolean(ingredients?.length && steps?.length);
}

export function messageSentProperties(input: {
  input: MessageInput;
  hasPhoto: boolean;
  photoCount: number;
  textLength: number;
  fromWelcome: boolean;
  chipLabel?: string;
}): Record<string, string | number | boolean> {
  const count = input.hasPhoto ? Math.min(Math.max(Math.floor(input.photoCount), 1), 5) : 0;
  const properties: Record<string, string | number | boolean> = {
    input: input.input,
    has_photo: input.hasPhoto,
    photo_count: count,
    text_length: textLengthBucket(input.textLength),
    from_welcome: input.fromWelcome,
  };
  if (input.chipLabel) {
    const chip = knownChipId(input.chipLabel);
    if (chip) properties.chip = chip;
  }
  return properties;
}

export function responseReceivedProperties(
  startedAt: number,
  now: number,
  hasPhoto: boolean,
  hasRecommendation: boolean,
): { duration_ms: number; has_photo: boolean; has_recommendation: boolean } {
  return {
    duration_ms: responseDurationMs(startedAt, now),
    has_photo: hasPhoto,
    has_recommendation: hasRecommendation,
  };
}

export function clientFailureReason(error: unknown): ClientFailureReason {
  if (error instanceof Error && error.name === "ChatLimitError") return "rate_limit";
  const message = error instanceof Error ? error.message : "";
  if (message === "image read failed" || message === "image too large" || message === "unsupported image") {
    return "photo_read";
  }
  if (message === "chat failed") return "api_error";
  return "network";
}

export function newChatProperties(turnCount: number): { had_messages: boolean; turn_count: number } {
  const turns = Number.isFinite(turnCount) && turnCount > 0 ? Math.min(Math.floor(turnCount), 200) : 0;
  return { had_messages: turns > 0, turn_count: turns };
}
