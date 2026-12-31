import { useLayoutEffect, useRef } from "react";
import { reducedMotion, durationMs } from "./Motion.web";

export function ChangingValue({ value }: { value: string }) {
  const previous = useRef(value);
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    const node = element.current;
    if (!node?.animate || document.hidden || reducedMotion()) return;
    const styles = getComputedStyle(node);
    const animation = node.animate(
      [
        { opacity: 0.35, transform: "translateY(3px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      {
        duration: durationMs(styles.getPropertyValue("--co-micro")),
        easing: styles.getPropertyValue("--co-ease").trim() || "ease-out",
      },
    );
    return () => animation.cancel();
  }, [value]);
  return (
    <span ref={element} style={{ display: "inline-block" }}>
      {value}
    </span>
  );
}
