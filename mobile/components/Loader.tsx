import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

const DOT_COUNT = 3;
const LOOP_MS = 1200;
const STAGGER_MS = 150;
const EASE = Easing.bezier(0.42, 0, 0.58, 1);
const GRADIENT =
  "radial-gradient(circle at 30% 25%, #FFDF9E 0%, #F6A34E 48%, #ED6C00 100%)";

function useReduceMotion() {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {
        if (mounted) setReduceMotion(false);
      });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
}

export default function Loader() {
  const reduceMotion = useReduceMotion();
  const progresses = useRef(Array.from({ length: DOT_COUNT }, () => new Animated.Value(0))).current;

  useEffect(() => {
    if (reduceMotion !== false) {
      progresses.forEach((progress) => progress.stopAnimation());
      return undefined;
    }

    progresses.forEach((progress) => progress.setValue(0));

    const animations = progresses.map((progress) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: 1,
            duration: LOOP_MS / 2,
            easing: EASE,
            useNativeDriver: true,
          }),
          Animated.timing(progress, {
            toValue: 0,
            duration: LOOP_MS / 2,
            easing: EASE,
            useNativeDriver: true,
          }),
        ]),
      ),
    );

    const timers = animations.map((animation, index) => {
      if (index === 0) {
        animation.start();
        return undefined;
      }
      return setTimeout(() => animation.start(), index * STAGGER_MS);
    });

    return () => {
      timers.forEach((timer) => {
        if (timer !== undefined) clearTimeout(timer);
      });
      animations.forEach((animation) => animation.stop());
      progresses.forEach((progress) => progress.stopAnimation());
    };
  }, [progresses, reduceMotion]);

  return (
    <View style={styles.row} accessibilityElementsHidden>
      {progresses.map((progress, index) => (
        <Animated.View
          key={index}
          style={[
            styles.dot,
            reduceMotion !== false
              ? styles.dotStill
              : {
                  opacity: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.55, 1],
                  }),
                  transform: [
                    {
                      scale: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.8, 1.15],
                      }),
                    },
                  ],
                },
          ]}
        >
          <View style={styles.fill} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  dot: {
    width: 8,
    height: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  fill: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundImage: GRADIENT,
  },
  dotStill: {
    opacity: 1,
    transform: [{ scale: 1 }],
  },
});
