import { useEffect, useRef, useState } from "react";
import { BlurView } from "expo-blur";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radius, space } from "../theme";
import { bindWebGlass, webGlassColors, webGlassStyle } from "../webGlass";

const DRAWER_BLUR = 10;
const DRAWER_MS = 280;
const DRAWER_EASE = Easing.out(Easing.cubic);
const HIDDEN_FALLBACK = 480;
const NATIVE_DRIVER = Platform.OS !== "web";

type NewChatDrawerProps = {
  visible: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

function DrawerSurface() {
  return (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          pointerEvents="none"
          tint="light"
          intensity={DRAWER_BLUR}
          style={styles.surface}
        />
      ) : null}
      <View
        pointerEvents="none"
        ref={(node) => bindWebGlass(node, DRAWER_BLUR)}
        style={[styles.surface, styles.surfaceFill, webGlassStyle(DRAWER_BLUR, webGlassColors.menu)]}
      />
    </>
  );
}

export default function NewChatDrawer({ visible, onCancel, onConfirm }: NewChatDrawerProps) {
  const insets = useSafeAreaInsets();
  const confirming = useRef(false);
  const alive = useRef(true);
  const active = useRef(false);
  const didOpen = useRef(false);
  const heightRef = useRef(0);
  const reduceMotion = useRef(false);
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const scrimOpacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(HIDDEN_FALLBACK)).current;
  const [mounted, setMounted] = useState(visible);

  function run(open: boolean) {
    const hidden = heightRef.current || HIDDEN_FALLBACK;
    animation.current?.stop();
    const duration = reduceMotion.current ? 0 : DRAWER_MS;
    const next = Animated.parallel([
      Animated.timing(scrimOpacity, {
        toValue: open ? 1 : 0,
        duration,
        easing: DRAWER_EASE,
        useNativeDriver: NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: open ? 0 : hidden,
        duration,
        easing: DRAWER_EASE,
        useNativeDriver: NATIVE_DRIVER,
      }),
    ]);
    animation.current = next;
    next.start(({ finished }) => {
      if (animation.current === next) animation.current = null;
      if (!open && finished && alive.current) {
        active.current = false;
        setMounted(false);
      }
    });
  }

  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotion.current = enabled;
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      reduceMotion.current = enabled;
    });
    return () => {
      alive.current = false;
      animation.current?.stop();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible) confirming.current = false;
  }, [visible]);

  useEffect(() => {
    if (visible) {
      scrimOpacity.setValue(0);
      translateY.setValue(heightRef.current || HIDDEN_FALLBACK);
      active.current = true;
      if (mounted && heightRef.current > 0) {
        didOpen.current = true;
        run(true);
      } else {
        didOpen.current = false;
      }
      setMounted(true);
      return;
    }
    if (!active.current) return;
    if (!didOpen.current) {
      active.current = false;
      setMounted(false);
      return;
    }
    run(false);
  }, [visible, scrimOpacity, translateY]);

  function onSheetLayout(event: LayoutChangeEvent) {
    const height = event.nativeEvent.layout.height;
    if (height <= 0) return;
    heightRef.current = height;
    if (!visible || didOpen.current) return;
    didOpen.current = true;
    translateY.setValue(height);
    scrimOpacity.setValue(0);
    run(true);
  }

  function confirm() {
    if (confirming.current) return;
    confirming.current = true;
    onConfirm();
  }

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.root}>
        <Animated.View pointerEvents="none" style={[styles.scrim, { opacity: scrimOpacity }]} />
        <Pressable
          accessibilityLabel="Cancel new chat"
          onPress={onCancel}
          style={styles.scrimTarget}
        />
        <Animated.View
          onLayout={onSheetLayout}
          style={[styles.sheet, { transform: [{ translateY }] }]}
        >
          <DrawerSurface />
          <View style={[styles.content, { paddingBottom: space[12] + insets.bottom }]}>
            <View style={styles.copy}>
              <Text style={styles.title}>Start a new chat?</Text>
              <Text style={styles.body}>
                Your current conversation won’t be saved,{"\n"}
                but Lumo will remember your food preferences.
              </Text>
            </View>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={onCancel}
                style={({ pressed }) => [
                  styles.button,
                  styles.cancelButton,
                  pressed && styles.cancelPressed,
                ]}
              >
                <Text style={styles.cancelLabel}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Start new chat"
                onPress={confirm}
                style={({ pressed }) => [
                  styles.button,
                  styles.confirmButton,
                  pressed && styles.confirmPressed,
                ]}
              >
                <Text style={styles.confirmLabel}>New chat</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  scrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  scrimTarget: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 8,
  },
  surface: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  surfaceFill: {
    backgroundColor: webGlassColors.menu,
  },
  content: {
    gap: space[12],
    paddingHorizontal: space[16],
    paddingTop: space[16],
  },
  copy: {
    gap: space[8],
  },
  title: {
    color: colors.contentPrimary,
    fontFamily: fonts.nunitoMedium,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
  },
  body: {
    color: colors.contentSecondary,
    fontFamily: fonts.nunito,
    fontSize: 16,
    lineHeight: 24,
  },
  actions: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: space[8],
    paddingVertical: space[4],
  },
  button: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: space[12],
    paddingHorizontal: space[16],
    borderRadius: radius.md,
  },
  cancelButton: {
    borderWidth: 1,
    borderColor: colors.borderButton,
    backgroundColor: "transparent",
  },
  cancelPressed: {
    backgroundColor: colors.buttonDisabled,
  },
  cancelLabel: {
    color: colors.contentPrimary,
    fontFamily: fonts.nunitoMedium,
    fontSize: 16,
    lineHeight: 24,
  },
  confirmButton: {
    backgroundColor: colors.buttonPrimary,
  },
  confirmPressed: {
    backgroundColor: colors.buttonPressed,
  },
  confirmLabel: {
    color: colors.buttonText,
    fontFamily: fonts.nunitoMedium,
    fontSize: 16,
    lineHeight: 24,
  },
});
