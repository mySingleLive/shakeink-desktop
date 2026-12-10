import { z } from "zod";
import { civilDays, civilFromDays, ERA_YEAR_HOURS } from "./era-calendar";

/** docs/624 §1: an AI-written relative time in calendar units, converted to the stored hour value. */
export const timeOffsetSchema = z
  .object({
    years: z.number().finite().optional(),
    months: z.number().finite().optional(),
    days: z.number().finite().optional(),
    hours: z.number().finite().optional(),
  })
  .strict();
export type TimeOffset = z.infer<typeof timeOffsetSchema>;

interface OffsetCalendar {
  kind: "fixed" | "gregorian" | "years";
  epoch: string;
  hoursPerDay: number | null;
  daysPerMonth: number | null;
  monthsPerYear: number | null;
  eras: { name: string; start: number }[];
}

const MS_HOUR = 3_600_000;
export class OffsetError extends Error {}

/** Hours to add to `base` (the anchor point, or 0 without an anchor). `base` null means the anchor is not positioned. */
export function offsetHours(cal: OffsetCalendar, base: number | null, offset: TimeOffset): number {
  const years = offset.years ?? 0,
    months = offset.months ?? 0,
    days = offset.days ?? 0,
    hours = offset.hours ?? 0;
  if (cal.kind === "years") return years + months / 12 + days / 365.2425 + hours / ERA_YEAR_HOURS;
  if (cal.kind === "fixed") {
    // docs/624 P7: a unit the calendar does not have is an error, not a silent default.
    const day = cal.hoursPerDay,
      month = day && cal.daysPerMonth ? day * cal.daysPerMonth : null,
      year = month && cal.monthsPerYear ? month * cal.monthsPerYear : null;
    const have = [day && "days", month && "months", year && "years"].filter(Boolean).join("/") || "hours";
    const need = (n: number, unit: number | null, name: string) => {
      if (!n) return 0;
      if (unit === null) throw new OffsetError(`该世界线日历没有${name}，time.offset 请改用 ${have === "hours" ? "hours" : `${have}/hours`}`);
      return n * unit;
    };
    return need(years, year, "年") + need(months, month, "月") + need(days, day, "日") + hours;
  }
  const shift = civilShift(cal, base);
  if (shift === null || base === null || !Number.isInteger(years) || !Number.isInteger(months))
    return years * ERA_YEAR_HOURS + (months * ERA_YEAR_HOURS) / 12 + days * 24 + hours;
  // Civil arithmetic: move the calendar date by whole years/months (day clamped to the month), keep the time of day.
  const local = base + shift,
    dayNo = Math.floor(Math.round((local / 24) * 1e6) / 1e6),
    c = civilFromDays(dayNo),
    total = c.year * 12 + (c.month - 1) + years * 12 + months,
    year = Math.floor(total / 12),
    month = total - year * 12 + 1,
    last = civilFromDays(civilDays(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1) - 1).day,
    target = civilDays(year, month, Math.min(c.day, last));
  return (target - dayNo) * 24 + days * 24 + hours;
}

/** Hours to add to a world value to get hours since civil day 0 (year 1-01-01) of the frame that labels `base`. */
function civilShift(cal: OffsetCalendar, base: number | null): number | null {
  if (cal.kind !== "gregorian" || base === null) return null;
  if (cal.eras.length) {
    const eras = [...cal.eras].sort((a, b) => a.start - b.start);
    let at: (typeof eras)[number] | null = null;
    for (const era of eras) if (era.start <= base) at = era;
    return at ? -at.start : null;
  }
  const ms = Date.parse(cal.epoch);
  return Number.isFinite(ms) ? civilDays(1970, 1, 1) * 24 + ms / MS_HOUR : null;
}
