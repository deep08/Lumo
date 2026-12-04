import { Platform } from "react-native";
import { ChatMessage, EntryMode, MAX_CHAT_IMAGES, MealCard, MealRecipe, messageImageUris } from "../types";
import { analyticsRequestHeaders } from "./analytics";
import { apiBaseUrl } from "./apiBase";
import { getDeviceToken } from "./deviceToken";
import { chatLimitFromPayload, chatLimitMessage, type ChatLimitDetails } from "./rateLimit";

const ERROR_TEXT = "I couldn’t reach Lumo just now. Send that again.";

export class ChatLimitError extends Error {
  readonly limit: ChatLimitDetails | null;

  constructor(message?: string, limit: ChatLimitDetails | null = null) {
    super(message);
    this.name = "ChatLimitError";
    this.limit = limit;
  }
}

type ChatReply = {
  text: string;
  chips: string[];
  meal: MealCard | null;
};

export { apiBaseUrl, ERROR_TEXT };

function diagnose(stage: string, error: unknown) {
  if (typeof __DEV__ === "undefined" || !__DEV__) return;
  const message = error instanceof Error ? error.message : "unknown error";
  console.warn(`[lumo] ${stage} failed: ${message}`);
}

const VISION_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const MAX_LOCAL_IMAGE_BYTES = 8 * 1024 * 1024;
const WEB_MAX_IMAGE_EDGE = 1568;
const WEB_TARGET_IMAGE_BYTES = 1.5 * 1024 * 1024;
const WEB_JPEG_QUALITIES = [0.75, 0.6, 0.45];

type PayloadImage = {
  media_type: string;
  data: string;
};

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x2000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function mediaTypeFromBytes(bytes: Uint8Array, headerType: string | null) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  const fallback = (headerType ?? "").split(";")[0].trim().toLowerCase();
  if (fallback === "image/jpg") return "image/jpeg";
  return VISION_MEDIA_TYPES.has(fallback) ? fallback : null;
}

function loadWebImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image read failed"));
    image.src = uri;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

export async function compressWebImageUri(uri: string): Promise<Blob | null> {
  if (Platform.OS !== "web" || typeof document === "undefined" || typeof Image === "undefined") {
    return null;
  }
  let image: HTMLImageElement | null = null;
  try {
    image = await loadWebImage(uri);
  } catch {
    return null;
  }
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    image.src = "";
    return null;
  }

  const longest = Math.max(width, height);
  const scale = longest > WEB_MAX_IMAGE_EDGE ? WEB_MAX_IMAGE_EDGE / longest : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    image.src = "";
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }
  try {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(image, 0, 0, targetWidth, targetHeight);
    image.src = "";
    image = null;

    let result: Blob | null = null;
    for (const quality of WEB_JPEG_QUALITIES) {
      const blob = await canvasToJpegBlob(canvas, quality);
      if (!blob || !blob.size) continue;
      result = blob;
      if (blob.size <= WEB_TARGET_IMAGE_BYTES) break;
    }
    if (!result || !result.size || result.size > MAX_LOCAL_IMAGE_BYTES) return null;
    return result;
  } finally {
    if (image) image.src = "";
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function prepareWebImageFile(file: File): Promise<string | null> {
  const rawUrl = URL.createObjectURL(file);
  try {
    const compressed = await compressWebImageUri(rawUrl);
    if (compressed) {
      return URL.createObjectURL(compressed);
    }
    if (file.size > 0 && file.size <= WEB_TARGET_IMAGE_BYTES) {
      return URL.createObjectURL(file);
    }
    return null;
  } finally {
    URL.revokeObjectURL(rawUrl);
  }
}

async function encodeImage(uri: string): Promise<PayloadImage> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error("image read failed");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const mediaType = mediaTypeFromBytes(bytes, response.headers.get("content-type"));
  if (Platform.OS === "web") {
    if (mediaType === "image/jpeg" && bytes.byteLength > 0 && bytes.byteLength <= WEB_TARGET_IMAGE_BYTES) {
      return { media_type: "image/jpeg", data: bytesToBase64(bytes) };
    }
    const compressed = await compressWebImageUri(uri);
    if (compressed) {
      const compressedBytes = new Uint8Array(await compressed.arrayBuffer());
      if (compressedBytes.length > 0 && compressedBytes.byteLength <= MAX_LOCAL_IMAGE_BYTES) {
        return { media_type: "image/jpeg", data: bytesToBase64(compressedBytes) };
      }
    }
  }
  if (!bytes.length || bytes.byteLength > MAX_LOCAL_IMAGE_BYTES) throw new Error("image too large");
  if (!mediaType) throw new Error("unsupported image");
  return { media_type: mediaType, data: bytesToBase64(bytes) };
}

