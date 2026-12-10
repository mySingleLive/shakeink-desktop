/**
 * docs/624 §2: AI-written world events must have explicit, distinct times. Pure functions over planning data; the
 * proposal and apply paths call assertChronology, the plot checkpoint calls timeCollisions. Manual panel edits do not.
 */
import { PlanningError, resolveTime, worldEvents, type PlanningData, type PlanningEvent } from "./domain";

type World = PlanningData["worlds"][number];
type Resolved = ReturnType<typeof resolveTime>;

/** Smallest gap between two events: one hour, or one day on a calendar whose unit is a year. */
export function chronologyGap(world: World | undefined): number {
  return world?.calendar.kind === "years" ? 1 / 365.2425 : 1;
}
const gapText = (world: World | undefined) => (world?.calendar.kind === "years" ? "1 天" : "1 小时");

const key = (e: { line: string; id: string }) => `${e.line}\u0000${e.id}`;
function safeResolve(data: PlanningData, e: PlanningEvent): Resolved | null {
  try {
    return resolveTime(data, e);
  } catch {
    return null;
  }
}

/** Every event (live and frozen fork history) with resolved times and same-line ancestor sets. */
function index(data: PlanningData) {
  const all = data.worlds.flatMap((w) => worldEvents(data, w.id)),
    frozen = new Set(data.worlds.flatMap((w) => (w.fork?.events ?? []).map(key)));
  const byKey = new Map(all.map((e) => [key(e), e]));
  const times = new Map(all.map((e) => [key(e), safeResolve(data, e)]));
  const ancestors = new Map<string, Set<string>>();
  for (const e of all) {
    const seen = new Set<string>();
    let parent = e.parent ? byKey.get(key({ line: e.line, id: e.parent })) : undefined;
    while (parent && !seen.has(key(parent))) {
      seen.add(key(parent));
      parent = parent.parent ? byKey.get(key({ line: parent.line, id: parent.parent })) : undefined;
    }
    ancestors.set(key(e), seen);
  }
  const related = (a: PlanningEvent, b: PlanningEvent) =>
    ancestors.get(key(a))!.has(key(b)) || ancestors.get(key(b))!.has(key(a));
  return { all, frozen, times, related };
}

/** Pairs on one line whose starts are closer than the gap and that are not ancestor/descendant. Two frozen events
 * never pair (that history cannot be edited); a new event on a fork line is compared with the frozen history. */
function collisions(data: PlanningData, only?: Set<string>): [PlanningEvent, PlanningEvent][] {
  const { all, frozen, times, related } = index(data),
    out: [PlanningEvent, PlanningEvent][] = [];
  for (const world of data.worlds) {
    const gap = chronologyGap(world);
    const placed = all
      .filter((e) => e.line === world.id && times.get(key(e))?.start != null)
      .map((e) => ({ e, t: times.get(key(e))!.start! }))
      .sort((a, b) => a.t - b.t);
    for (let i = 0; i < placed.length; i++) {
      // docs/624 Q4/C1: tolerance for float noise only (10 + 1/365.2425 - 10 is a hair under one day); it never grows
      // past a millionth of the gap, so far-past values still need the full gap.
      const limit = gap - Math.min(gap * 1e-6, Math.max(gap * 1e-9, 16 * Number.EPSILON * Math.abs(placed[i].t)));
      for (let j = i + 1; j < placed.length && placed[j].t - placed[i].t < limit; j++) {
        const a = placed[i].e,
          b = placed[j].e;
        if (frozen.has(key(a)) && frozen.has(key(b))) continue;
        if (only && !only.has(key(a)) && !only.has(key(b))) continue;
        if (!related(a, b)) out.push([a, b]);
      }
    }
  }
  return out;
}

/** docs/624 §4: same-moment pairs for the review material (pairs inside frozen fork history are left out). */
export function timeCollisions(data: PlanningData): [PlanningEvent, PlanningEvent][] {
  return collisions(data);
}

