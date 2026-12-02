import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

export const DEVICE_TOKEN_KEY = "lumo.deviceToken";
export const DEVICE_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export type DeviceTokenStore = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export function isDeviceToken(value: string): boolean {
  return DEVICE_TOKEN_PATTERN.test(value);
}

function diagnose(stage: string, error: unknown) {
  if (typeof __DEV__ === "undefined" || !__DEV__) return;
  const message = error instanceof Error ? error.message : "unknown error";
  console.warn(`[lumo] ${stage} failed: ${message}`);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function generateDeviceToken(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(32);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 32) {
    throw new Error("secure random is unavailable");
  }
  return bytesToHex(bytes);
}

function secureStore(): DeviceTokenStore {
  return {
    getItem: (key) => SecureStore.getItemAsync(key),
    setItem: (key, value) => SecureStore.setItemAsync(key, value),
  };
}

function browserStore(): DeviceTokenStore {
  let storage: Storage;
  try {
    if (typeof localStorage === "undefined") {
      throw new Error("secure storage is unavailable");
    }
    storage = localStorage;
  } catch (error) {
    diagnose("device token storage", error);
    throw error;
  }
  return {
    async getItem(key) {
      return storage.getItem(key);
    },
    async setItem(key, value) {
      storage.setItem(key, value);
      if (storage.getItem(key) !== value) {
        throw new Error("device token storage failed");
      }
    },
  };
}

async function defaultStore(): Promise<DeviceTokenStore> {
  try {
    if (await SecureStore.isAvailableAsync()) {
      return secureStore();
    }
  } catch (error) {
    diagnose("SecureStore initialization", error);
    throw error;
  }
  return browserStore();
}

export async function getDeviceToken(store?: DeviceTokenStore): Promise<string> {
  const storage = store ?? (await defaultStore());
  try {
    const existing = await storage.getItem(DEVICE_TOKEN_KEY);
    if (existing && isDeviceToken(existing)) return existing;
    const token = await generateDeviceToken();
    await storage.setItem(DEVICE_TOKEN_KEY, token);
    return token;
  } catch (error) {
    diagnose("device token generation", error);
    throw error;
  }
}
