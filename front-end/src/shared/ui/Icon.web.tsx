import { durationMs } from "./MotionTiming.web";
import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { iconParts, type IconHandle, type IconProps, type Motion } from "./animateIcons";

// Subset of AnimateIcons' variants adapted to Web Animations. The controls follow
// vanilla/src/icon.ts and stay independent of the button's action or gesture handling.
const variants: Record<Motion, PropertyIndexedKeyframes> = {
  adjust: { translate: ["0 0", "2px -1px", "-2px 1px", "0 0"] },
  clock: { rotate: ["0deg", "360deg"] },
  down: { translate: ["0 0", "0 2.5px", "0 -.625px", "0 0"] },
  downRight: { translate: ["0 0", "1px 1.5px", "0 0"] },
  draw: { strokeDasharray: ["1 1", "1 1"], strokeDashoffset: [1, 0], opacity: [0.35, 1] },
  flip: { scale: ["1 1", ".35 1", "1 1"] },
  grow: { scale: ["1 1", "1 .48", "1 1.04", "1 1"] },
  half: { rotate: ["0deg", "180deg"], scale: [1, 0.92, 1] },
  home: { scale: [1, 0.8, 1.06, 1] },
  lean: { rotate: ["0deg", "-8deg", "5deg", "-2deg", "0deg"] },
  left: { translate: ["0 0", "-2.5px 0", ".625px 0", "0 0"] },
  lid: { rotate: ["0deg", "-9deg", "1.5deg", "0deg"] },
  pulse: { scale: [1, 1.15, 0.96, 1] },
  right: { translate: ["0 0", "2.5px 0", "-.625px 0", "0 0"] },
  ring: { rotate: ["0deg", "-12deg", "10.2deg", "-6deg", "3deg", "0deg"] },
  spin: { rotate: ["0deg", "90deg"], scale: [1, 1.12, 1] },
  turn: { rotate: ["0deg", "30deg", "-6deg", "0deg"] },
  up: { translate: ["0 0", "0 -2.5px", "0 .625px", "0 0"] },
  upRight: { translate: ["0 0", "1px -1.5px", "0 0"] },
};

const controls = "button,a,summary,label,[role=button],[role=tab],[role=option],[role=menuitem]";
export const Icon = memo(function Icon({
  name,
  size = 20,
  color = "currentColor",
  active = false,
  strokeWidth = active ? 2.3 : 2,
  duration = 1,
  label,
  ref,
}: IconProps) {
  const node = useRef<SVGSVGElement>(null);
  const parts = iconParts(name);
  const handle = useMemo<IconHandle>(() => {
    const playing = new Set<Animation>();
    let preference: MediaQueryList | undefined;
    function release() {
      preference?.removeEventListener?.("change", stopAnimation);
      preference = undefined;
    }
    function stopAnimation() {
      playing.forEach((animation) => animation.cancel());
      playing.clear();
      release();
    }
    function startAnimation() {
      const svg = node.current;
      const media =
        typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
      if (
        !svg?.animate ||
        duration <= 0 ||
        document.hidden ||
        !media ||
        media.matches ||
        svg.closest(":disabled,[aria-disabled=true],[inert]") ||
        !svg.getClientRects().length
      )
        return;
      stopAnimation();
      preference = media;
      preference.addEventListener?.("change", stopAnimation);
      const style = typeof getComputedStyle === "function" ? getComputedStyle(svg) : undefined;
      const timing = style?.getPropertyValue(active ? "--co-icon-active" : "--co-icon");
      const length = (timing ? durationMs(timing) : active ? 300 : 205) * duration;
      const easing = style?.getPropertyValue("--co-ease").trim() || "ease-out";
      let delay = 0;
      parts.forEach(([, motion], index) => {
        if (!motion) return;
        const play = svg.children[index].animate(variants[motion], {
          duration: length - delay,
          delay,
          easing,
        });
        playing.add(play);
        play.onfinish = play.oncancel = () => {
          playing.delete(play);
          if (!playing.size) release();
        };
        delay += length * 0.09;
      });
    }
    return { startAnimation, stopAnimation };
  }, [active, duration, parts]);
  useImperativeHandle(ref, () => handle, [handle]);
  const previous = useRef(name);
  useLayoutEffect(() => {
    const svg = node.current!;
    const host = svg.closest(controls) ?? svg;
    const enter = (event: Event) => {
      if ((event as PointerEvent).pointerType === "mouse") handle.startAnimation();
    };
    const focus = () => {
      if (host.matches(":focus-visible")) handle.startAnimation();
    };
    // The browser suppresses click on a cancelled pan. Never synthesize a touch action.
    host.addEventListener("pointerenter", enter);
    host.addEventListener("focusin", focus);
    host.addEventListener("click", handle.startAnimation, true);
    if (active || previous.current !== name) handle.startAnimation();
    previous.current = name;
    return () => {
      host.removeEventListener("pointerenter", enter);
      host.removeEventListener("focusin", focus);
      host.removeEventListener("click", handle.startAnimation, true);
      handle.stopAnimation();
    };
  }, [active, handle, name]);

  return (
    <span
      className="co-icon"
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        ref={node}
        viewBox="0 0 24 24"
        width={size}
        height={size}
        stroke={color}
        strokeWidth={strokeWidth}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ overflow: "visible" }}
      >
        {parts.map(([d, motion, origin], index) => (
          <path
            key={index}
            d={d}
            pathLength={motion === "draw" ? 1 : undefined}
            style={
              origin === "local"
                ? { transformBox: "fill-box", transformOrigin: "center" }
                : { transformOrigin: origin || "center" }
            }
          />
        ))}
      </svg>
    </span>
  );
});
