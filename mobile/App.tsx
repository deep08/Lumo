import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import BrandBackdrop from "./components/BrandBackdrop";
import { track } from "./conversation/analytics";
import {
  clientFailureReason,
  mealHasRecipe,
  mealTypeName,
  messageSentProperties,
  newChatProperties,
  requestIncludedPhoto,
  responseReceivedProperties,
} from "./conversation/analyticsEvents";
import { ChatLimitError, ERROR_TEXT, requestReply } from "./conversation/api";
import { chatLimitMessage, type ChatLimitDetails } from "./conversation/rateLimit";
import { currentPathIsPrivacy, isPrivacyPath } from "./privacyPath";
import ConversationScreen from "./screens/ConversationScreen";
import FirstWelcomeScreen from "./screens/FirstWelcomeScreen";
import PrivacyScreen from "./screens/PrivacyScreen";
import SplashScreen from "./screens/SplashScreen";
import WelcomeScreen from "./screens/WelcomeScreen";
import { colors, fonts } from "./theme";
import { ChatMessage, ConversationState, EntryMode, MAX_CHAT_IMAGES, messageImageUris } from "./types";
import { readWelcomeComplete, writeWelcomeComplete } from "./welcomeCompletion";

const SPLASH_MS = 1600;

type AppView = "splash" | "firstWelcome" | "welcome" | "conversation" | "privacy";
type PrivacyOrigin = "onboarding" | "direct";

function openedPrivacyDirectly() {
  return Platform.OS === "web" && currentPathIsPrivacy();
}

function screenAfterSplash(welcomeComplete: boolean): AppView {
  return welcomeComplete ? "welcome" : "firstWelcome";
}

let sequence = 0;

function nextId() {
  sequence += 1;
  const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (randomUUID) return randomUUID();
  return `m${Date.now().toString(36)}-${sequence}`;
}

function assertUniqueMessageIds(messages: ChatMessage[]) {
  if (!__DEV__) return;
  const seen = new Set<string>();
  for (const message of messages) {
    if (seen.has(message.id)) {
      console.warn(`Duplicate chat message id: ${message.id}`);
      return;
    }
    seen.add(message.id);
  }
}

function userMessage(text: string, images?: string[] | string | null): ChatMessage {
  const message: ChatMessage = { id: nextId(), role: "user", text };
  const uris = (Array.isArray(images) ? images : images ? [images] : [])
    .filter(Boolean)
    .slice(0, MAX_CHAT_IMAGES);
  if (uris.length) {
    message.images = uris;
    message.image = uris[0];
  }
  return message;
}

function assistantMessage(text: string, chips: string[] = [], meal?: ChatMessage["meal"]): ChatMessage {
  const message: ChatMessage = { id: nextId(), role: "assistant", text };
  if (chips.length) message.chips = chips;
  if (meal) message.meal = meal;
  return message;
}

function statusMessage(): ChatMessage {
  return { id: nextId(), role: "status", text: "" };
}

function spokenMessages(messages: ChatMessage[]) {
  return messages.filter((message) => message.role === "user" || message.role === "assistant");
}

function toggleRecipe(state: ConversationState, messageId: string): ConversationState {
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.id === messageId ? { ...message, recipeOpen: !message.recipeOpen } : message,
    ),
  };
}

function latestMealType(messages: ChatMessage[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const mealType = mealTypeName(messages[index].meal?.type);
    if (mealType) return mealType;
  }
  return null;
}