const NUM = "[0-9０-９零〇一二两三四五六七八九十百千万几数半]+";
const UNIT = "(?:个)?(?:年|月|天|日|周|星期|时辰|小时|钟头|刻|分钟)";
const RELATIVE = [
  new RegExp(`${NUM}${UNIT}(?:之)?(?:以前|以后|前|后)`, "u"),
  new RegExp(`(?:前|后|过了?)${NUM}${UNIT}`, "u"),
  /次年|翌年|次日|翌日|第二天|隔日|半年后/u,
];
const relativeSpan = (label: string) => {
  for (const re of RELATIVE) {
    const m = label.match(re);
    if (m) return m[0];
  }
  return null;
};

function touchedEvents(before: PlanningData, after: PlanningData) {
  const old = new Map(before.events.map((e) => [key(e), e]));
  const shape = (e: PlanningEvent) => JSON.stringify([e.time, e.parent, e.duration]);
  const when = (t: Resolved | null) => JSON.stringify(t);
  const touched = new Set<string>();
  for (const e of after.events) {
    const prior = old.get(key(e));
    if (
      !prior ||
      shape(prior) !== shape(e) ||
      when(safeResolve(before, prior)) !== when(safeResolve(after, e))
    )
      touched.add(key(e));
  }
  return touched;
}

/** Problems with the events this change adds or moves; untouched old data is not reported. */
export function chronologyIssues(before: PlanningData, after: PlanningData): { issues: string[]; total: number } {
  const touched = touchedEvents(before, after),
    issues: string[] = [];
  for (const e of after.events) {
    if (!touched.has(key(e))) continue;
    const t = safeResolve(after, e);
    if (t?.start == null) {
      issues.push(`“${e.title}”没有可定位的时间（未给 time，kind 为 unknown，或锚点/父事件尚未定位）`);
      continue;
    }
    const span = e.time.anchor && e.time.kind === "exact" && e.time.value === 0 ? relativeSpan(e.time.label) : null;
    if (span) issues.push(`“${e.title}”的 label 写了“${span}”，时间却与参考事件相同（time.value/offset 未给出这段时差）`);
  }
  for (const [a, b] of collisions(after, touched))
    issues.push(
      `“${a.title}”与“${b.title}”时间相同（相差不到${gapText(after.worlds.find((w) => w.id === a.line))}）`,
    );
  return { issues, total: issues.length };
}

const HINT =
  "每个世界事件须有明确且互不相同的时间：用 time.anchor 指向参考事件、time.offset 写相对量（五年前 {years:-5}；两个时辰后 {hours:4}；三天后 {days:3}；次年 {years:1}），label 只用于显示，不参与排序；同时发生的事件按因果先后至少错开 1 小时（年为单位的日历错开 1 天）；子事件错开时，父事件用 duration 覆盖它们。";

/** Builds the next planning state and rejects it when the AI-written events have no explicit order. */
export function assertChronology(before: PlanningData, build: () => PlanningData): PlanningData {
  let after: PlanningData;
  try {
    after = build();
  } catch (error) {
    // docs/624 P4: on the AI path a child cannot stay unpositioned, so ask to position the parent instead.
    if (error instanceof PlanningError && error.code === "PLANNING_PARENT_RANGE")
      throw new PlanningError(
        "PLANNING_CHRONOLOGY",
        `世界事件时间未排出先后：子事件的父事件没有定位。请在同一提案中给父事件定位，并用 duration 覆盖子事件。\n${HINT}`,
      );
    if (error instanceof PlanningError && error.code === "PLANNING_OUTSIDE_PARENT")
      throw new PlanningError(
        "PLANNING_CHRONOLOGY",
        `世界事件时间未排出先后：${error.message}。父事件须用 duration 覆盖全部子事件（父事件 duration 为 0 时只有一个时点，子事件无法错开）。\n${HINT}`,
      );
    throw error;
  }
  const { issues, total } = chronologyIssues(before, after);
  if (total)
    throw new PlanningError(
      "PLANNING_CHRONOLOGY",
      `世界事件时间未排出先后，共 ${total} 处：\n${issues
        .slice(0, 10)
        .map((m, i) => `${i + 1}. ${m}`)
        .join("\n")}${total > 10 ? `\n……其余 ${total - 10} 处同类问题` : ""}\n${HINT}`,
    );
  return after;
}
