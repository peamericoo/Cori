// Screen tests exercise the same SVG tree as the native app, without a native driver.
export const Animated = {
  View: "AnimatedView",
  Value: class {
    setValue() {}
    interpolate({ outputRange }: { outputRange: unknown[] }) {
      return outputRange[0];
    }
  },
};