function withChipSelected(messages: ChatMessage[], label: string) {
  let marked = false;
  return [...messages]
    .reverse()
    .map((message) => {
      if (!marked && message.chips && !message.chipSelected) {
        marked = true;
        return { ...message, chipSelected: label };
      }
      return message;
    })
    .reverse();
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.wordmark]: require("./assets/fonts/Lora-Bold.ttf"),
  });
  useFonts({
    [fonts.loraSemiBold]: require("./assets/fonts/Lora-SemiBold.ttf"),
    [fonts.nunito]: require("./assets/fonts/NunitoSans-Regular.ttf"),
    [fonts.nunitoMedium]: require("./assets/fonts/NunitoSans-Medium.ttf"),
  });
  const [view, setView] = useState<AppView>(openedPrivacyDirectly() ? "privacy" : "splash");
  const [welcomeComplete, setWelcomeComplete] = useState<boolean | null>(null);
  const privacyOriginRef = useRef<PrivacyOrigin>("direct");
  const welcomeCompleteRef = useRef(welcomeComplete);
  welcomeCompleteRef.current = welcomeComplete;
  const finishingWelcome = useRef(false);
  const sessionTracked = useRef(false);
  const [conversation, setConversation] = useState<ConversationState>({
    phase: "ready",
    entry: null,
    messages: [],
  });
  const [draft, setDraft] = useState("");
  const conversationRef = useRef(conversation);
  const requestRef = useRef(0);
  const submittingRef = useRef(false);
  const rateLimitRef = useRef<{ until: number; limit: ChatLimitDetails } | null>(null);
  conversationRef.current = conversation;

  function activeRateLimit(now = Date.now()) {
    const current = rateLimitRef.current;
    if (!current) return null;
    if (now >= current.until) {
      rateLimitRef.current = null;
      return null;
    }
    return current;
  }

  function rememberRateLimit(limit: ChatLimitDetails) {
    const seconds = Math.max(1, Math.ceil(limit.retryAfterSeconds));
    rateLimitRef.current = {
      until: Date.now() + seconds * 1000,
      limit: { ...limit, retryAfterSeconds: seconds },
    };
  }

  function showRateLimit(active: { until: number; limit: ChatLimitDetails }) {
    if (conversationRef.current.phase === "loading") return;
    const remaining = Math.max(1, Math.ceil((active.until - Date.now()) / 1000));
    const text = chatLimitMessage({ ...active.limit, retryAfterSeconds: remaining });
    const current = conversationRef.current;
    const last = current.messages[current.messages.length - 1];
    const messages = last?.limitNotice
      ? current.messages.map((message, index) =>
          index === current.messages.length - 1 ? { ...message, text } : message,
        )
      : [...current.messages, { ...assistantMessage(text), limitNotice: true }];
    commitConversation({ phase: "ready", entry: current.entry, messages });
    setView("conversation");
  }

  function beginSubmit() {
    if (submittingRef.current || conversationRef.current.phase === "loading") return false;
    submittingRef.current = true;
    return true;
  }

  function finishSubmit(requestId: number) {
    if (requestRef.current !== requestId) return;
    submittingRef.current = false;
  }

  function commitConversation(next: ConversationState) {
    assertUniqueMessageIds(next.messages);
    conversationRef.current = next;
    setConversation(next);
  }

  useEffect(() => {
    let active = true;
    readWelcomeComplete().then((complete) => {
      if (active) setWelcomeComplete(complete);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (welcomeComplete === null) return undefined;
    const destination = screenAfterSplash(welcomeComplete);
    const fallback = setTimeout(() => {
      setView((current) => (current === "splash" ? destination : current));
    }, 4000);
    return () => clearTimeout(fallback);
  }, [welcomeComplete]);

  useEffect(() => {
    if (welcomeComplete === null) return undefined;
    if (!fontsLoaded && !fontError) return undefined;
    const destination = screenAfterSplash(welcomeComplete);
    const timer = setTimeout(() => {
      setView((current) => (current === "splash" ? destination : current));
    }, SPLASH_MS);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError, welcomeComplete]);

  useEffect(() => {
    if (view === "splash") return;
    if (sessionTracked.current) return;
    sessionTracked.current = true;
    track("session_started");
  }, [view]);

  useEffect(() => {
    if (Platform.OS !== "web") return undefined;
    document.title = view === "privacy" ? "Privacy notice · LumoStep" : "Lumo";
  }, [view]);

  useEffect(() => {
    if (Platform.OS !== "web") return undefined;
    function onPopState() {
      const onPrivacy = isPrivacyPath(window.location.pathname);
      if (onPrivacy) {
        privacyOriginRef.current = "direct";
        setView("privacy");
        return;
      }
      setView((current) => {
        if (current !== "privacy") return current;
        const fromOnboarding = privacyOriginRef.current === "onboarding";
        privacyOriginRef.current = "direct";
        return fromOnboarding ? "firstWelcome" : screenAfterSplash(welcomeCompleteRef.current === true);
      });
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function openPrivacyNotice() {
    privacyOriginRef.current = "onboarding";
    if (Platform.OS === "web") {
      window.history.pushState({ screen: "privacy" }, "", "/privacy");
    }
    setView("privacy");
  }

  function closePrivacy() {
    const fromOnboarding = privacyOriginRef.current === "onboarding";
    if (fromOnboarding && Platform.OS === "web") {
      window.history.back();
      return;
    }
    privacyOriginRef.current = "direct";
    if (Platform.OS === "web") {
      window.history.replaceState({}, "", "/");
    }
    setView(fromOnboarding ? "firstWelcome" : screenAfterSplash(welcomeCompleteRef.current === true));
  }

  function finishFirstWelcome() {
    if (finishingWelcome.current) return;
    finishingWelcome.current = true;
    writeWelcomeComplete()
      .then(() => setWelcomeComplete(true))
      .catch(() => undefined)
      .finally(() => {
        finishingWelcome.current = false;
        setView((current) => (current === "firstWelcome" ? "welcome" : current));
      });
  }

  function ask(entry: EntryMode, messages: ChatMessage[]) {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    submittingRef.current = true;
    const startedAt = Date.now();
    const hasPhoto = requestIncludedPhoto(
      messages.map((message) => ({
        role: message.role,
        imageCount: messageImageUris(message).length,
      })),
    );
    const loading: ConversationState = {
      phase: "loading",
      entry,
      messages: [...messages, statusMessage()],
    };
    commitConversation(loading);
    requestReply({ entry, messages })
      .then((reply) => {
        if (requestRef.current !== requestId) return;
        const mealType = mealTypeName(reply.meal?.type);
        track(
          "ai_response_received",
          responseReceivedProperties(startedAt, Date.now(), hasPhoto, Boolean(mealType)),
        );
        if (reply.meal && mealType) {
          track("meal_recommendation_displayed", {
            meal_type: mealType,
            has_recipe: mealHasRecipe(reply.meal),
          });
        }
        commitConversation({
          phase: "ready",
          entry,
          messages: [...messages, assistantMessage(reply.text, reply.chips, reply.meal ?? undefined)],
        });
      })
      .catch((error: unknown) => {
        if (error instanceof ChatLimitError && error.limit) rememberRateLimit(error.limit);
        if (requestRef.current !== requestId) return;
        track("ai_response_failed", { source: "client", reason: clientFailureReason(error) });
        const limited = error instanceof ChatLimitError;
        const text = limited ? error.message : ERROR_TEXT;
        const notice = assistantMessage(text);
        if (limited) notice.limitNotice = true;
        commitConversation({
          phase: "ready",
          entry,
          messages: [...messages, notice],
        });
      })
      .finally(() => {
        finishSubmit(requestId);
      });
  }

  function sendMessage(text: string, imageUris: string[] = [], source: "text" | "shortcut" = "text") {
    const trimmed = text.trim();
    const images = imageUris.filter(Boolean).slice(0, MAX_CHAT_IMAGES);
    const current = conversationRef.current;
    if (!trimmed && !images.length) return false;
    const blocked = activeRateLimit();
    if (blocked) {
      showRateLimit(blocked);
      return false;
    }
    if (!beginSubmit()) return false;
    track(
      "message_sent",
      messageSentProperties({
        input: source,
        hasPhoto: images.length > 0,
        photoCount: images.length,
        textLength: trimmed.length,
        fromWelcome: view === "welcome",
      }),
    );
    setDraft("");
    setView("conversation");
    const nextUser = userMessage(trimmed, images);
    const history =
      view === "welcome" ? [nextUser] : [...spokenMessages(current.messages), nextUser];
    ask(view === "welcome" ? null : current.entry, history);
    return true;
  }

  function chooseChip(label: string) {
    const blocked = activeRateLimit();
    if (blocked) {
      showRateLimit(blocked);
      return;
    }
    const current = conversationRef.current;
    const trimmed = label.trim();
    if (!trimmed) return;
    if (!beginSubmit()) return;
    track(
      "message_sent",
      messageSentProperties({
        input: "chip",
        hasPhoto: false,
        photoCount: 0,
        textLength: trimmed.length,
        fromWelcome: false,
        chipLabel: trimmed,
      }),
    );
    const messages = withChipSelected(spokenMessages(current.messages), trimmed);
    ask(current.entry, [...messages, userMessage(trimmed)]);
  }

  function changeMeal() {
    const blocked = activeRateLimit();
    if (blocked) {
      showRateLimit(blocked);
      return;
    }
    const current = conversationRef.current;
    const messages = spokenMessages(current.messages);
    if (!messages.some((message) => message.meal)) return;
    if (!beginSubmit()) return;
    const mealType = latestMealType(messages);
    if (mealType) track("change_meal_clicked", { meal_type: mealType });
    track(
      "message_sent",
      messageSentProperties({
        input: "change_meal",
        hasPhoto: false,
        photoCount: 0,
        textLength: "Change meal".length,
        fromWelcome: false,
      }),
    );
    ask(current.entry, [...messages, userMessage("Change meal")]);
  }

  function toggleMessageRecipe(messageId: string) {
    const current = conversationRef.current;
    const message = current.messages.find((item) => item.id === messageId);
    const mealType = mealTypeName(message?.meal?.type);
    if (message && mealType && !message.recipeOpen) {
      track("recipe_opened", { meal_type: mealType });
    }
    commitConversation(toggleRecipe(current, messageId));
  }

  function shareRecommendation(messageId: string) {
    const message = conversationRef.current.messages.find((item) => item.id === messageId);
    const mealType = mealTypeName(message?.meal?.type);
    if (!mealType) return;
    track("share_clicked", { meal_type: mealType });
  }

  function startNewChat() {
    const turns = spokenMessages(conversationRef.current.messages).length;
    track("new_chat_started", newChatProperties(turns));
    requestRef.current += 1;
    submittingRef.current = false;
    setDraft("");
    commitConversation({
      phase: "ready",
      entry: null,
      messages: [],
    });
    setView("welcome");
  }

  return (
    <SafeAreaProvider>
      <View style={[styles.screen, view === "welcome" && styles.welcomeRoot]}>
        {view === "welcome" ? (
          <View pointerEvents="none" style={styles.welcomeBackdrop}>
            <BrandBackdrop pinned />
          </View>
        ) : null}
        <StatusBar style="dark" hidden={false} verticalBarBehaviorIOS="disabled" />
        <KeyboardAvoidingView
          style={[styles.screen, view === "welcome" && styles.welcomeKeyboard]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          enabled={view !== "welcome"}
        >
          {view === "splash" ? (
            fontsLoaded || fontError ? <SplashScreen /> : <View style={styles.screen} />
          ) : view === "firstWelcome" ? (
            <FirstWelcomeScreen onGetStarted={finishFirstWelcome} onOpenPrivacy={openPrivacyNotice} />
          ) : view === "privacy" ? (
            <PrivacyScreen onBack={closePrivacy} />
          ) : view === "welcome" ? (
            <WelcomeScreen
              draft={draft}
              onDraftChange={setDraft}
              onSend={sendMessage}
            />
          ) : (
            <ConversationScreen
              messages={conversation.messages}
              phase={conversation.phase}
              draft={draft}
              onDraftChange={setDraft}
              onSend={sendMessage}
              onChip={chooseChip}
              onChangeMeal={changeMeal}
              onShareMeal={shareRecommendation}
              onToggleRecipe={toggleMessageRecipe}
              onBack={() => setView("welcome")}
              onNewChat={startNewChat}
            />
          )}
        </KeyboardAvoidingView>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceBase,
  },
  welcomeRoot: {
    backgroundColor: "transparent",
  },
  welcomeBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  welcomeKeyboard: {
    backgroundColor: "transparent",
  },
});
