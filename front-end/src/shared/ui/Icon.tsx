import { memo, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import Svg, { Path } from "react-native-svg";
import { iconParts, type IconHandle, type IconProps } from "./animateIcons";

export type { IconName } from "./animateIcons";

// A single preference observer for all native icons. Avoid a native bridge call per list row.
const players = new Set<IconHandle>();
let reduce = true;
let listener: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
function subscribe(player: IconHandle) {
  players.add(player);
  if (!listener && AccessibilityInfo?.isReduceMotionEnabled) {
    const change = (enabled: boolean) => {
      reduce = enabled;
      if (reduce) players.forEach((icon) => icon.stopAnimation());
    };
    const current = AccessibilityInfo.addEventListener("reduceMotionChanged", change);
    listener = current;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current === listener) change(enabled);
    });
  }
  return () => {
    player.stopAnimation();
    players.delete(player);
    if (players.size === 0) {
      listener?.remove();
      listener = undefined;
      reduce = true;
    }
  };
}

export const Icon = memo(function Icon({
  name,
  size = 20,
  color = "#183630",
  active = false,
  strokeWidth = active ? 2.3 : 2,
  duration = 1,
  label,
  ref,
}: IconProps) {
  const progress = useMemo(() => new Animated.Value(0), []);
  const press = useRef(false);
  const previous = useRef(name);
  const parts = iconParts(name);
  const motion = parts.find(([, variant]) => variant)?.[1];
  const handle = useMemo<IconHandle>(() => {
    let animation: Animated.CompositeAnimation | undefined;
    const stopAnimation = () => {
      animation?.stop();
      progress.setValue(0);
    };
    return {
      startAnimation() {
        if (reduce || duration <= 0) return;
        stopAnimation();
        animation = Animated.timing(progress, {
          toValue: 1,
          duration: (active ? 300 : 205) * duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
          isInteraction: false,
        });
        animation.start();
      },
      stopAnimation,
    };
  }, [progress, duration, active]);
  useImperativeHandle(ref, () => handle, [handle]);
  useEffect(() => subscribe(handle), [handle]);
  useEffect(() => {
    if (active || previous.current !== name) handle.startAnimation();
    previous.current = name;
  }, [handle, active, name]);

  // Animate the wrapper as a unit on the UI thread. Leave gesture ownership with the
  // surrounding Pressable or ScrollView, including accessibility activation.
  const dx = motion === "left" ? -2 : motion === "right" ? 2 : 0;
  const dy = motion === "down" ? 2 : motion === "up" ? -2 : 0;
  const tilt = motion === "ring" || motion === "lean" || motion === "lid" ? -10 : 0;
  const inputRange = [0, 0.38, 0.74, 1];
  return (
    <Animated.View
      accessible={!!label}
      accessibilityRole={label ? "image" : undefined}
      accessibilityLabel={label}
      onTouchStart={() => (press.current = true)}
      onTouchMove={() => (press.current = false)}
      onTouchCancel={() => (press.current = false)}
      onTouchEnd={() => {
        if (press.current) handle.startAnimation();
        press.current = false;
      }}
      style={{
        width: size,
        height: size,
        transform: [
          { translateX: progress.interpolate({ inputRange, outputRange: [0, dx, -dx / 4, 0] }) },
          { translateY: progress.interpolate({ inputRange, outputRange: [0, dy, -dy / 4, 0] }) },
          {
            rotate: progress.interpolate({
              inputRange,
              outputRange: ["0deg", tilt + "deg", -tilt / 2 + "deg", "0deg"],
            }),
          },
          { scale: progress.interpolate({ inputRange, outputRange: [1, 0.85, 1.06, 1] }) },
        ],
      }}
    >
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        stroke={color}
        strokeWidth={strokeWidth}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {parts.map(([d], i) => (
          <Path key={i} d={d} />
        ))}
      </Svg>
    </Animated.View>
  );
});
