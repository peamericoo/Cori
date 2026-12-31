// Adapted from Avijit07x/animateicons@06faab6, icons/lucide/*-icon.tsx.
// MIT and third-party notices in public/licenses/animateicons.txt.
// Each part uses 24-unit coordinates. Keep stationary shapes out of animation layers.
import type { Ref } from "react";

export const symbols = {
  "add-circle": "circle-plus",
  add: "plus",
  alarm: "alarm-clock",
  albums: "gallery-horizontal",
  "alert-circle": "circle-alert",
  apps: "grid-3x3",
  archive: "archive",
  "arrow-back": "arrow-left",
  "arrow-forward": "arrow-right",
  "arrow-down": "arrow-down",
  "arrow-up": "arrow-up",
  bookmark: "bookmark",
  calendar: "calendar-days",
  "calendar-clear": "calendar",
  call: "phone",
  card: "credit-card",
  "caret-forward": "play",
  cash: "banknote",
  chatbubble: "message-circle",
  chatbubbles: "messages-square",
  checkmark: "check",
  "checkmark-circle": "circle-check",
  "checkmark-done": "check-check",
  "chevron-back": "chevron-left",
  "chevron-down": "chevron-down",
  "chevron-forward": "chevron-right",
  "chevron-up": "chevron-up",
  close: "x",
  "close-circle": "circle-x",
  copy: "copy",
  create: "square-pen",
  "document-attach": "paperclip",
  "document-text": "file-text",
  download: "download",
  ellipse: "circle",
  "ellipsis-horizontal": "ellipsis",
  eye: "eye",
  "eye-off": "eye-off",
  "file-tray": "inbox",
  "file-tray-full": "inbox",
  flash: "zap",
  funnel: "filter",
  gift: "gift",
  globe: "globe",
  grid: "layout-grid",
  home: "house",
  journal: "notebook-pen",
  key: "key-round",
  layers: "layers",
  list: "list",
  location: "map-pin",
  "lock-closed": "lock-keyhole",
  "log-out": "log-out",
  "logo-whatsapp": "message-circle-more",
  mail: "mail",
  "mail-open": "mail-open",
  "mail-unread": "mails",
  mic: "mic",
  moon: "moon",
  "musical-notes": "music",
  notifications: "bell",
  "notifications-off": "bell-off",
  options: "sliders-horizontal",
  pause: "pause",
  pencil: "pencil",
  people: "users",
  "person-add": "user-round-plus",
  "person-circle": "circle-user-round",
  person: "user-round",
  "person-remove": "user-round-minus",
  "phone-portrait": "smartphone",
  play: "play",
  refresh: "refresh-cw",
  remove: "minus",
  search: "search",
  settings: "settings",
  "shield-checkmark": "shield-check",
  "stats-chart": "chart-column",
  "stop-circle": "circle-stop",
  sunny: "sun",
  "swap-horizontal": "arrow-left-right",
  "swap-vertical": "arrow-up-down",
  time: "clock",
  today: "calendar-check",
  trash: "trash-2",
  "trending-down": "trending-down",
  "trending-up": "trending-up",
  videocam: "video",
  "volume-high": "volume-2",
  "volume-medium": "volume-1",
  "volume-mute": "volume-x",
  wallet: "wallet",
  warning: "triangle-alert",
  help: "circle-question-mark",
} as const;
type SemanticName = keyof typeof symbols;
export type IconName = SemanticName | `${SemanticName}-outline`;
export interface IconHandle {
  startAnimation(): void;
  stopAnimation(): void;
}
export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Playback multiplier, as in AnimateIcons. */
  duration?: number;
  active?: boolean;
  label?: string;
  ref?: Ref<IconHandle>;
}
export type Motion =
  | "adjust"
  | "clock"
  | "down"
  | "downRight"
  | "draw"
  | "flip"
  | "grow"
  | "half"
  | "home"
  | "lean"
  | "left"
  | "lid"
  | "pulse"
  | "right"
  | "ring"
  | "spin"
  | "turn"
  | "up"
  | "upRight";
type Shape = readonly [path: string, motion?: Motion, origin?: string];
type Glyph = (typeof symbols)[SemanticName];

