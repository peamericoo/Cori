import { memo, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { typographyContract } from "../../../../shared/ui/typography";

import { buildMonthMatrix, monthLabel, splitIntoWeeks } from "./dateUtils";
import type { AgendaCalendarEvent } from "./types";

interface AgendaYearViewProps {
  year: number;
  selectedDateKey: string;
  todayDateKey: string;
  eventsByDate: ReadonlyMap<string, AgendaCalendarEvent[]>;
  onOpenMonth: (monthDate: Date) => void;
}

function AgendaYearViewComponent({
  year,
  selectedDateKey,
  todayDateKey,
  eventsByDate,
  onOpenMonth,
}: AgendaYearViewProps) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const minWidth = 225 * Math.max(1, fontScale);
  const columns = Math.max(1, Math.min(4, Math.floor((width + 12) / (minWidth + 12))));
  const monthCardWidth =
    columns === 1 ? "100%" : Math.floor((width - 12 * (columns - 1)) / columns);
  const months = useMemo(
    () => Array.from({ length: 12 }, (_, monthIndex) => new Date(year, monthIndex, 1)),
    [year],
  );

  return (
    <View style={styles.grid} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {months.map((monthDate) => {
        const monthMatrix = buildMonthMatrix(monthDate);
        const weeks = splitIntoWeeks(monthMatrix);
        const monthDateKeyPrefix = `${monthDate.getFullYear()}-${String(
          monthDate.getMonth() + 1,
        ).padStart(2, "0")}`;
        const monthHasSelection = selectedDateKey.startsWith(monthDateKeyPrefix);

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Abrir " + monthLabel(monthDate) + " de " + year}
            key={monthDate.toISOString()}
            onPress={() => onOpenMonth(monthDate)}
            style={[styles.monthCard, { width: monthCardWidth }]}
          >
            <Text style={[styles.monthTitle, monthHasSelection ? styles.monthTitleActive : null]}>
              {monthLabel(monthDate)}
            </Text>

            <View style={styles.weekRow}>
              {["D", "S", "T", "Q", "Q", "S", "S"].map((label, index) => (
                <View key={index} style={styles.dayCell}>
                  <Text style={styles.weekday}>{label}</Text>
                </View>
              ))}
            </View>
            <View style={styles.weeksWrap}>
              {weeks.map((week, weekIndex) => (
                <View key={`${monthDateKeyPrefix}-week-${weekIndex}`} style={styles.weekRow}>
                  {week.map((cell) => {
                    const isSelected = cell.inCurrentMonth && cell.dateKey === selectedDateKey;
                    const isToday = cell.inCurrentMonth && cell.dateKey === todayDateKey;
                    const eventsCount = eventsByDate.get(cell.dateKey)?.length ?? 0;

                    return (
                      <View key={cell.dateKey} style={styles.dayCell}>
                        <View
                          style={[
                            styles.dayPill,
                            isSelected ? styles.dayPillSelected : null,
                            isToday ? styles.dayPillToday : null,
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="clip"
                            style={[styles.dayText, isToday ? styles.dayTextSelected : null]}
                          >
                            {cell.inCurrentMonth ? cell.day : " "}
                          </Text>
                        </View>
                        {eventsCount > 0 && cell.inCurrentMonth ? (
                          <View
                            style={[
                              styles.dot,
                              isSelected ? styles.dotSelected : styles.dotDefault,
                            ]}
                          />
                        ) : (
                          <View style={styles.emptyCell} />
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export const AgendaYearView = memo(AgendaYearViewComponent);

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  monthCard: {
    gap: 6,
    padding: 10,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D3E2DB",
  },
  weekday: { fontSize: 12, fontWeight: "600", color: "#526863", lineHeight: 20 },
  monthTitle: {
    color: "#101828",
    fontFamily: typographyContract.fontFamily,
    fontWeight: typographyContract.fontWeight,
    fontSize: 17,
    lineHeight: 23,
  },
  monthTitleActive: {
    color: "#106054",
  },
  weeksWrap: {
    width: "100%",
    gap: 2,
  },
  weekRow: {
    width: "100%",
    flexDirection: "row",
  },
  dayCell: {
    flex: 1,
    minHeight: 20,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 1,
  },
  emptyCell: {
    minHeight: 3,
  },
  dayPill: {
    width: "100%",
    maxWidth: 34,
    minHeight: 25,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    paddingHorizontal: 0,
  },
  dayPillSelected: {
    backgroundColor: "#D8EDE6",
  },
  dayPillToday: {
    backgroundColor: "#106054",
  },
  dayText: {
    width: "100%",
    fontVariant: ["tabular-nums"],
    fontFamily: typographyContract.fontFamily,
    fontWeight: typographyContract.fontWeight,
    fontSize: 14,
    lineHeight: 23,
    textAlign: "center",
    includeFontPadding: false,
    color: "#101828",
  },
  dayTextSelected: {
    color: "#FFFFFF",
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 999,
  },
  dotDefault: {
    backgroundColor: "#7C97BE",
  },
  dotSelected: {
    backgroundColor: "#106054",
  },
});
