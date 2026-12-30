import { Icon } from "../office/ui.web";
import { moods } from "./vault";
import "./journal.css";

// Small, hand-drawn Cori expressions stay legible in the seven-day strip.
// Shape, posture and labels carry the meaning even without colour.
const feathers = [
  ["#9892ce", "#514d87", "#d2cdfa"],
  ["#78b4d5", "#376c91", "#c1e3f4"],
  ["#e6af5b", "#995823", "#ffdfa3"],
  ["#6eb495", "#236051", "#b8e5bf"],
  ["#f19867", "#aa4730", "#ffd594"],
];
const beaks = [
  "M29 38Q36 30 43 38L36 40Z",
  "M30 37Q36 32 42 37L36 40Z",
  "M30 35Q36 32 42 35L36 41Z",
  "M30 34Q36 38 42 34Q36 46 30 34",
  "M29 33Q36 36 43 33Q36 50 29 33",
];
export function Mood({ value }: { value: number }) {
  const [coat, wing, light] = feathers[value];
  const joyful = value === 4;
  const droop = value < 2;
  return (
    <svg
      viewBox="0 0 72 72"
      fill="none"
      aria-hidden="true"
      className="jr-face"
      data-feeling={value}
    >
      <ellipse cx="36" cy="66" rx="19" ry="2.6" fill="#203937" opacity=".13" />
      <g transform={joyful ? "translate(0 -3)" : droop ? "translate(0 2)" : undefined}>
        <g stroke="#d78129" strokeWidth="4" strokeLinecap="round">
          <path d="M25 62v2m4-2v2m14-2v2m4-2v2" />
        </g>
        <g fill={wing}>
          {joyful ? (
            <path d="M15 48C8 50-2 28 3 26c2-1 6 6 6 6-4-14 2-14 6 0l3 14M57 48C64 50 74 28 69 26c-2-1-6 6-6 6 4-14-2-14-6 0l-3 14" />
          ) : (
            <path d="M15 33C9 36 2 52 7 57l3-3c-1 8 7 6 11-1M57 33c6 3 13 19 8 24l-3-3c1 8-7 6-11-1" />
          )}
        </g>
        <path d="M10 32C10 16 23 10 36 10s26 6 26 22c0 22-9 31-26 31S10 54 10 32" fill={coat} />
        <path d="M18 51q18-19 36 0-2 12-18 12T18 51" fill={light} />
        <path
          d="M30 53l2 2 2-2m4 0 2 2 2-2m-8 5 2 2 2-2"
          stroke={wing}
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity=".65"
        />
        <g transform={"rotate(" + [-6, 5, 0, -4, 5][value] + " 36 33)"}>
          <path d="M35 14Q21 9 25 3q8 0 11 7Q40 1 47 3q0 8-12 11" fill={wing} />
          <path d="M12 25Q8 18 8 9q10 0 17 5Q36 9 47 14q7-5 17-5 0 9-4 16" fill={coat} />
          <path d="M12 14l8 3-6 4ZM60 14l-8 3 6 4Z" fill={wing} opacity=".55" />
          <path
            d="M36 24C28 12 13 14 13 30c0 12 13 17 23 20 10-3 23-8 23-20 0-16-15-18-23-6"
            fill="#fff4d8"
          />
          <path
            d="M23 20q5-2 9 1M49 20q-5-2-9 1"
            stroke="white"
            strokeWidth="2.8"
            opacity=".7"
            strokeLinecap="round"
          />
          {[false, true].map((side) => (
            <g key={String(side)} transform={side ? "translate(72 0) scale(-1 1)" : undefined}>
              <ellipse
                cx="19.8"
                cy="36.5"
                rx="4.1"
                ry="2.4"
                fill="#f39377"
                opacity={value === 4 ? ".91" : ".63"}
              />
              {value === 0 ? (
                <>
                  <path
                    d="M18 27Q24 27 28 23M20 31q5 4 10 0"
                    stroke="#203330"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M22 33c-1 5-6 7-4 10q4 4 7-1 1-3-3-9"
                    fill="#6cbced"
                    stroke="#356d9f"
                    strokeWidth=".8"
                  />
                  <path d="M20 40l1-1" stroke="white" strokeLinecap="round" strokeWidth="1.6" />
                </>
              ) : value === 3 ? (
                <path
                  d="M19 31q5-8 11 0"
                  stroke="#1d3534"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                />
              ) : value === 4 ? (
                <path
                  d="M19 27l10 4-10 2"
                  stroke="#293432"
                  strokeWidth="3.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <>
                  {value === 1 && (
                    <path
                      d="M18 25Q23 25 27 21"
                      stroke="#253631"
                      strokeLinecap="round"
                      strokeWidth="2.5"
                    />
                  )}
                  <ellipse
                    cx={value === 1 ? 25 : 24.5}
                    cy={value === 1 ? 32 : 30}
                    rx={value === 1 ? 4.1 : 5.2}
                    ry={value === 1 ? 4.7 : 5.9}
                    fill="#183238"
                  />
                  <circle
                    cx={value === 1 ? 24 : 23}
                    cy={value === 1 ? 30 : 28}
                    r="1.7"
                    fill="white"
                  />
                  <circle cx="26" cy={value === 1 ? 34 : 33} r=".8" fill="white" />
                </>
              )}
            </g>
          ))}
          <path
            d={beaks[value]}
            fill={value >= 3 ? "#a94627" : "#ed952b"}
            stroke="#b6561f"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {value >= 3 && <path d="M33 38q3-2 6 0l-3 2Z" fill="#ffb662" />}
        </g>
        {droop && (
          <path d="M10 43Q21 44 28 55 23 62 13 54M62 43Q51 44 44 55 49 62 59 54" fill={wing} />
        )}
      </g>
      {joyful && (
        <path
          d="M62 0l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM6 14l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"
          fill="#edaa21"
          stroke="#ffefbf"
          strokeWidth="1"
        />
      )}
    </svg>
  );
}
export function Faces({
  current,
  onPick,
}: {
  current?: number | null;
  onPick: (index: number) => void;
}) {
  return (
    <div role="group" aria-label="Como você está se sentindo hoje?" className="jr-faces">
      {moods.map((word, i) => (
        <button
          type="button"
          aria-label={word}
          title={word}
          key={word}
          aria-pressed={current === i}
          onClick={() => onPick(i)}
        >
          <Mood value={i} />
        </button>
      ))}
    </div>
  );
}
export function DiaryCard({ show }: { show: (mood?: number) => void }) {
  return (
    <section className="jr-invite">
      <button className="co-quiet" onClick={() => show()} aria-label="Meu diário">
        <Icon name="lock-closed-outline" size={16} />
        Meu diário
        <Icon name="arrow-forward-outline" size={17} />
      </button>
      <strong>Como você está se sentindo hoje?</strong>
      <Faces onPick={show} />
    </section>
  );
}