const glyphs: Record<Glyph, readonly Shape[]> = {
  "alarm-clock": [
    [
      "M4 13a8 8 0 1 0 16 0a8 8 0 1 0 -16 0ZM12 9v4M12 13l2 2M5 3 2 6M22 6l-3-3M6.38 18.7 4 21M17.64 18.67 20 21",
      "ring",
    ],
  ],
  archive: [
    ["M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"],
    [
      "M3 3H21a1 1 0 0 1 1 1V7a1 1 0 0 1 -1 1H3a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1Z",
      "lid",
      "2px 8px",
    ],
  ],
  "arrow-down": [["M12 5v14M19 12l-7 7-7-7", "down"]],
  "arrow-left": [["M12 19l-7-7 7-7M19 12H5", "left"]],
  "arrow-left-right": [
    ["M8 3 4 7l4 4M4 7h16", "left"],
    ["M16 21l4-4-4-4M20 17H4", "right"],
  ],
  "arrow-right": [["M5 12h14M12 5l7 7-7 7", "right"]],
  "arrow-up": [["M5 12l7-7 7 7M12 19V5", "up"]],
  "arrow-up-down": [
    ["M21 16l-4 4-4-4M17 20V4", "down"],
    ["M3 8l4-4 4 4M7 4v16", "up"],
  ],
  banknote: [
    [
      "M4 6H20a2 2 0 0 1 2 2V16a2 2 0 0 1 -2 2H4a2 2 0 0 1 -2 -2V8a2 2 0 0 1 2 -2ZM6 12h.01M18 12h.01",
    ],
    ["M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z", "flip"],
  ],
  bell: [
    [
      "M10.268 21a2 2 0 0 0 3.464 0M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",
      "ring",
      "12px 3px",
    ],
  ],
  "bell-off": [
    [
      "M10.268 21a2 2 0 0 0 3.464 0M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05",
    ],
    ["M2 2l20 20", "draw"],
  ],
  bookmark: [
    [
      "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z",
      "up",
    ],
  ],
  calendar: [
    ["M5 3H19a2 2 0 0 1 2 2V19a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2ZM3 9h18"],
    ["M8 2v3M16 2v3", "down"],
  ],
  "calendar-check": [
    [
      "M8 2v3M16 2v3M5 3H19a2 2 0 0 1 2 2V19a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2ZM3 9h18",
    ],
    ["M9 15l2 2 4-4", "draw"],
  ],
  "calendar-days": [
    [
      "M5 3H19a2 2 0 0 1 2 2V19a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2ZM3 9h18M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01",
    ],
    ["M8 2v3M16 2v3", "down"],
  ],
  "chart-column": [
    ["M3 3v16a2 2 0 0 0 2 2h16"],
    ["M8 17v-3", "grow", "12px 17px"],
    ["M13 17V5", "grow", "12px 17px"],
    ["M18 17V9", "grow", "12px 17px"],
  ],
  check: [["M5 13l4 4L19 7", "draw"]],
  "check-check": [
    ["M18 6 7 17l-5-5", "draw"],
    ["M22 10l-7.5 7.5L13 16", "draw"],
  ],
  "chevron-down": [["M6 9l6 6 6-6", "down"]],
  "chevron-left": [["M15 18l-6-6 6-6", "left"]],
  "chevron-right": [["M9 18l6-6-6-6", "right"]],
  "chevron-up": [["M18 15l-6-6-6 6", "up"]],
  circle: [["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "up"]],
  "circle-alert": [
    ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM12 8L12 12M12 16L12.01 16", "pulse"],
  ],
  "circle-check": [["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"], ["M9 12l2 2 4-4", "draw"]],
  "circle-plus": [["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"], ["M8 12h8M12 8v8", "spin"]],
  "circle-question-mark": [
    [
      "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01",
      "pulse",
    ],
  ],
  "circle-stop": [
    [
      "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM10 9H14a1 1 0 0 1 1 1V14a1 1 0 0 1 -1 1H10a1 1 0 0 1 -1 -1V10a1 1 0 0 1 1 -1Z",
      "pulse",
    ],
  ],
  "circle-user-round": [
    ["M17.925 20.056a6 6 0 0 0-11.851.001M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"],
    ["M8 11a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z", "up"],
  ],
  "circle-x": [["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"], ["M15 9l-6 6M9 9l6 6", "spin"]],
  clock: [["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM12 12L16 14"], ["M12 6V12", "clock"]],
  copy: [
    ["M10 8H20a2 2 0 0 1 2 2V20a2 2 0 0 1 -2 2H10a2 2 0 0 1 -2 -2V10a2 2 0 0 1 2 -2Z", "right"],
    ["M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", "left"],
  ],
  "credit-card": [
    [
      "M4 5H20a2 2 0 0 1 2 2V17a2 2 0 0 1 -2 2H4a2 2 0 0 1 -2 -2V7a2 2 0 0 1 2 -2ZM2 10L22 10",
      "pulse",
    ],
  ],
  download: [["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"], ["M12 15V3M7 10l5 5 5-5", "down"]],
  ellipsis: [
    ["M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "up"],
    ["M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "up"],
    ["M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "up"],
  ],
  eye: [
    [
      "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z",
      "grow",
    ],
  ],
  "eye-off": [
    [
      "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49M14.084 14.158a3 3 0 0 1-4.242-4.242M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143",
    ],
    ["M2 2l20 20", "draw"],
  ],
  "file-text": [
    [
      "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5",
    ],
    ["M10 9H8", "draw"],
    ["M16 13H8", "draw"],
    ["M16 17H8", "draw"],
  ],
  filter: [
    [
      "M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z",
      "pulse",
    ],
  ],
  "gallery-horizontal": [
    ["M2 3v18M22 3v18"],
    ["M8 3H16a2 2 0 0 1 2 2V19a2 2 0 0 1 -2 2H8a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2Z", "adjust"],
  ],
  gift: [
    ["M12 7v14M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"],
    [
      "M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5M4 7H20a1 1 0 0 1 1 1V10a1 1 0 0 1 -1 1H4a1 1 0 0 1 -1 -1V8a1 1 0 0 1 1 -1Z",
      "lid",
      "3px 11px",
    ],
  ],
  globe: [
    ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM2 12h20"],
    ["M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20", "flip"],
  ],
  "grid-3x3": [
    ["M5 3H19a2 2 0 0 1 2 2V19a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2Z"],
    ["M9 3v18M15 3v18", "right"],
    ["M3 9h18M3 15h18", "down"],
  ],
  house: [
    [
      "M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
      "home",
      "12px 21px",
    ],
    ["M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8", "draw", "12px 21px"],
  ],
  inbox: [
    [
      "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
    ],
    ["M22 12 16 12 14 15 10 15 8 12 2 12", "grow"],
  ],
  "key-round": [
    [
      "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z",
      "lean",
    ],
  ],
  layers: [
    ["M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"],
    [
      "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
      "up",
    ],
    ["M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17", "down"],
  ],
  "layout-grid": [
    ["M4 3H9a1 1 0 0 1 1 1V9a1 1 0 0 1 -1 1H4a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1Z", "pulse", "local"],
    [
      "M15 3H20a1 1 0 0 1 1 1V9a1 1 0 0 1 -1 1H15a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1Z",
      "pulse",
      "local",
    ],
    [
      "M15 14H20a1 1 0 0 1 1 1V20a1 1 0 0 1 -1 1H15a1 1 0 0 1 -1 -1V15a1 1 0 0 1 1 -1Z",
      "pulse",
      "local",
    ],
    [
      "M4 14H9a1 1 0 0 1 1 1V20a1 1 0 0 1 -1 1H4a1 1 0 0 1 -1 -1V15a1 1 0 0 1 1 -1Z",
      "pulse",
      "local",
    ],
  ],
  list: [
    ["M3 5h.01M3 12h.01M3 19h.01"],
    ["M8 5h13", "flip"],
    ["M8 12h13", "flip"],
    ["M8 19h13", "flip"],
  ],
  "lock-keyhole": [
    [
      "M11 16a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM5 10H19a2 2 0 0 1 2 2V20a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V12a2 2 0 0 1 2 -2ZM7 10V7a5 5 0 0 1 10 0v3",
      "adjust",
    ],
  ],
  "log-out": [["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"], ["M16 17l5-5-5-5M21 12H9", "right"]],
  mail: [
    ["M4 4H20a2 2 0 0 1 2 2V18a2 2 0 0 1 -2 2H4a2 2 0 0 1 -2 -2V6a2 2 0 0 1 2 -2Z"],
    ["M22 7l-8.991 5.727a2 2 0 0 1-2.009 0L2 7", "grow", "12px 7px"],
  ],
  "mail-open": [
    [
      "M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6M22 10l-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10M2.8 8.4 10.8 2.4a2 2 0 0 1 2.4 0L21.2 8.4",
      "up",
    ],
  ],
  mails: [
    [
      "M17 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 1-1.732M9 3H20a2 2 0 0 1 2 2V13a2 2 0 0 1 -2 2H9a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2Z",
    ],
    ["M22 5.5l-6.419 4.179a2 2 0 0 1-2.162 0L7 5.5", "grow", "14.5px 5.5px"],
  ],
  "map-pin": [
    [
      "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z",
      "lean",
      "12px 22px",
    ],
  ],
  "message-circle": [
    [
      "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719",
      "pulse",
    ],
  ],
  "message-circle-more": [
    [
      "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719",
    ],
    ["M8 12h.01", "up"],
    ["M12 12h.01", "up"],
    ["M16 12h.01", "up"],
  ],
  "messages-square": [
    [
      "M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
      "pulse",
    ],
    [
      "M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1",
      "pulse",
    ],
  ],
  mic: [
    [
      "M12 2H12a3 3 0 0 1 3 3V12a3 3 0 0 1 -3 3H12a3 3 0 0 1 -3 -3V5a3 3 0 0 1 3 -3ZM12 19v3M19 10v2a7 7 0 0 1-14 0v-2",
      "pulse",
    ],
  ],
  minus: [["M5 12h14", "half"]],
  moon: [
    [
      "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401",
      "lean",
    ],
  ],
  music: [
    [
      "M9 18V5l12-2v13M3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0ZM15 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z",
      "up",
    ],
  ],
  "notebook-pen": [
    ["M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4M2 6h4M2 10h4M2 14h4M2 18h4"],
    [
      "M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z",
      "lean",
      "local",
    ],
  ],
  paperclip: [
    [
      "M16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551",
      "lean",
    ],
  ],
  pause: [
    ["M15 3H18a1 1 0 0 1 1 1V20a1 1 0 0 1 -1 1H15a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1Z", "grow"],
    ["M6 3H9a1 1 0 0 1 1 1V20a1 1 0 0 1 -1 1H6a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1Z", "grow"],
  ],
  pencil: [
    [
      "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4",
      "lean",
      "3px 21px",
    ],
  ],
  phone: [
    [
      "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384",
      "ring",
    ],
  ],
  play: [
    ["M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z", "right"],
  ],
  plus: [["M5 12h14M12 5v14", "spin"]],
  "refresh-cw": [
    [
      "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5",
      "half",
    ],
  ],
  search: [["M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0ZM21 21l-4.34-4.34", "adjust"]],
  settings: [
    ["M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"],
    [
      "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915",
      "turn",
    ],
  ],
  "shield-check": [
    [
      "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
    ],
    ["M9 12l2 2 4-4", "draw"],
  ],
  "sliders-horizontal": [
    ["M10 5H3M21 5h-7M12 19H3M21 19h-5M21 12h-9M8 12H3"],
    ["M14 3v4M8 10v4", "right"],
    ["M16 17v4", "left"],
  ],
  smartphone: [
    [
      "M7 2H17a2 2 0 0 1 2 2V20a2 2 0 0 1 -2 2H7a2 2 0 0 1 -2 -2V4a2 2 0 0 1 2 -2ZM12 18h.01",
      "ring",
    ],
  ],
  "square-pen": [
    ["M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"],
    [
      "M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z",
      "lean",
      "local",
    ],
  ],
  sun: [
    [
      "M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0ZM12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41",
      "spin",
    ],
  ],
  "trash-2": [
    ["M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"],
    ["M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", "lid", "3px 6px"],
  ],
  "trending-down": [["M16 17h6v-6M22 17l-8.5-8.5-5 5L2 7", "downRight"]],
  "trending-up": [["M16 7h6v6M22 7l-8.5 8.5-5-5L2 17", "upRight"]],
  "triangle-alert": [
    [
      "M21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01",
      "pulse",
    ],
  ],
  "user-round": [["M20 21a8 8 0 0 0-16 0"], ["M7 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z", "up"]],
  "user-round-minus": [
    ["M2 21a8 8 0 0 1 13.292-6M22 19h-6"],
    ["M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z", "up"],
  ],
  "user-round-plus": [
    ["M2 21a8 8 0 0 1 13.292-6M19 16v6M22 19h-6"],
    ["M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z", "up"],
  ],
  users: [
    ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87"],
    ["M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z", "up"],
    ["M16 3.128a4 4 0 0 1 0 7.744", "up"],
  ],
  video: [
    ["M4 6H14a2 2 0 0 1 2 2V16a2 2 0 0 1 -2 2H4a2 2 0 0 1 -2 -2V8a2 2 0 0 1 2 -2Z"],
    ["M16 13l5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5", "grow", "local"],
  ],
  "volume-1": [
    [
      "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
    ],
    ["M16 9a5 5 0 0 1 0 6", "right"],
  ],
  "volume-2": [
    [
      "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
    ],
    ["M16 9a5 5 0 0 1 0 6", "right"],
    ["M19.364 18.364a9 9 0 0 0 0-12.728", "right"],
  ],
  "volume-x": [
    [
      "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
    ],
    ["M22 9L16 15", "draw"],
    ["M16 9L22 15", "draw"],
  ],
  wallet: [
    ["M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"],
    [
      "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1",
      "lid",
      "3px 5px",
    ],
  ],
  x: [["M18 6 6 18M6 6l12 12", "spin"]],
  zap: [
    [
      "M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z",
      "pulse",
    ],
  ],
};

export function iconParts(name: IconName) {
  const key = name.replace(/-outline$/, "") as SemanticName;
  return glyphs[symbols[key]];
}