function coerceTextList(raw: unknown, limit: number): string[] {
  const chunks: string[] = [];
  if (typeof raw === "string") {
    const lines = raw
      .split(/[\n;]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (lines.length === 1 && lines[0].includes(",")) {
      chunks.push(...lines[0].split(",").map((part) => part.trim()).filter(Boolean));
    } else {
      chunks.push(...lines);
    }
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) chunks.push(item.trim());
    }
  }
  return chunks
    .slice(0, limit)
    .map((item) => item.replace(/^\d+[\.)]\s*/, "").trim())
    .filter(Boolean);
}

function recipeFrom(card: {
  recipe?: { ingredients?: unknown; steps?: unknown };
}): MealRecipe | null {
  const recipe = card.recipe;
  if (!recipe) return null;
  const ingredients = coerceTextList(recipe.ingredients, 8);
  const steps = coerceTextList(recipe.steps, 5);
  if (!ingredients.length || !steps.length) return null;
  return { ingredients, steps };
}

export async function requestReply({
  entry,
  messages,
}: {
  entry: EntryMode;
  messages: ChatMessage[];
}): Promise<ChatReply> {
  const spoken = messages.filter((message) => message.role === "user" || message.role === "assistant");
  const lastUserIndex = spoken.reduce(
    (found, message, index) => (message.role === "user" ? index : found),
    -1,
  );
  const payload = [];
  for (let index = 0; index < spoken.length; index += 1) {
    const message = spoken[index];
    const text =
      message.role === "assistant" && message.meal
        ? `${message.text}\nRecommendation: ${message.meal.title}. ${message.meal.time}. ${message.meal.benefit}`
        : message.text;
    const includeImage =
      message.role === "user" && messageImageUris(message).length > 0 && index === lastUserIndex;
    if (message.role === "user" && !text.trim() && !includeImage) continue;
    if (message.role !== "user" && message.role !== "assistant") continue;
    const item: {
      role: "user" | "assistant";
      content: string;
      images?: PayloadImage[];
    } = {
      role: message.role,
      content: text,
    };
    if (includeImage) {
      const encoded = [];
      for (const uri of messageImageUris(message).slice(0, MAX_CHAT_IMAGES)) {
        encoded.push(await encodeImage(uri));
      }
      if (encoded.length) item.images = encoded;
    }
    payload.push(item);
  }
  const deviceToken = await getDeviceToken();

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${deviceToken}`,
        ...analyticsRequestHeaders(),
      },
      body: JSON.stringify({
        entry,
        messages: payload,
      }),
    });
  } catch (error) {
    diagnose("API request", error);
    throw error;
  }

  const data = (await response.json().catch(() => null)) as {
    error?: unknown;
    limit?: unknown;
    text?: unknown;
    chips?: unknown;
    meal_card?: {
      type?: unknown;
      title?: unknown;
      time?: unknown;
      benefit?: unknown;
      recipe?: { ingredients?: unknown; steps?: unknown };
    } | null;
  } | null;
  if (response.status === 429) {
    const limit = chatLimitFromPayload(data?.limit);
    const serverMessage = typeof data?.error === "string" ? data.error.trim() : "";
    throw new ChatLimitError(
      limit
        ? chatLimitMessage(limit)
        : serverMessage || "Lumo needs a short rest. Please try again in a little while.",
      limit,
    );
  }
  if (!response.ok || !data || typeof data.text !== "string" || !data.text.trim()) {
    diagnose("API request", new Error(`HTTP ${response.status}`));
    throw new Error("chat failed");
  }
  const chips = Array.isArray(data.chips)
    ? data.chips
        .filter((chip): chip is string => typeof chip === "string" && Boolean(chip.trim()))
        .map((chip) => chip.trim())
        .slice(0, 4)
    : [];
  const card = data.meal_card;
  const mealType = card?.type;
  const recipe = card ? recipeFrom(card) : null;
  const meal: MealCard | null =
    card &&
    (mealType === "improvement" || mealType === "complete_meal") &&
    typeof card.title === "string" &&
    card.title.trim() &&
    typeof card.time === "string" &&
    card.time.trim() &&
    typeof card.benefit === "string" &&
    card.benefit.trim()
      ? {
          type: mealType,
          title: card.title.trim(),
          time: card.time.trim(),
          benefit: card.benefit.trim(),
          ...(recipe ? { recipe } : {}),
        }
      : null;
  return { text: data.text.trim(), chips, meal };
}
