import * as SecureStore from "expo-secure-store";

export const WELCOME_COMPLETE_KEY = "lumo.welcomeComplete";

const COMPLETE = "1";

type WelcomeStore = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  deleteItem: (key: string) => Promise<void>;
};

const memory = new Map<string, string>();

function localStore(): WelcomeStore {
  const storage = typeof localStorage === "undefined" ? null : localStorage;
  return {
    async getItem(key) {
      if (storage) return storage.getItem(key);
      return memory.get(key) ?? null;
    },
    async setItem(key, value) {
      if (storage) storage.setItem(key, value);
      else memory.set(key, value);
    },
    async deleteItem(key) {
      if (storage) storage.removeItem(key);
      else memory.delete(key);
    },
  };
}

async function welcomeStore(): Promise<WelcomeStore> {
  try {
    if (await SecureStore.isAvailableAsync()) {
      return {
        getItem: (key) => SecureStore.getItemAsync(key),
        setItem: (key, value) => SecureStore.setItemAsync(key, value),
        deleteItem: (key) => SecureStore.deleteItemAsync(key),
      };
    }
  } catch {
    // SecureStore is unavailable. Keep this flag in local storage instead.
  }
  return localStore();
}

export async function readWelcomeComplete(): Promise<boolean> {
  try {
    const storage = await welcomeStore();
    return (await storage.getItem(WELCOME_COMPLETE_KEY)) === COMPLETE;
  } catch {
    return false;
  }
}

export async function writeWelcomeComplete(): Promise<void> {
  const storage = await welcomeStore();
  await storage.setItem(WELCOME_COMPLETE_KEY, COMPLETE);
}

export async function clearWelcomeComplete(): Promise<void> {
  const storage = await welcomeStore();
  try {
    await storage.deleteItem(WELCOME_COMPLETE_KEY);
  } catch {
    // Some Expo Go sessions reject delete. Overwrite the flag instead.
  }
  await storage.setItem(WELCOME_COMPLETE_KEY, "0");
}
