import {
  agendaPeriod,
  calendarMemory,
  monthCells,
  move,
  weekCells,
  yearMonths,
} from "../src/features/office/dates";

describe("calendar navigation", () => {
  it("clamps leap days across years without shifting the practice date", () => {
    expect(move("2028-02-29", 1, "year")).toEqual("2029-02-28");
    expect(move("2028-02-29", -4, "year")).toEqual("2024-02-29");
    expect(move("2026-12-31", 1, "month")).toEqual("2027-01-31");
  });

  it.each(["2027-01-01", "2028-02-29", "2026-12-31"])("lays out a complete year for %s", (day) => {
    const months = yearMonths(day);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe(day.slice(0, 4) + "-01-01");
    expect(months[11]).toBe(day.slice(0, 4) + "-12-01");
    const cells = months.flatMap((month) => {
      const grid = monthCells(month);
      expect(grid.length % 7).toBe(0);
      expect(new Date(grid[0]).getUTCDay()).toBe(1);
      return grid.filter((key) => key.startsWith(month.slice(0, 7)));
    });
    expect(new Set(cells).size).toBe(day.startsWith("2028") ? 366 : 365);
    expect(cells).toContain(day);
  });

  it("uses one month snapshot for day, week and month, preserving split weeks", () => {
    const day = "2026-12-15";
    expect(agendaPeriod(day, "day")).toEqual(agendaPeriod(day, "week"));
    expect(agendaPeriod(day, "day")).toEqual(agendaPeriod("2026-12-22", "month"));
    expect(agendaPeriod(day, "year")).toBeNull();
    expect(agendaPeriod("2027-01-01", "week")).toEqual({
      view: "week",
      referenceDate: "2026-12-28",
    });
    expect(weekCells("2027-01-01")[6]).toEqual("2027-01-03");
  });
});

it("detaches stale requests after logout, revocation, new login or practice change", () => {
  const initial = {
    profile: { tenantId: "a", userId: "one", psychologistId: "pro" },
    status: "authenticated",
    loading: false,
    role: "psychologist",
    tokens: {},
  };
  let state = initial;
  let sync = () => {};
  const get = calendarMemory(
    {
      getState: () => state,
      subscribe(fn) {
        sync = fn;
        return () => {};
      },
    },
    () => ({ days: [] as string[] }),
  );
  const set = (update: Partial<typeof initial>) => {
    state = { ...initial, ...update };
    sync();
  };
  get().data.days.push("last");
  set({ tokens: {} });
  expect(get().data.days).toEqual(["last"]);
  for (const update of [
    { loading: true },
    { status: "anonymous" },
    { role: "patient" },
    { profile: { ...initial.profile, tenantId: "b" } },
    { profile: { ...initial.profile, userId: "two" } },
  ]) {
    const prior = get();
    prior.data.days.push("previous");
    set(update);
    expect(get().data.days).toEqual([]);
    set({});
    prior.data.days.push("delayed result");
    expect(get().data.days).toEqual([]);
    expect(get().generation).toBeGreaterThan(prior.generation);
  }
});
