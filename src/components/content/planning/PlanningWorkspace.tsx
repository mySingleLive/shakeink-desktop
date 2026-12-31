"use client";
import {
  characterStatesAt,
  formatTime,
  timeUnit,
  timeBaseValue,
  zoomAt,
  fitTimelineWindow,
  fitDenseTimelineWindow,
  snapTimelineDelta,
} from "@/lib/planning/timeline";
import {
  useContext,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type CSSProperties,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useChatStore } from "@/stores/chat";
import {
  CHAT_FOCUS_COMPOSER_EVENT,
  dispatchChatUiEvent,
} from "@/components/chat/ui-events";
import { Slider } from "@base-ui/react/slider";
import {
  BookOpen,
  CalendarPlus,
  ChevronRight,
  Clock,
  Copy,
  FolderOpen,
  Link2,
  List,
  ListTree,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { MarkdownEditor } from "@/components/editor/MarkdownEditor";
import { settingMarkdownProps } from "../setting-markdown";
import { wholeUnit } from "@/lib/planning/event-time-strip";
import { sameEvent } from "@/lib/planning/event-draft";
import { registerWorldlineEscape, worldlineEscapeOwner, type WorldlineEscapeOwner } from "@/lib/desktop/worldline-escape";
import { liveEscapeTop, liveLayerEditor } from "@/lib/desktop/live-escape";
import { openEntityRef } from "@/components/chat/entity-refs";
import type { EventEditorValue } from "./worldline/EventCardEditor";
import { CharacterHoverCard, characterHover } from "./worldline/CharacterHover";
import { stripDrag } from "./worldline/EventTimePicker";
import {NovelImportRecord} from '@/components/desktop/NovelImportRecord';
import { ReviewHistory } from "../ReviewHistory";
import { MarkdownPreview } from "@/components/editor/MarkdownPreview";
import { ScoreIndicator } from "@/components/score/ScoreIndicator";
import { buildTabId, useTabsStore } from "@/stores/tabs";
import {
  cardSchema,
  cardChapter,
  DEFAULT_CALENDAR,
  chapterProjection,
  children,
  eventSchema,
  findEvent,
  forkChangedCount,
  EVENT_CATEGORIES,
  planningSchema,
  planningUndoTarget,
  readingCards,
  resolveTime,
  refinementRange,
  tellingSchema,
  worldEvents,
  type Collection,
  type NarrativeCard,
  type PlanningData,
  type PlanningEvent,
  type PlanningOperation,
} from "@/lib/planning/domain";
import type { ContentPanelProps } from "../registry";
import s from "./planning.module.css";
import { Button } from "@/components/ui/button";
import { WorldlineHeader, type WorldlineSaveState } from "./worldline/WorldlineHeader";
import { EventCard, EventEditorContext, WorldlineCardContext, useMenuTriggerPointerGuard, type WorldlineCardContextValue } from "./worldline/EventCard";
import { EventTable, type RailMode } from "./worldline/EventTable";
import { EventTimeline, TimelineTreeNav, TimelineZoomLevelsContext, TimelineZoomNoteContext, ViewportRange, ViewportValue, ZoomNoteLine } from "./worldline/EventTimeline";
import { createViewportStore, createZoomNoteStore, type ViewportStore, type ZoomNoteStore } from "@/lib/planning/worldline-viewport";
import { renderProbe } from "@/lib/planning/render-probe";
import { registerDesktopCommandTarget } from "@/lib/desktop/command-runtime";
import { EventTreeNav, TreeResizer } from "./worldline/EventTree";
import { WorldlineLegend, WorldlineToolbar } from "./worldline/WorldlineToolbar";
import wl from "./worldline/worldline.module.css";
import { adapterFor, descendants, eventTree, filterEvents, matchEvent, searchTerms as toSearchTerms, railLevel, shiftSelection, tableLabelClasses, tableZoomBounds, tableZoomLevelAt, tableZoomModel, tableZoomStep, tableZoomView, TABLE_BUTTON_STEP, TABLE_WHEEL_STEP, type RailLevel, type ZoomLevel } from "@/lib/planning/worldline-layout";
import { materialRefSchema, MATERIAL_LABELS, MATERIAL_ROLE_LABELS, type MaterialRef } from "@/lib/material-reference";
import { useDesktopStore } from "@/stores/desktop";
import { SelectField, type SelectFieldOption, type SelectFieldProps } from "@/components/ui/select-field";
import { MenuItem, MenuRow, MenuSeparator, MenuSurface } from "@/components/ui/menu-surface";

type FormSelectProps = Omit<SelectFieldProps, "value" | "onValueChange"> & {
  name: string;
  defaultValue?: string;
  value?: string;
  onValueChange?(value: string): void;
};
/** SelectField for form-driven dialogs: keeps FormData and native required validation through the primitive, and matches native default selection. */
function FormSelect({ name, defaultValue, value: controlled, onValueChange, options, ...props }: FormSelectProps) {
  const [local, setLocal] = useState(defaultValue ?? options[0]?.value ?? "");
  const value = controlled ?? local;
  return (
    <SelectField
      {...props}
      name={name}
      options={options}
      value={value}
      onValueChange={(next) => {
        if (controlled === undefined) setLocal(next);
        onValueChange?.(next);
      }}
    />
  );
}


type View = {
  manuscriptPaths?: Record<string, import("@desktop/shared/novel-import").ImportParent[]>;
  version: number;
  data: PlanningData;
  characters: { id: string; name: string; avatarUrl: string | null }[];
  materials: { kind: MaterialRef["kind"]; id: string; title: string }[];
  readonly: boolean;
  history: { id: string; version: number; reason: string }[];
  proposals: { id: string; reason: string; snapshot: unknown }[];
};
async function read(novelId: string): Promise<View> {
  const r = await fetch(`/api/novels/${novelId}/planning`);
  const body = await r.json();
  if (!r.ok) throw Error(body.error);
  return { ...body, data: planningSchema.parse(body.data) };
}
const uid = () => crypto.randomUUID();
const EMPTY_CHARACTERS: { id: string; name: string; avatarUrl: string | null }[] = [];
/** docs/586 §4: the event-table zoom value shows the rail level. */
/** docs/602: the zoom model's folds and kept cards when it is not used (timeline view, zoom levels off). */
const EMPTY_TABLE_KEEP = { folded: new Set<string>() as ReadonlySet<string>, cards: new Set<string>() as ReadonlySet<string> };
const RAIL_LEVEL_NAME: Readonly<Record<RailLevel, string>> = { year: "年", month: "月", day: "日", half: "上下午", minute: "时分" };
/** docs/577 §9: importance 1–3 as shown to the author. */
const IMPORTANCE_LABELS = ["一般", "重要", "关键"] as const;
const buttonTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest(
    'button,input,select,textarea,summary,a,label,[role="menuitem"],[data-menu-surface],.monaco-editor',
  );
export function WorldlinePanel(props: ContentPanelProps) {
  return <PlanningWorkspace {...props} mode="world" />;
}
export function NarrativePanel(props: ContentPanelProps) {
  return <PlanningWorkspace {...props} mode="narrative" />;
}
export function OutlineProjectionPanel(props: ContentPanelProps) {
  return <PlanningWorkspace {...props} mode="projection" />;
}
/** docs/583: an open card collapses after the double-click interval so the second click still finds it. */
const COLLAPSE_DELAY_MS = 260;

/** Narrative card "⋯" menu: unified MenuSurface with its own open state and focus return. */
function NarrativeCardMenu({
  title,
  readonly,
  onQuote,
  onEdit,
  onExpand,
  onCopy,
  onMove,
  onDelete,
}: {
  title: string;
  readonly: boolean;
  onQuote(): void;
  onEdit(): void;
  onExpand(): void;
  onCopy(): void;
  onMove(): void;
  onDelete(): void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  useMenuTriggerPointerGuard(open, btn);
  const close = (next: boolean) => {
    setOpen(next);
    if (!next && document.activeElement instanceof Element && document.activeElement.closest("[data-menu-surface]"))
      btn.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-card-menu=""
        aria-label={`${title}更多操作`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={18} />
      </button>
      <MenuSurface
        open={open}
        onOpenChange={close}
        anchor={btn.current}
        side="bottom"
        align="end"
        aria-label={`${title}操作`}
      >
        <MenuItem icon={<MessageSquare />} onSelect={onQuote}>引用到对话</MenuItem>
        <MenuItem icon={<Pencil />} disabled={readonly} onSelect={onEdit}>编辑</MenuItem>
        <MenuItem icon={<FolderOpen />} onSelect={onExpand}>展开子卡片</MenuItem>
        <MenuItem icon={<Copy />} disabled={readonly} onSelect={onCopy}>复制</MenuItem>
        <MenuItem icon={<ListTree />} disabled={readonly} onSelect={onMove}>移动 / 调整层级</MenuItem>
        <MenuSeparator />
        <MenuItem icon={<Trash2 />} destructive disabled={readonly} onSelect={onDelete}>删除 / 取消分组</MenuItem>
      </MenuSurface>
    </>
  );
}

function PlanningWorkspace({
  novelId,
  refId,
  mode,
}: {
  novelId: string;
  refId?: string;
  mode: "world" | "narrative" | "projection";
}) {
  const desktopPlatform = useDesktopStore((state) => state.bootstrap?.platform);
  const focusRequest = useTabsStore((v) => v.panelFocus),
    consumeFocus = useTabsStore((v) => v.consumePanelFocus);
  const qc = useQueryClient(),
    storeOpenTab = useTabsStore((v) => v.openTab),
    query = useQuery({
      queryKey: ["planning", novelId],
      queryFn: () => read(novelId),
    });
  const [line, setLine] = useState(""),
    [world, setWorld] = useState(""),
    [parent, setParent] = useState<string | null>(null),
    [eventParent, setEventParent] = useState<string | null>(null),
    [view, setView] = useState(refId ? "chapters" : "cards"),
    [selected, setSelected] = useState<string[]>([]),
    [draft, setDraft] = useState<NarrativeCard | null>(null),
    [eventDraft, setEventDraft] = useState<PlanningEvent | null>(null),
    // docs/599 §2 / §12.5: the event the draft started from, and a child just made by 新建子事件 (R16).
    [draftBase, setDraftBase] = useState<PlanningEvent | null>(null),
    [freshChild, setFreshChild] = useState<{ id: string; createdVersion: number; undoTo: string | null } | null>(null),
    [editorPicker, setEditorPicker] = useState<string | null>(null),
    [editorNote, setEditorNote] = useState(""),
    [activePov, setActivePov] = useState<Record<string, string>>({}),
    [closed, setClosed] = useState<string[]>([]),
    [expandedChapters, setExpandedChapters] = useState<string[]>([]),
    [dialog, setDialog] = useState<{
      kind: string;
      id?: string;
      /** docs/584: several events for a batch delete. */
      ids?: string[];
      before?: string | null;
      volume?: string;
      rangeDraft?: { start: number; end: number | null };
    } | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    // docs/580 §7.1 (S9): save state kept apart from `message`, which also carries other notices.
    [saveState, setSaveState] = useState<WorldlineSaveState>("idle"),
    [endTimeMode, setEndTimeMode] = useState(false),
    [startUnit, setStartUnit] = useState(1),
    [durationUnit, setDurationUnit] = useState(1),
    [eventSelection, setEventSelection] = useState<string | null>(null),
    [timelineWidth, setTimelineWidth] = useState(800),
    [worldPopover, setWorldPopover] = useState<
      "periods" | "pending" | "continuing" | null
    >(null),
    [worldMoreOpen, setWorldMoreOpen] = useState(false),
    [table, setTable] = useState(false),
    [periods, setPeriods] = useState(true),
    [timeBase, setTimeBase] = useState(""),
    [mappingEdit, setMappingEdit] = useState(""),
    [changes, setChanges] = useState(true),
    [dragId, setDragId] = useState<string | null>(null),
    // docs/580 §1 interface state of the worldline redesign; never written to the work (WU-09e).
    [openCards, setOpenCards] = useState<ReadonlySet<string>>(new Set()),
    // docs/584 R2: timeline multi-selection; eventSelection stays the primary (detail button, tree highlight).
    [selectionRaw, setSelection] = useState<ReadonlySet<string>>(new Set()),
    [pinnedCard, setPinnedCard] = useState<string | null>(null),
    [foldedEvents, setFoldedEvents] = useState<ReadonlySet<string>>(new Set()),
    [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<PlanningEvent["category"]>>(new Set()),
    // docs/591: importance levels switched off in the legend (interface state, never written to the work).
    [hiddenImportance, setHiddenImportance] = useState<ReadonlySet<number>>(new Set()),
    [searchQuery, setSearchQuery] = useState(""),
    // docs/577 §12: hits follow the box 120ms after typing stops; clearing is immediate.
    [searchApplied, setSearchApplied] = useState(""),
    [hitIndex, setHitIndex] = useState(0),
    // docs/586 §1: event-table zoom in log scale around the reset scale (0 = reset); never rounded.
    [tableZoom, setTableZoom] = useState(0),
    // docs/588 §2: event-table rail mode; aligned by default, interface state only.
    [tableRail, setTableRail] = useState<RailMode>("aligned"),
    [treeOn, setTreeOn] = useState(true),
    // Dragged event-directory width, shared by both views; null keeps the CSS default (260px, 200px when narrow).
    [treeWidth, setTreeWidth] = useState<number | null>(null),
    [currentRow, setCurrentRow] = useState<string | null>(null);
  // docs/580 §7.2 / 581 WU-56c: one viewport store per panel is the only window state. PlanningWorkspace does not
  // subscribe to it (a pan never re-renders the workspace); the views, ruler, tree, status line and window-dependent
  // values subscribe themselves. setWindowRange keeps the old call shape and applies functional updates to the
  // store's current value, so no pending pan is ever overwritten.
  renderProbe("PlanningWorkspace");
  // docs/643: unique ids for the dialog and empty-state labels; two worldline tabs can be mounted at once.
  // Named apart from the module-level `uid()` id generator used by submitDialog.
  const dialogUid = useId();
  const viewport = useRef<ViewportStore>(null!);
  viewport.current ??= createViewportStore({ start: 0, span: 240 });
  // docs/592 §2.4: one zoom-note store per panel, like the viewport store.
  const zoomNote = useRef<ZoomNoteStore>(null!);
  zoomNote.current ??= createZoomNoteStore();
  type WindowValue = { start: number; span: number; y: number };
  // docs/584 R1: y (the plane's vertical offset) lives in the store with start and span.
  const setWindowRange = useCallback((next: WindowValue | ((v: WindowValue) => WindowValue)) => {
    const w = viewport.current.getSnapshot();
    const v = typeof next === "function" ? next({ start: w.start, span: w.span, y: w.y }) : next;
    viewport.current.setWindow({ start: v.start, span: v.span, y: v.y });
  }, []);
  const selectionRef = useRef<ReadonlySet<string>>(new Set());
  const openCardsRef = useRef(openCards);
  openCardsRef.current = openCards;
  const pendingCollapse = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const takePendingCollapse = () => {
    const p = pendingCollapse.current;
    if (p) clearTimeout(p.timer);
    pendingCollapse.current = null;
    return p;
  };
  useEffect(() => () => { if (pendingCollapse.current) clearTimeout(pendingCollapse.current.timer); }, []);
  const tableScroller = useRef<HTMLDivElement>(null),
    worldSearch = useRef<HTMLInputElement>(null),
    actions = useRef<{
      toggle(id: string, detail: number): void;
      select: WorldlineCardContextValue["onSelect"];
      expand(id: string): void;
      boxSelect(ids: string[], additive: boolean): void;
      clearSelection(): void;
      deleteSelection(): void;
      menu: WorldlineCardContextValue["onMenu"];
      drag(ev: React.PointerEvent, id: string): void;
      refs(e: PlanningEvent): ReactNode;
    }>(null!);
  const editor = useRef<HTMLDivElement>(null),
    timeline = useRef<HTMLDivElement>(null),
    pan = useRef<{ x: number; y: number; start: number; top: number } | null>(
      null,
    ),
    pointerInside = useRef(false),
    pointerSort = useRef<{
      id: string;
      x: number;
      y: number;
      moved: boolean;
      before: string | null | undefined;
    } | null>(null),
    suppressPeriodClick = useRef(false),
    newBefore = useRef<string | null>(null),
    initialFocusHandled = useRef<string | null>(null),
    worldBases = useRef(new Map<string, string>()),
    worldViews = useRef(
      new Map<string, { start: number; span: number; y: number }>(),
    );
  // docs/600: the event table follows the same zoom-level switch as the timeline (product default on).
  const zoomLevelsOn = useContext(TimelineZoomLevelsContext);
  const data = query.data?.data ?? planningSchema.parse({}),
    readonly = query.data?.readonly || busy,
    activeLine =
      data.lines.find((l) => l.id === line) ||
      data.lines.find((l) => l.primary) ||
      data.lines[0],
    activeWorld = data.worlds.find((w) => w.id === world) || data.worlds[0];
  const lineId = activeLine?.id ?? "",
    worldId = activeWorld?.id ?? "",
    siblings = children(data, lineId, parent);
  // docs/639: every calendar reader uses this one; a work without any worldline falls back to the default calendar.
  const activeCalendar = activeWorld?.calendar ?? data.worlds[0]?.calendar ?? DEFAULT_CALENDAR;
  const narrativePath: NarrativeCard[] = [];
  let ancestor = data.cards.find((c) => c.id === parent && c.line === lineId);
  while (ancestor && !narrativePath.some((c) => c.id === ancestor?.id)) {
    narrativePath.unshift(ancestor);
    const parentId = ancestor.parent;
    ancestor = data.cards.find((c) => c.id === parentId && c.line === lineId);
  }
  // docs/580 §5, §7: worldline redesign derived values (one tree for both views).
  const worldAllEvents = useMemo(() => (mode === "world" ? worldEvents(data, worldId) : []), [mode, data, worldId]),
    wTree = useMemo(() => eventTree(worldAllEvents, data), [worldAllEvents, data]),
    // docs/591: the tree the views draw. Hidden types and importance levels (with their whole groups) are left out, so
    // the table, the timeline and the event tree lay out only what is shown. Times still resolve against all of `data`.
    wViewEvents = useMemo(() => filterEvents(worldAllEvents, { hiddenTypes, hiddenImportance }), [worldAllEvents, hiddenTypes, hiddenImportance]),
    wViewTree = useMemo(() => (wViewEvents === worldAllEvents ? wTree : eventTree(wViewEvents, data)), [wViewEvents, worldAllEvents, wTree, data]),
    wFiltered = wViewEvents !== worldAllEvents,
    wShownIds = useMemo(() => new Set(wViewEvents.map((e) => e.id)), [wViewEvents]),
    // docs/584 R2: ids no longer in this world (deleted, other world) drop out of the selection.
    selection = useMemo<ReadonlySet<string>>(() => {
      const kept = [...selectionRaw].filter((id) => wTree.byId.has(id));
      return kept.length === selectionRaw.size ? selectionRaw : new Set(kept);
    }, [selectionRaw, wTree]),
    // docs/591 review P0-1: actions on the selection (delete, quote, group drag, count) use only the shown events; the
    // hidden ones stay selected and come back with the filter.
    shownSelection = useMemo<ReadonlySet<string>>(() => {
      if (!wFiltered) return selection;
      const kept = [...selection].filter((id) => wShownIds.has(id));
      return kept.length === selection.size ? selection : new Set(kept);
    }, [selection, wFiltered, wShownIds]),
    wAdapter = useMemo(() => adapterFor(data, worldId, timeBase || null), [data, worldId, timeBase]),
    // docs/600 §8.6 P2-5: with zoom levels on, the table can zoom out to level 6.
    wZoom = useMemo(() => tableZoomBounds(wViewTree, wAdapter, { levels: zoomLevelsOn }), [wViewTree, wAdapter, zoomLevelsOn]),
    wTerms = useMemo(() => toSearchTerms(searchApplied), [searchApplied]),
    wCharacters = query.data?.characters ?? EMPTY_CHARACTERS,
    wNames = useMemo(() => new Map(wCharacters.map((c) => [c.id, c.name])), [wCharacters]),
    wHits = useMemo(() => {
      if (!wTerms.length) return [] as string[];
      const ctx = { adapter: wAdapter, names: wNames, data };
      // docs/591: only shown events are hits, so the search never jumps to a hidden card.
      return [...wViewTree.byId.values(), ...wViewTree.pending].filter((n) => matchEvent(n.event, wTerms, ctx)).sort((x, y) => (x.start ?? Infinity) - (y.start ?? Infinity)).map((n) => n.id);
    }, [wTerms, wViewTree, wNames, wAdapter, data]),
    wHitSet = useMemo(() => new Set(wHits), [wHits]),
    // A search miss is the complement of the hit set, so the match runs once per query, not once per card. Legend
    // filters remove events from wViewTree instead of fading them (docs/591).
    wDimmed = useCallback((id: string) => wTerms.length > 0 && !wHitSet.has(id), [wTerms, wHitSet]),
    wFrozen = useMemo(() => new Set(activeWorld?.fork?.events.map((e) => e.id) ?? []), [activeWorld]),
    wCardContext = useMemo<WorldlineCardContextValue>(() => ({
      // docs/599: card actions are refused only for a read-only work; an in-flight save (the undo of a cancel) is
      // waited on by afterCancel, so the buttons stay enabled and the click is not lost.
      data, adapter: wAdapter, readonly: !!query.data?.readonly, novelId, characters: wCharacters, searchTerms: wTerms, frozen: wFrozen,
      onToggle: (id, detail) => actions.current.toggle(id, detail),
      onSelect: (id, detail, mods) => actions.current.select(id, detail, mods),
      onExpand: (id) => actions.current.expand(id),
      onSelectOnly: (id) => { setEventSelection(id); setPinnedCard(id); },
      onMenu: (action, id) => actions.current.menu(action, id),
      onStartTimeDrag: (ev, id) => actions.current.drag(ev, id),
      renderRefs: (e) => actions.current.refs(e),
      onOpenCharacter: (id, name) => openEntityRef({ kind: "character", id, name }, novelId),
    }), [data, wAdapter, query.data?.readonly, novelId, wCharacters, wTerms, wFrozen]);
  // docs/586 §1: event-table scale k = fit × exp(e), e clamped to the bounds of the current tree and calendar.
  // docs/602 §3 / §9.2: the zoom level (hysteresis from the last drawn level), the collapsed card scale and all-open
  // come from the zoom model; − / + and the wheel move to the next position that changes something (tableZoomStep).
  // docs/602 §12.1: the model sees what EventTable draws at each level: the user's folds and the kept cards (selected,
  // search hit, edited, open). Only the table view needs it (code review P3-2): elsewhere a levels-off model.
  const tableModelOn = table && zoomLevelsOn;
  const tableHit = tableModelOn ? (wHits[hitIndex] ?? null) : null, tableEditing = tableModelOn ? (eventDraft?.id ?? null) : null;
  const tableKeep = useMemo(() => {
    if (!tableModelOn) return EMPTY_TABLE_KEEP;
    const cards = new Set(openCards);
    for (const id of [eventSelection, tableHit, tableEditing]) if (id) cards.add(id);
    return { folded: foldedEvents, cards };
  }, [tableModelOn, openCards, eventSelection, tableHit, tableEditing, foldedEvents]);
  const tableLinear = table && zoomLevelsOn && tableRail === "linear";
  const wLabelClass = useMemo(() => (tableLinear ? tableLabelClasses(wViewTree, wAdapter) : undefined), [tableLinear, wViewTree, wAdapter]);
  const wTableModel = useMemo(
    () => tableZoomModel(wViewTree, wAdapter, wZoom, tableModelOn, tableKeep, { linear: tableLinear, labelClass: wLabelClass }),
    [wViewTree, wAdapter, wZoom, zoomLevelsOn, table, tableKeep, tableLinear, wLabelClass],
  );
  const drawnTableLevel = useRef<ZoomLevel>(0);
  const tableView = useMemo(() => {
    const m = wTableModel;
    const clamp = (e: number) => Math.min(m.hi, Math.max(m.lo, Number.isFinite(e) ? e : 0));
    const e = clamp(tableZoom),
      k = m.fit * Math.exp(e);
    const zl = tableZoomLevelAt(m, e, drawnTableLevel.current), v = tableZoomView(m, e, zl);
    const at = { e, level: zl };
    // Only the event table needs the step lookups (code review P3-1).
    const canIn = !table || tableZoomStep(m, tableRail, at, 1, TABLE_WHEEL_STEP) !== null,
      canOut = !table || tableZoomStep(m, tableRail, at, -1, TABLE_WHEEL_STEP) !== null;
    return { clamp, e, k, level: railLevel(k, wAdapter), zoomLevel: zl, cardScale: v.scale, allOpen: v.open, canIn, canOut };
  }, [wTableModel, wAdapter, tableZoom, tableRail, table]);
  useLayoutEffect(() => { drawnTableLevel.current = tableView.zoomLevel; });
  // Two wheel events before a render both step: each one from the e the previous one left (functional update).
  const tableStepLive = useRef({ m: wTableModel, rail: tableRail });
  tableStepLive.current = { m: wTableModel, rail: tableRail };
  const stepTable = (dir: 1 | -1, size: number) =>
    setTableZoom((prev) => {
      const { m, rail } = tableStepLive.current;
      const e = Math.min(m.hi, Math.max(m.lo, Number.isFinite(prev) ? prev : 0));
      return tableZoomStep(m, rail, { e, level: tableZoomLevelAt(m, e, drawnTableLevel.current) }, dir, size) ?? prev;
    });
  // Card callbacks are stable (actions ref), so they read the latest selection here.
  selectionRef.current = selection;
  useEffect(() => {
    // docs/641: the selection toolbar of an editor inside the card is a floating layer (a body-level portal): a press
    // on it is still a press inside the card being edited.
    const inside = (target: EventTarget | null) =>
      !!editor.current?.contains(target as Node) ||
      !!(target as Element | null)?.closest?.("[data-selection-ai-layer]");
    const down = (e: PointerEvent) => {
      pointerInside.current = inside(e.target);
    };
    const click = (e: MouseEvent) => {
      if ((e.target as Element).closest?.('[role="dialog"]')) return;
      if (
        !pointerInside.current &&
        !inside(e.target)
      ) {
        setDraft(null);
        // World events keep their draft while the canvas is inspected.
      }
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("click", click, true);
    };
  }, []);
  useEffect(() => {
    const tabId = buildTabId(
      mode === "world"
        ? "worldline"
        : mode === "narrative"
          ? "narrative"
          : "outline",
      novelId,
    );
    const target =
      focusRequest?.tabId === tabId ? focusRequest.settingId : refId;
    if (!target || !query.data) return;
    if (focusRequest?.tabId !== tabId && initialFocusHandled.current === refId)
      return;
    setMessage("");
    initialFocusHandled.current = refId ?? null;
    const d = query.data.data,
      card = d.cards.find((c) => c.id === target),
      chapter = d.chapters.find((c) => c.id === target);
    if (mode === "world") {
      const w = d.worlds.find(
        (w) =>
          w.id === target ||
          worldEvents(d, w.id).some(
            (e) => e.id === target || `${w.id}/${e.id}` === target,
          ),
      );
      if (w) {
        setWorld(w.id);
        const e = worldEvents(d, w.id).find(
          (e) => e.id === target || `${w.id}/${e.id}` === target,
        );
        if (e) {
          // docs/577 §6 / 580 §7.5: the whole tree is shown, so a deep link opens the ancestors and locates the
          // event in the current view. Marking the view as fitted keeps the first fit from overriding it.
          fittedViews.current.add(`${w.id}/root`);
          setEventParent(null);
          pendingLocate.current = e.id;
          setDeepLinkTick((n) => n + 1);
        }
      }
    } else if (card) {
      setLine(card.line);
      setParent(card.parent);
      setSelected([card.id]);
      setView("cards");
      if (focusRequest?.concept)
        setActivePov((v) => ({ ...v, [card.id]: focusRequest.concept! }));
    } else if (chapter) {
      setLine(chapter.line);
      setView("chapters");
    } else if (target === "chapters") setView("chapters");
    else if (d.lines.some((l) => l.id === target)) {
      setLine(target);
      setParent(null);
    }
    if (focusRequest?.tabId === tabId) consumeFocus(tabId);
  }, [refId, focusRequest, query.data, mode, novelId, consumeFocus]);
  useEffect(() => {
    const el = timeline.current;
    if (!el) return;
    // docs/580 §7.2: the timeline lane is the measured element; wheel zoom and pan live in EventTimeline (one
    // handler, through the viewport store).
    const resize = new ResizeObserver(() => setTimelineWidth(el.clientWidth));
    resize.observe(el);
    setTimelineWidth(el.clientWidth);
    return () => resize.disconnect();
  }, [mode, table, worldId, query.isPending]);
  useEffect(() => {
    if (!dialog) return;
    const prior = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[role="dialog"] button:not([role="combobox"])')?.focus(),
    );
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setDialog(null);
      }
      if (e.key === "Tab") {
        const nodes = [
          ...document.querySelectorAll<HTMLElement>(
            '[role="dialog"] button:not(:disabled),[role="dialog"] input:not(:disabled),[role="dialog"] select:not(:disabled),[role="dialog"] textarea:not(:disabled),[role="dialog"] a',
          ),
        ];
        if (!nodes.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", key);
      if (prior?.isConnected) prior.focus();
    };
  }, [dialog]);
  // docs/580 §7.5 / 581 WU-66i, WU-92: worldline.search belongs to the panel that holds the focus; each mounted panel
  // registers itself, so ⌘F in panel A only focuses A's search box.
  const worldPanel = useRef<HTMLDivElement>(null);
  const worldMoreBtn = useRef<HTMLButtonElement>(null);
  // Narrow panels (≤ 640px, worldline.module.css) show the tree as an overlay: it starts closed when the panel becomes
  // narrow and closes after it locates an event, so it never covers the cards or the editor by default.
  const narrowPanel = useRef(false);
  useEffect(() => {
    const el = worldPanel.current;
    if (!el) return;
    const check = () => {
      const narrow = el.clientWidth > 0 && el.clientWidth <= 640;
      if (narrow && !narrowPanel.current) setTreeOn(false);
      narrowPanel.current = narrow;
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    check();
    return () => ro.disconnect();
  }, [mode, worldId]);
  useEffect(() => {
    if (mode !== "world") return;
    return registerDesktopCommandTarget({
      owner: worldPanel,
      // A press on the body (focus left a closed picker) resolves to the last pointer target (worldline-escape.ts).
      accepts: (target) => (!!target && !!worldPanel.current?.contains(target)) || (!!escapeOwner.current && worldlineEscapeOwner(target)?.owner === escapeOwner.current),
      commands: {
        // docs/639: the empty state has no search box, so the command reports itself as unavailable there.
        "worldline.search": { enabled: () => !!worldSearch.current, run: () => { worldSearch.current?.focus(); worldSearch.current?.select(); } },
        // docs/599 §12.3 / §13.1: Escape layers of this panel; enabled only while this panel owns the press.
        "worldline.escape": {
          enabled: () => { const o = worldlineEscapeOwner(); return !!o && o.owner === escapeOwner.current; },
          run: () => { const o = worldlineEscapeOwner(); if (o && o.owner === escapeOwner.current) o.owner.run(o.target); },
        },
      },
    });
  }, [mode]);
  useEffect(() => {
    if (!searchQuery) { setSearchApplied(""); return; }
    const timer = setTimeout(() => setSearchApplied(searchQuery), 120);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const fittedViews = useRef(new Set<string>());
  const pendingLocate = useRef<string | null>(null);
  const [deepLinkTick, setDeepLinkTick] = useState(0);
  useEffect(() => {
    if (mode !== "world" || !query.data || !worldId) return;
    const key = `${worldId}/${eventParent ?? "root"}`;
    if (fittedViews.current.has(key)) return;
    fittedViews.current.add(key);
    if (eventParent) return;
    const times = worldEvents(query.data.data, worldId)
      .filter((e) => e.parent === null)
      .map((e) => resolveTime(query.data.data, e))
      .filter((t) => t.start !== null);
    // docs/572 R14: on a calendar with eras the first view fits the crowded stretch; 全貌 still shows everything.
    const world = query.data.data.worlds.find((w) => w.id === worldId);
    setWindowRange({
      ...(world?.calendar.eras.length ? fitDenseTimelineWindow : fitTimelineWindow)(
        times.map((t) => ({ start: t.start!, end: t.end })),
        Math.max(1, (timeline.current?.clientWidth ?? 800) - 28),
      ),
      y: 0,
    });
    // docs/584 R1: the first open centres the packed cards once the timeline knows their layout.
    viewport.current.requestCenter();
  }, [mode, worldId, eventParent, query.data]);
  // docs/599 §4.4: units fitted to the event when an edit starts (the old editor always began in hours).
  useEffect(() => {
    setEndTimeMode(false);
    setEditorPicker(null);
    const cal = activeWorld?.calendar;
    if (!eventDraft || !cal) { setStartUnit(1); setDurationUnit(1); return; }
    setStartUnit(wholeUnit(eventDraft.time.value, cal, 1));
    setDurationUnit(eventDraft.duration ? wholeUnit(eventDraft.duration, cal, 1) : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDraft?.id]);
  function worldTimeLabel(
    value: number,
    span = viewport.current.getSnapshot().span,
    precision?: PlanningEvent["time"]["precision"],
  ) {
    const base = activeWorld?.timeBases.find((b) => b.id === timeBase);
    if (!activeWorld) return "";
    const converted = base ? timeBaseValue(data, worldId, base, value) : value;
    return converted === null
      ? "未映射"
      : formatTime(
          converted,
          base?.calendar ?? activeCalendar,
          span * (base?.scale ?? 1),
          precision,
        );
  }
  function openTab(tab: Parameters<typeof storeOpenTab>[0]) {
    storeOpenTab(tab);
    if (tab.refId && ["worldline", "narrative"].includes(tab.type))
      useTabsStore.getState().requestPanelFocus(tab.id, tab.refId);
  }
  async function reviewChapter(id: string) {
    setBusy(true);
    setMessage("正在评审章纲…");
    try {
      const res = await fetch(`/api/novels/${novelId}/review/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "CHAPTER_OUTLINE", targetId: id }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "评审失败");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["reviews", novelId] }),
        qc.invalidateQueries({
          queryKey: ["score-report", "CHAPTER_OUTLINE", id],
        }),
        qc.invalidateQueries({ queryKey: ["chapter", id] }),
      ]);
      setMessage("章纲评审已完成");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  /** docs/599 §12.5: the HTTP status of the last save (409 = a newer version). */
  const lastSaveStatus = useRef(0);
  // docs/599 code review P1-1/P1-2: a save chained after another (cancel → undo → next action) runs in a closure from
  // before the first one, so busy and the expected version are read live, not from that render.
  const busyRef = useRef(false);
  async function save(
    operations: PlanningOperation[],
    extra?: Record<string, unknown>,
  ) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setSaveState("saving");
    setMessage("");
    try {
      const r = await fetch(`/api/novels/${novelId}/planning`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedVersion: qc.getQueryData<{ version?: number }>(["planning", novelId])?.version ?? query.data?.version ?? 0,
            operationId: uid(),
            operations,
            ...extra,
          }),
        }),
        result = await r.json();
      lastSaveStatus.current = r.status;
      if (!r.ok) throw Error(result.error);
      qc.setQueryData(["planning", novelId], { ...query.data, ...result });
      await Promise.all(
        [
          ["planning", novelId],
          ["outline", novelId],
          ["novels"],
          ["chapter"],
          ["story-workflow", novelId],
          ["story-sources", novelId],
        ].map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      setMessage("已保存");
      setSaveState("saved");
      return true;
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "保存失败，输入已保留",
      );
      setSaveState("failed");
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function put(collection: Collection, value: Record<string, unknown>) {
    return save([{ kind: "put", collection, value }]);
  }
  function selectCard(card: NarrativeCard, shift = false, tree = false) {
    if (
      shift &&
      selected.some((id) => {
        const n = data.cards.find((v) => v.id === id);
        return n?.line !== card.line || n.parent !== card.parent;
      })
    ) {
      setMessage("多选仅限同一叙事线、同一父层级");
      return;
    }
    setSelected((v) =>
      shift
        ? v.includes(card.id)
          ? v.filter((id) => id !== card.id)
          : [...v, card.id]
        : [card.id],
    );
    if (tree) {
      setLine(card.line);
      setParent(card.parent);
      setView("cards");
    }
  }
  function addCard(before: string | null = null) {
    if (!lineId) return;
    newBefore.current = before;
    setDraft(
      cardSchema.parse({
        id: uid(),
        line: lineId,
        parent,
        title: "未命名构思",
        order: siblings.length,
        tellings: [{ id: uid() }],
      }),
    );
  }
  function materialNotes(refs: MaterialRef[]) {
    return refs.length ? <div className={s.notice} aria-label="关联创作资料">{refs.map((ref, i) => <p key={`${ref.kind}:${ref.id}:${i}`}>{MATERIAL_LABELS[ref.kind]}「{query.data?.materials?.find(m => m.kind === ref.kind && m.id === ref.id)?.title ?? "资料已失效"}」· {MATERIAL_ROLE_LABELS[ref.role]}：<span data-text-preview>{ref.note}</span></p>)}</div> : null;
  }
  function chip(character: string | null, narrator = "待定") {
    const person = query.data?.characters.find((c) => c.id === character);
    return (
      <>
        <span className={s.avatar}>
          {person?.avatarUrl ? (
            <img src={person.avatarUrl} alt="" />
          ) : (
            person?.name.slice(0, 1) || "◌"
          )}
        </span>
        {person?.name || narrator}
      </>
    );
  }
  function treeNodes(p: string | null, l: string): React.ReactNode {
    return (
      <ul>
        {children(data, l, p).map((c) => (
          <li key={c.id}>
            <div className={s.row}>
              <button
                aria-label={`${closed.includes(c.id) ? "展开" : "折叠"}${c.title}`}
                onClick={() =>
                  setClosed((v) =>
                    v.includes(c.id)
                      ? v.filter((id) => id !== c.id)
                      : [...v, c.id],
                  )
                }
              >
                {children(data, l, c.id).length
                  ? closed.includes(c.id)
                    ? "›"
                    : "⌄"
                  : "·"}
              </button>
              <button
                className={selected.includes(c.id) ? s.selected : ""}
                aria-pressed={selected.includes(c.id)}
                onClick={(e) => selectCard(c, e.shiftKey, true)}
              >
                {c.title}
                {selected.includes(c.id) ? " ✓" : ""}
              </button>
            </div>
            {!closed.includes(c.id) && treeNodes(c.id, l)}
          </li>
        ))}
      </ul>
    );
  }
  function eventRefs(c: NarrativeCard) {
    const telling =
      c.tellings.find((t) => t.id === activePov[c.id]) || c.tellings[0];
    return (
      <div className={s.refs}>
        {telling.refs.map((r, i) => (
          <button
            key={i}
            onClick={() =>
              openTab({
                id: buildTabId("worldline", novelId),
                type: "worldline",
                novelId,
                refId: r.event,
                title: "世界线",
              })
            }
          >
            ◈ {data.worlds.find((w) => w.id === r.line)?.name} ·{" "}
            {findEvent(data, r.line, r.event)?.title}
          </button>
        ))}
      </div>
    );
  }
  function quotePlanning(
    titleOrItems: string | readonly (readonly [string, string])[],
    idOrKind: string,
    kind?: "世界事件" | "叙事卡片",
  ) {
    // docs/584 A2: several events quote at once, one line each, in the given order.
    const items = typeof titleOrItems === "string" ? [[titleOrItems, idOrKind] as const] : titleOrItems;
    const k = (typeof titleOrItems === "string" ? kind : idOrKind) as "世界事件" | "叙事卡片";
    const current = useChatStore.getState().draft;
    const quote = items.map(([title, id]) => `【${k}：${title}；ID=${id}；作品=${novelId}】请通过 getNovelPlanning 读取当前资料。`).join("\n");
    useChatStore.setState({
      draftNovelId: novelId,
      draft: current.trim() ? `${current.trimEnd()}\n${quote}` : quote,
    });
    dispatchChatUiEvent(CHAT_FOCUS_COMPOSER_EVENT);
    setMessage("已引用到对话输入框");
  }
  function renderCard(c: NarrativeCard, index: number) {
    const telling =
      c.tellings.find((t) => t.id === activePov[c.id]) || c.tellings[0];
    return (
      <article
        key={c.id}
        data-planning-card={c.id}
        className={`${s.card} ${selected.includes(c.id) ? s.selected : ""} ${dragId === c.id ? s.dragging : ""}`}
        tabIndex={0}
        aria-label={c.title}
        draggable={!readonly && !draft}
        onDragStart={(e) => {
          if (buttonTarget(e.target)) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.setData("text/plain", c.id);
          e.dataTransfer.effectAllowed = "move";
          setDragId(c.id);
        }}
        onDragEnd={() => setDragId(null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (dragId && dragId !== c.id)
            void save([
              { kind: "move", id: dragId, line: lineId, parent, before: c.id },
            ]);
          setDragId(null);
        }}
        onClick={(e) => {
          if (!buttonTarget(e.target) && window.getSelection()?.isCollapsed)
            selectCard(c, e.shiftKey);
        }}
        onDoubleClick={(e) => {
          if (!readonly && !buttonTarget(e.target))
            setDraft(structuredClone(c));
        }}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && e.key === " ") {
            e.preventDefault();
            selectCard(c, e.shiftKey);
          }
        }}
      >
        <div className={s.cardHead}>
          <span
            className={s.dragHandle}
            aria-label="拖动调整顺序"
            onPointerDown={(e) => {
              if (readonly || draft) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              pointerSort.current = {
                id: c.id,
                x: e.clientX,
                y: e.clientY,
                moved: false,
                before: undefined,
              };
            }}
            onPointerMove={(e) => {
              const drag = pointerSort.current;
              if (!drag) return;
              drag.moved ||=
                Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6;
              if (!drag.moved) return;
              setDragId(drag.id);
              const target = document
                .elementFromPoint(e.clientX, e.clientY)
                ?.closest<HTMLElement>(
                  "[data-drop-before],[data-planning-card]",
                );
              drag.before = target?.hasAttribute("data-drop-before")
                ? target.dataset.dropBefore || null
                : target?.dataset.planningCard;
            }}
            onPointerUp={() => {
              const drag = pointerSort.current;
              pointerSort.current = null;
              setDragId(null);
              if (
                drag?.moved &&
                drag.before !== undefined &&
                drag.before !== drag.id &&
                !(drag.before === null && siblings.at(-1)?.id === drag.id)
              )
                void save([
                  {
                    kind: "move",
                    id: drag.id,
                    line: lineId,
                    parent,
                    before: drag.before,
                  },
                ]);
            }}
            onPointerCancel={() => {
              pointerSort.current = null;
              setDragId(null);
            }}
          >
            ⠿
          </span>
          <input
            type="checkbox"
            aria-label={`选择${c.title}`}
            checked={selected.includes(c.id)}
            onChange={() => selectCard(c, true)}
          />
          <span>{String(index + 1).padStart(2, "0")}</span>
          <span>
            {
              { event: "事件描述", jump: "时间跳转", writing: "行文叙述" }[
                c.type
              ]
            }
          </span>
          <span>
            {data.chapters.find((ch) => ch.id === cardChapter(data, c))
              ?.title || "未分章"}
          </span>
          <NarrativeCardMenu
            title={c.title}
            readonly={readonly}
            onQuote={() => quotePlanning(c.title, c.id, "叙事卡片")}
            onEdit={() => setDraft(structuredClone(c))}
            onExpand={() => {
              setParent(c.id);
              setSelected([]);
            }}
            onCopy={() =>
              void save([
                {
                  kind: "copy",
                  id: c.id,
                  newId: uid(),
                  line: lineId,
                  parent,
                },
              ])
            }
            onMove={() => setDialog({ kind: "move", id: c.id })}
            onDelete={() => setDialog({ kind: "delete-card", id: c.id })}
          />
        </div>
        <h3>{c.title}</h3>
        <div className={s.pills}>
          {c.tellings.map((t) => (
            <button
              className={s.pill}
              aria-pressed={t.id === telling.id}
              key={t.id}
              onClick={() => setActivePov((v) => ({ ...v, [c.id]: t.id }))}
            >
              {chip(t.character, t.narrator)}
            </button>
          ))}
        </div>
        <p data-text-preview>{telling.intent}</p>
        {materialNotes(telling.materialRefs)}
        {c.jump && (
          <div className={s.notice}>
            ↪ {c.jump.kind} · {c.jump.destination}
            {c.jump.returnContext ? " · 结束后返回原叙述" : ""}
          </div>
        )}
        {eventRefs(c)}
        <div className={s.row}>
          <small className={s.muted}>{telling.reliability}</small>
          <button
            onClick={() => {
              setParent(c.id);
              setSelected([]);
            }}
          >
            {children(data, c.line, c.id).length
              ? `展开 ${children(data, c.line, c.id).length} 张子卡片`
              : "＋ 向下细化"}
          </button>
        </div>
        <details>
          <summary>本次披露与事实参照</summary>
          {telling.refs.map((r, i) => (
            <div key={i}>
              <p>披露：<span data-text-preview>{r.reveal}</span></p>
              <p className={s.muted}>暂不披露：<span data-text-preview>{r.withheld}</span></p>
              <details>
                <summary>作者事实</summary>
                <p data-text-preview>{findEvent(data, r.line, r.event)?.fact}</p>
              </details>
            </div>
          ))}
        </details>
      </article>
    );
  }
  async function submitCard() {
    if (!draft) return;
    const existing = data.cards.some((c) => c.id === draft.id),
      ops: PlanningOperation[] = [
        { kind: "put", collection: "cards", value: draft },
      ];
    if (!existing && newBefore.current)
      ops.push({
        kind: "move",
        id: draft.id,
        line: draft.line,
        parent: draft.parent,
        before: newBefore.current,
      });
    if (await save(ops)) setDraft(null);
  }
  function cardEditor() {
    if (!draft) return null;
    const index = Math.max(
        0,
        draft.tellings.findIndex((t) => t.id === activePov[draft.id]),
      ),
      t = draft.tellings[index],
      update = (patch: Partial<typeof t>) =>
        setDraft({
          ...draft,
          tellings: draft.tellings.map((v, i) =>
            i === index ? { ...v, ...patch } : v,
          ),
        });
    return (
      <div
        ref={editor}
        className={`${s.card} ${s.editing} ${s.editor}`}
        data-planning-editor="narrative"
      >
        <div className={s.row}>
          <SelectField
            ariaLabel="卡片类型"
            value={draft.type}
            onValueChange={(value) =>
              setDraft({
                ...draft,
                type: value as NarrativeCard["type"],
              })
            }
            options={[
              { value: "event", label: "事件描述" },
              { value: "jump", label: "时间跳转" },
              { value: "writing", label: "行文叙述" },
            ]}
          />
          <small>编辑中</small>
        </div>
        <input
          aria-label="卡片标题"
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <div className={s.pills}>
          {draft.tellings.map((v) => (
            <button
              key={v.id}
              className={s.pill}
              aria-pressed={t.id === v.id}
              onClick={() => setActivePov((p) => ({ ...p, [draft.id]: v.id }))}
            >
              {chip(v.character, v.narrator)}
            </button>
          ))}
          <button
            onClick={() => {
              const v = tellingSchema.parse({ id: uid() });
              setDraft({ ...draft, tellings: [...draft.tellings, v] });
              setActivePov((p) => ({ ...p, [draft.id]: v.id }));
            }}
          >
            ＋ 视角
          </button>
        </div>
        <div className={s.row}>
          <button
            disabled={index === 0}
            onClick={() => {
              const tellings = [...draft.tellings];
              [tellings[index - 1], tellings[index]] = [
                tellings[index],
                tellings[index - 1],
              ];
              setDraft({ ...draft, tellings });
            }}
          >
            视角前移
          </button>
          <button
            disabled={index === draft.tellings.length - 1}
            onClick={() => {
              const tellings = [...draft.tellings];
              [tellings[index], tellings[index + 1]] = [
                tellings[index + 1],
                tellings[index],
              ];
              setDraft({ ...draft, tellings });
            }}
          >
            视角后移
          </button>
        </div>
        <label>
          本视角
          <SelectField
            value={t.character || ""}
            onValueChange={(value) =>
              update({
                character: value || null,
                narrator:
                  query.data?.characters.find((p) => p.id === value)
                    ?.name || "全知旁白",
              })
            }
            options={[
              { value: "", label: "全知旁白 / 待定" },
              ...(query.data?.characters ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              })),
            ]}
          />
          <SelectField
            ariaLabel="本次表述"
            value={t.reliability}
            onValueChange={(value) =>
              update({ reliability: value as typeof t.reliability })
            }
            options={["客观事实", "角色有限事实", "人物推测", "可能不可靠"].map((v) => ({ value: v, label: v }))}
          />
          <button
            disabled={draft.tellings.length < 2}
            onClick={() =>
              setDraft({
                ...draft,
                tellings: draft.tellings.filter((v) => v.id !== t.id),
              })
            }
          >
            移除此视角
          </button>
        </label>
        <MarkdownEditor
          key={t.id}
          {...settingMarkdownProps(novelId, "planning-intent")}
          value={t.intent}
          onChange={(intent) => update({ intent })}
          placeholder="从这个视角讲什么…"
        />
        <details>
          <summary>引用与讲述设置</summary>
          <button
            onClick={() => setDialog({ kind: "shared-event" })}
            disabled={!data.worlds.length}
          >
            ＋ 创建共享事件
          </button>
          <label>
            来源
            <input
              value={t.source}
              onChange={(e) => update({ source: e.target.value })}
            />
          </label>
          {t.refs.map((r, i) => (
            <fieldset key={i}>
              <legend>{findEvent(data, r.line, r.event)?.title}</legend>
              <SelectField
                ariaLabel="本次引用表述"
                value={r.reliability || t.reliability}
                onValueChange={(value) =>
                  update({
                    refs: t.refs.map((v, j) =>
                      j === i
                        ? {
                            ...v,
                            reliability: value as typeof t.reliability,
                          }
                        : v,
                    ),
                  })
                }
                options={["客观事实", "角色有限事实", "人物推测", "可能不可靠"].map((k) => ({ value: k, label: k }))}
              />
              <label>
                本次披露
                <input
                  value={r.reveal}
                  onChange={(e) =>
                    update({
                      refs: t.refs.map((v, j) =>
                        j === i ? { ...v, reveal: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
              <label>
                暂不披露
                <input
                  value={r.withheld}
                  onChange={(e) =>
                    update({
                      refs: t.refs.map((v, j) =>
                        j === i ? { ...v, withheld: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
              <button
                onClick={() =>
                  update({ refs: t.refs.filter((_, j) => j !== i) })
                }
              >
                移除引用
              </button>
            </fieldset>
          ))}
          <SelectField
            ariaLabel="引用共享事件"
            value=""
            placeholder="＋ 引用事件"
            onValueChange={(value) => {
              const [line, event] = value.split("|");
              if (event)
                update({
                  refs: [
                    ...t.refs,
                    {
                      line,
                      event,
                      reveal: "",
                      withheld: "",
                      source: "作者构思",
                    },
                  ],
                });
            }}
            options={[
              { value: "", label: "＋ 引用事件" },
              ...data.worlds.flatMap((w) =>
                worldEvents(data, w.id).map((ev) => ({
                  value: `${w.id}|${ev.id}`,
                  label: `${w.name} · ${ev.title}`,
                })),
              ),
            ]}
          />
        </details>
        {draft.type === "jump" && (
          <fieldset>
            <legend>时间跳转</legend>
            <SelectField
              value={draft.jump?.kind || "回忆"}
              onValueChange={(value) =>
                setDraft({
                  ...draft,
                  jump: {
                    kind: value as NonNullable<
                      NarrativeCard["jump"]
                    >["kind"],
                    destination: draft.jump?.destination || "",
                    connection: null,
                    returnContext: !["穿越 / 虫洞", "同一历史回返"].includes(
                      value,
                    ),
                  },
                })
              }
              options={[
                "回忆",
                "预叙",
                "日记 / 史书",
                "穿越 / 虫洞",
                "同一历史回返",
              ].map((k) => ({ value: k, label: k }))}
            />
            <input
              aria-label="跳转目的地"
              value={draft.jump?.destination || ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  jump: {
                    kind: draft.jump?.kind || "回忆",
                    connection: draft.jump?.connection || null,
                    returnContext: draft.jump?.returnContext ?? true,
                    destination: e.target.value,
                  },
                })
              }
            />
            <SelectField
              ariaLabel="真实连接"
              value={draft.jump?.connection || ""}
              onValueChange={(value) =>
                setDraft({
                  ...draft,
                  jump: {
                    kind: draft.jump?.kind || "穿越 / 虫洞",
                    destination: draft.jump?.destination || "",
                    connection: value || null,
                    returnContext: false,
                  },
                })
              }
              placeholder="未关联真实连接"
              options={[
                { value: "", label: "未关联真实连接" },
                ...data.connections.map((c) => ({
                  value: c.id,
                  label: c.title,
                })),
              ]}
            />
          </fieldset>
        )}
        <label>
          归属章节
          <SelectField
            value={draft.chapter || ""}
            onValueChange={(value) =>
              setDraft({
                ...draft,
                chapter: value || null,
                wordBudget: value ? draft.wordBudget : null,
              })
            }
            placeholder="未分章"
            options={[
              { value: "", label: "未分章" },
              ...data.chapters
                .filter((c) => c.line === draft.line)
                .map((c) => ({ value: c.id, label: c.title })),
            ]}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.narrateSummary}
            onChange={(e) =>
              setDraft({ ...draft, narrateSummary: e.target.checked })
            }
          />
          先讲本层概要，再讲细节
        </label>
        <div className={s.footer}>
          <button onClick={() => setDraft(null)}>取消</button>
          <button disabled={readonly} onClick={() => void submitCard()}>
            保存卡片
          </button>
        </div>
      </div>
    );
  }
  function renderChapters(projection = false) {
    const chapters = data.chapters.filter((c) => c.line === lineId),
      actual = readingCards(data, lineId);
    const paths = query.data?.manuscriptPaths;
    const imported = data.volumes.some(v => v.line === lineId && paths?.[v.id]);
    const showUnfiled = !imported || chapters.some(ch => !ch.volume);
    return (
      <>
        <div className={s.toolbar}>
          <strong>{projection ? "大纲 · 只读投影" : "卷章大纲"}</strong>
          {projection&&<NovelImportRecord novelId={novelId} outlineOnly/>}
          {projection ? (
            <button
              onClick={() =>
                openTab({
                  id: buildTabId("narrative", novelId),
                  type: "narrative",
                  novelId,
                  refId: refId || chapters[0]?.id || "chapters",
                  title: "叙事线 · 卷章大纲",
                })
              }
            >
              前往叙事线 · 卷章大纲
            </button>
          ) : (
            <>
              <button
                disabled={readonly}
                onClick={() => setDialog({ kind: "volume" })}
              >
                ＋ 卷
              </button>
              <button
                disabled={readonly}
                onClick={() => setDialog({ kind: "chapter" })}
              >
                ＋ 章
              </button>
            </>
          )}
        </div>
        {[
          ...data.volumes.filter((v) => v.line === lineId),
          ...(showUnfiled ? [{ id: "", title: "未分卷", summary: "", order: Number.MAX_SAFE_INTEGER }] : []),
        ]
          .sort((a, b) => a.order - b.order)
          .map((v, volumeIndex) => {
            const path = paths?.[v.id]
            const title = path?.at(-1)?.title ?? v.title
            const label = path ? path.map(p => p.title).join(" › ") || "正文"
              : v.id ? `第${chineseOrdinal(volumeIndex + 1)}卷 · ${v.title}` : v.title
            const count = chapters.filter(ch => (ch.volume || "") === v.id).length
            return (
            <section
              key={v.id}
              className={s.volume}
              aria-label={label}
            >
              {(!projection || path?.length !== 0 || v.summary) && <div className={s.volumeHead}>
                <div>
                  {path?.length !== 0 && <>
                    {path?.length !== 1 && <span className={s.volumeNumber}>
                      {path ? path[0].title : v.id ? `第${chineseOrdinal(volumeIndex + 1)}卷` : "待整理"}
                    </span>}
                    <h2>{title}</h2>
                  </>}
                  <p className={s.muted}>
                    {path?.length !== 0 && (path ? count + " 个条目" : count + " 章")}
                    {v.summary && <>{path?.length !== 0 && " · "}<span data-text-preview>{v.summary}</span></>}
                  </p>
                </div>
                <div className={s.row}>
                  {!projection && v.id && path?.length !== 0 && (
                    <button
                      disabled={readonly}
                      onClick={() => setDialog({ kind: "volume", id: v.id })}
                    >
                      修改卷
                    </button>
                  )}
                  {!projection && (
                    <button
                      disabled={readonly}
                      onClick={() =>
                        setDialog({ kind: "chapter", volume: v.id })
                      }
                    >
                      ＋ 添加章节
                    </button>
                  )}
                </div>
              </div>}
              {chapters
                .filter(
                  (ch) =>
                    (ch.volume || "") === v.id &&
                    (!refId || mode !== "projection" || ch.id === refId),
                )
                .sort((a, b) => a.order - b.order)
                .map((ch) => {
                  const p = chapterProjection(data, ch.id);
                  return (
                    <section
                      key={ch.id}
                      className={s.chapter}
                      data-planning-chapter={ch.id}
                      onDoubleClick={(e) => {
                        if (!projection && !buttonTarget(e.target))
                          setExpandedChapters((ids) =>
                            ids.includes(ch.id)
                              ? ids.filter((id) => id !== ch.id)
                              : [...ids, ch.id],
                          );
                      }}
                    >
                      <div className={s.row}>
                        <h3>{path?.length === 0 && ch.title === "未分章正文" ? "正文" : ch.title}</h3>
                        {!projection && (
                          <button
                            disabled={readonly}
                            onClick={() =>
                              setDialog({ kind: "chapter", id: ch.id })
                            }
                          >
                            修改章节
                          </button>
                        )}
                        <button
                          onClick={() =>
                            openTab({
                              id: buildTabId("chapter-content", novelId, {
                                refId: ch.id,
                              }),
                              type: "chapter-content",
                              novelId,
                              refId: ch.id,
                              title: ch.title,
                            })
                          }
                        >
                          正文
                        </button>
                      </div>
                      {projection ? (
                        <>
                          <p className={s.muted}>
                            本章字数 {ch.wordMin}～{ch.wordBudget} 字 · 来自{" "}
                            {activeLine?.name}
                          </p>
                          <button
                            disabled={readonly}
                            onClick={() => void reviewChapter(ch.id)}
                          >
                            AI 评审章纲
                          </button>
                          <details>
                            <summary>章纲评审记录</summary>
                            <ReviewHistory
                              novelId={novelId}
                              targetType="CHAPTER_OUTLINE"
                              targetId={ch.id}
                            />
                          </details>
                          <ScoreIndicator
                            novelId={novelId}
                            targetType="CHAPTER_OUTLINE"
                            targetId={ch.id}
                          />
                          <div style={{ minHeight: 180 }}>
                            <MarkdownPreview
                              source={p.outline || "尚未分配叙事卡片"}
                            />
                          </div>
                        </>
                      ) : (
                        <BudgetForm
                          key={`${ch.id}:${query.data?.version}`}
                          title={ch.title}
                          budget={ch.wordBudget}
                          minimum={ch.wordMin}
                          chapterId={ch.id}
                          expanded={expandedChapters.includes(ch.id)}
                          onToggle={() =>
                            setExpandedChapters((ids) =>
                              ids.includes(ch.id)
                                ? ids.filter((id) => id !== ch.id)
                                : [...ids, ch.id],
                            )
                          }
                          allCards={p.allCards}
                          cards={p.cards}
                          disabled={!!readonly}
                          onSave={(wordMin, wordBudget, allocations) =>
                            save([
                              {
                                kind: "put",
                                collection: "chapters",
                                value: { id: ch.id, wordMin, wordBudget },
                              },
                              ...allocations.map((a) => ({
                                kind: "put" as const,
                                collection: "cards" as const,
                                value: a,
                              })),
                            ])
                          }
                          onLocate={(c) => selectCard(c, false, true)}
                        />
                      )}
                    </section>
                  );
                })}
            </section>
          )})}
        {!projection && (
          <section className={s.chapter}>
            <h3>未分章</h3>
            {actual
              .filter((c) => !cardChapter(data, c))
              .map((c) => (
                <div key={c.id} className={s.chapterRow}>
                  <span>{c.title}</span>
                  <SelectField
                    ariaLabel={`为${c.title}分配章节`}
                    value=""
                    placeholder="分配卷章…"
                    disabled={readonly}
                    onValueChange={(value) => {
                      void put("cards", {
                        id: c.id,
                        chapter: value || null,
                      });
                    }}
                    options={[
                      { value: "", label: "分配卷章…" },
                      ...chapters.map((ch) => ({ value: ch.id, label: ch.title })),
                    ]}
                  />
                  <button onClick={() => selectCard(c, false, true)}>
                    定位卡片
                  </button>
                </div>
              ))}
          </section>
        )}
      </>
    );
  }
  function eventReferences(e: PlanningEvent, disabled = false) {
    return (
      <div className={s.refs}>
        {data.cards.flatMap((c) =>
          c.tellings
            .filter((t) =>
              t.refs.some((r) => r.line === worldId && r.event === e.id),
            )
            .map((t) => (
              <button
                disabled={disabled}
                key={`${c.id}/${t.id}`}
                onClick={() => {
                  openTab({
                    id: buildTabId("narrative", novelId),
                    type: "narrative",
                    novelId,
                    refId: c.id,
                    title: "叙事线",
                  });
                  useTabsStore
                    .getState()
                    .requestPanelFocus(
                      buildTabId("narrative", novelId),
                      c.id,
                      t.id,
                    );
                }}
              >
                {data.lines.find((l) => l.id === c.line)?.name} · {c.title} ·{" "}
                {t.narrator}
              </button>
            )),
        )}
      </div>
    );
  }
  const temporalDrag = useRef<{
    collection: "events" | "periods";
    id: string;
    x: number;
    edge: "move" | "start" | "end";
    delta: number;
    /** docs/584 A3: a multi-selection moved together. */
    group?: string[];
  } | null>(null);
  const [timePreview, setTimePreview] = useState<{
    id: string;
    delta: number;
    edge: "move" | "start" | "end";
    /** Every event the preview shifts (moved + anchored to them, transitively). */
    follows?: ReadonlySet<string>;
  } | null>(null);
  const cancelDragRef = useRef<() => void>(() => {});
  /** A press on a title records a pending drag; it is a live drag only once it moved (a click or double click leaves a
   * stale record in the event table, where no pointerup clears it). */
  const dragLive = () => !!temporalDrag.current?.delta;
  const cancelTemporalDrag = () => cancelDragRef.current();
  useEffect(() => {
    const cancel = () => {
      const origin = pan.current;
      if (origin) setWindowRange((v) => ({ ...v, start: origin.start, y: -origin.top }));
      pan.current = null;
      temporalDrag.current = null;
      setTimePreview(null);
    };
    cancelDragRef.current = cancel;
    // docs/599 P2-I: a handled Escape is marked, so the edit layer below does not also run.
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragLive()) { cancel(); e.preventDefault(); }
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("keydown", key);
    };
  }, []);
  function startTimeDrag(
    e: React.PointerEvent,
    collection: "events" | "periods",
    id: string,
    edge: "move" | "start" | "end",
    group?: string[],
  ) {
    if (
      readonly ||
      eventDraft ||
      !data[collection].some((e) => e.id === id && e.line === worldId)
    )
      return;
    if (group && group.some((g) => wFrozen.has(g))) { setMessage("所选事件中有冻结前史，不能整体调整时间"); return; }
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressPeriodClick.current = false;
    temporalDrag.current = { collection, id, x: e.clientX, edge, delta: 0, group };
  }
  async function finishTimeDrag() {
    const drag = temporalDrag.current;
    temporalDrag.current = null;
    setTimePreview(null);
    if (
      !drag ||
      Math.abs(drag.delta) <
        (viewport.current.getSnapshot().span * 5) / Math.max(1, timelineWidth - 28)
    )
      return;
    suppressPeriodClick.current = true;
    if (drag.collection === "events" && drag.group) {
      // docs/584 A3: one save for the whole selection; anchored events follow their anchors without a put.
      const { moved } = shiftSelection(data, drag.group, drag.delta);
      if (moved.length > 200) { setMessage("一次最多调整 200 个事件"); return; }
      await save(moved.map((value) => ({ kind: "put" as const, collection: "events" as const, value })));
      return;
    }
    if (drag.collection === "events") {
      const original = data.events.find(
        (e) => e.id === drag.id && e.line === worldId,
      );
      if (!original) return;
      const next = {
        ...original,
        time: {
          ...original.time,
          value: original.time.value + (drag.edge === "end" ? 0 : drag.delta),
          end:
            original.time.kind === "window" &&
            original.time.end !== null &&
            drag.edge === "move"
              ? original.time.end + drag.delta
              : original.time.end,
        },
        duration:
          original.duration === null
            ? null
            : original.duration +
              (drag.edge === "move"
                ? 0
                : drag.edge === "end"
                  ? drag.delta
                  : -drag.delta),
      };
      if (!(await put("events", next))) setEventDraft(next);
    } else {
      const p = data.periods.find(
        (p) => p.id === drag.id && p.line === worldId,
      );
      if (!p) return;
      if (
        !(await put("periods", {
          id: p.id,
          start: p.start + (drag.edge === "end" ? 0 : drag.delta),
          end:
            p.end === null
              ? null
              : p.end + (drag.edge === "start" ? 0 : drag.delta),
        }))
      )
        setDialog({
          kind: "period",
          id: p.id,
          rangeDraft: {
            start: p.start + (drag.edge === "end" ? 0 : drag.delta),
            end:
              p.end === null
                ? null
                : p.end + (drag.edge === "start" ? 0 : drag.delta),
          },
        });
    }
  }
  function navigateWorldParent(next: string | null, nextWorld = worldId) {
    worldViews.current.set(`${worldId}/${eventParent ?? "root"}`, { ...viewport.current.getSnapshot() });
    if (eventDraft) {
      setMessage("请先保存或取消当前事件编辑，输入已保留。");
      return;
    }
    worldBases.current.set(worldId, timeBase);
    if (nextWorld !== worldId)
      setTimeBase(worldBases.current.get(nextWorld) ?? "");
    setEventSelection(null);
    setWorldPopover(null);
    setWorld(nextWorld);
    setEventParent(next);
    const saved = worldViews.current.get(`${nextWorld}/${next ?? "root"}`);
    const event = next ? findEvent(data, nextWorld, next) : null;
    const time = event ? resolveTime(data, event) : null;
    const scope = refinementRange(data, nextWorld, next);
    setWindowRange(
      saved ?? {
        start: scope?.start ?? time?.start ?? 0,
        span: Math.max(
          1,
          scope
            ? scope.end - scope.start
            : time?.end !== null &&
                time?.start !== null &&
                time?.end !== undefined &&
                time?.start !== undefined
              ? time.end - time.start
              : 240,
        ),
        y: 0,
      },
    );
    setSelection(new Set());
  }
  const findWorldEvent = (id: string) => worldAllEvents.find((e) => e.id === id);
  // docs/599 P2-3: a stable fold callback, so typing in the editing card does not re-render every card (EventCard memo).
  const toggleFold = useCallback((id: string) => setFoldedEvents((v) => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  // ---------- docs/599: in-place edit form — draft lifecycle ----------
  const draftPlaced = (() => {
    if (!eventDraft) return false;
    try { return resolveTime(data, eventDraft).start !== null; } catch { return false; }
  })();
  const standaloneDraft = !!eventDraft && (!worldAllEvents.some((e) => e.id === eventDraft.id) || (wFiltered && !wShownIds.has(eventDraft.id)) || (!table && !draftPlaced));
  const editingCardRef = useRef<HTMLElement | null>(null);
  const cancelPending = useRef<Promise<void> | null>(null);
  const selectTitleId = useRef<string | null>(null);
  const draftRef = useRef(eventDraft);
  draftRef.current = eventDraft;
  // Listeners registered once read the live values through refs (cancel runs from window listeners).
  const freshRef = useRef(freshChild), baseRef = useRef(draftBase), cancelRef = useRef<() => Promise<void>>(() => Promise.resolve());
  freshRef.current = freshChild;
  baseRef.current = draftBase;
  const startEdit = (e: PlanningEvent, opts: { fresh?: { createdVersion: number; undoTo: string | null }; selectTitle?: boolean } = {}) => {
    setMessage("");
    setEditorNote("");
    setEventDraft(structuredClone(e));
    setDraftBase(structuredClone(e));
    setFreshChild(opts.fresh ? { id: e.id, ...opts.fresh } : null);
    selectTitleId.current = opts.selectTitle ? e.id : null;
  };
  const clearEdit = () => {
    setEventDraft(null); setDraftBase(null); setFreshChild(null); setEditorPicker(null); setEditorNote(""); setMessage("");
    selectTitleId.current = null;
  };
  /** docs/599 §5.1 / §12.5 / §13.3: 取消 / Esc / click outside. The edit state clears at once; an untouched new child is
   * then undone (restore to the version before it, or a delete if the work changed since). */
  function cancelEventEdit() {
    const d = draftRef.current;
    if (!d) return Promise.resolve();
    const fc = freshRef.current, base = baseRef.current;
    const fresh = fc && fc.id === d.id && base && sameEvent(d, base) ? fc : null;
    clearEdit();
    if (!fresh) return Promise.resolve();
    const parentId = d.parent;
    const finish = (ok: boolean) => {
      if (!ok) return;
      setMessage("未修改的新子事件已移除");
      const p = parentId ? findWorldEvent(parentId) : null;
      if (p && !worldAllEvents.some((x) => x.parent === p.id && x.id !== d.id)) {
        setFoldedEvents((v) => { if (!v.has(p.id)) return v; const n = new Set(v); n.delete(p.id); return n; });
        requestAnimationFrame(() => flashCard(worldPanel.current, p.id));
      }
    };
    const run = (async () => {
      const del = () => save([{ kind: "delete", collection: "events", id: d.id }]);
      let ok = false;
      if (fresh.undoTo && qc.getQueryData<{ version?: number }>(["planning", novelId])?.version === fresh.createdVersion) {
        ok = await save([], { action: "restore", snapshotId: fresh.undoTo });
        if (!ok && lastSaveStatus.current === 409) {
          const r = await query.refetch();
          const still = r.data?.data.events.find((x) => x.id === d.id && x.line === d.line);
          if (still && sameEvent(still, d)) ok = await del();
        }
      } else ok = await del();
      finish(ok);
    })().finally(() => { if (cancelPending.current === run) cancelPending.current = null; });
    cancelPending.current = run;
    return run;
  }
  cancelRef.current = cancelEventEdit;
  /** Leave the current edit, wait for its undo, then act (§13.3 afterCancel; keyboard and pointer alike). */
  async function afterCancel(action: () => void | Promise<unknown>) {
    if (draftRef.current) cancelEventEdit();
    if (cancelPending.current) await cancelPending.current;
    await action();
  }
  async function saveEventDraft() {
    if (cancelPending.current) await cancelPending.current;
    const d = draftRef.current;
    if (!d) return;
    if (!d.title.trim()) { setMessage("请填写事件名称。"); return; }
    if (d.duration !== null && d.duration < 0) { setMessage("结束时间不能早于开始时间，请调整后再保存。"); return; }
    if (d.time.kind === "window" && (d.time.end === null || d.time.end < d.time.value)) { setMessage("时间窗口结束不能早于开始。"); return; }
    if (await put("events", d)) { clearEdit(); revealEvent(d); }
  }
  /** docs/599 §6.2 / §12.4: 新建子事件 saves the child at once and opens it in edit with the title selected. A parent
   * without a complete range gets an unplaced child (the domain refuses a placed one). */
  async function createChild(parent: PlanningEvent) {
    const r = resolveTime(data, parent);
    const placed = r.start !== null && r.windowEnd === null && (r.end !== null || parent.duration === 0);
    const child = eventSchema.parse({
      id: uid(), line: worldId, parent: parent.id, title: "未命名事件",
      time: { kind: placed ? "exact" : "unknown", anchor: parent.id, boundary: "start", value: 0 }, duration: 0,
    });
    if (!(await put("events", child))) return;
    const after = qc.getQueryData<typeof query.data>(["planning", novelId]) ?? query.data;
    const createdVersion = after?.version ?? 0;
    const undoTo = after?.history.find((h) => h.version === createdVersion - 1)?.id ?? null;
    setFoldedEvents((v) => { if (!v.has(parent.id)) return v; const n = new Set(v); n.delete(parent.id); return n; });
    setOpenCards((v) => (v.has(parent.id) ? v : new Set(v).add(parent.id)));
    revealEvent(child);
    startEdit(child, { fresh: { createdVersion, undoTo }, selectTitle: true });
    setMessage(`已在「${parent.title}」下新建子事件`);
    if (!placed) setEditorNote("父事件时间范围未定，子事件暂为待定位；父事件时间确定后才能为子事件设定时间。");
  }
  const editorValue = useMemo<EventEditorValue | null>(() => {
    if (!eventDraft || !activeWorld) return null;
    return {
      novelId,
      draft: eventDraft,
      setDraft: (update) => setEventDraft((v) => (v ? update(v) : v)),
      units: { start: startUnit, duration: durationUnit, endMode: endTimeMode },
      setUnits: (p) => { if (p.start !== undefined) setStartUnit(p.start); if (p.duration !== undefined) setDurationUnit(p.duration); if (p.endMode !== undefined) setEndTimeMode(p.endMode); },
      message: message && message !== "已保存" && !message.startsWith("已在「") && message !== "未修改的新子事件已移除" ? message : "",
      note: editorNote,
      busy,
      anchors: worldAllEvents.filter((x) => x.id !== eventDraft.id).map((x) => ({ id: x.id, title: x.title })),
      calendar: activeWorld.calendar,
      data,
      adapter: wAdapter,
      characters: wCharacters,
      picker: editorPicker,
      setPicker: setEditorPicker,
      cardRef: editingCardRef,
      selectTitle: selectTitleId.current === eventDraft.id,
      onSave: () => { void saveEventDraft(); },
      onCancel: () => { void cancelEventEdit(); },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novelId, eventDraft, activeWorld, startUnit, durationUnit, endTimeMode, message, editorNote, busy, worldAllEvents, data, wAdapter, wCharacters, editorPicker]);
  // docs/599 acceptance 1: an open picker of the editing card closes on a press anywhere outside it (inside the card
  // too); the edit stays unless the press is also outside the card (click-outside, §12.2). Its own trigger toggles it.
  useEffect(() => {
    if (!editorPicker) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.("[data-menu-surface]")) return;
      const card = editingCardRef.current;
      if (!card || !t?.closest) return;
      if (t.closest('[role="dialog"],[role="alertdialog"]')) return;
      const pop = card.querySelector('[aria-haspopup="true"][aria-expanded="true"]')?.parentElement;
      if (pop?.contains(t)) return;
      // SelectField opens its listbox in a body portal; a press inside it belongs to the picker that owns the trigger.
      if (t.closest('[data-slot="select-content"]') && card.querySelector('[role="combobox"][aria-expanded="true"]')) return;
      setEditorPicker(null);
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [editorPicker]);
  // §13.1: focus moves into the card on entering edit (Esc then resolves to this panel even in the event table).
  useEffect(() => {
    if (!eventDraft?.id) return;
    const frame = requestAnimationFrame(() => {
      if (selectTitleId.current === eventDraft.id) return;
      const el = editingCardRef.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [eventDraft?.id]);
  // ---------- docs/599 §12.2 / §13.2 / §13.4: click outside and Escape ----------
  const escapeRef = useRef<(target: HTMLElement) => boolean>(() => false);
  const escapeOwner = useRef<WorldlineEscapeOwner | null>(null);
  /** Escape layers: drag → hover card → 「…」 menu → picker → search box with text → cancel edit. Returns handled. */
  escapeRef.current = (target) => {
    if (stripDrag.active()) { stripDrag.cancel(); return true; }
    if (dragLive()) { cancelTemporalDrag(); return true; }
    if (characterHover.isOpen()) { characterHover.close(); return true; }
    // A menu surface closes itself on Escape through its own capture listener; do not fall through to cancelling the edit.
    if (document.querySelector("[data-menu-surface]")) return true;
    if (editorPicker) {
      const host = editingCardRef.current?.querySelector<HTMLElement>('[aria-haspopup="true"][aria-expanded="true"]');
      setEditorPicker(null);
      host?.focus({ preventScroll: true });
      return true;
    }
    const sb = target.closest<HTMLElement>("[data-worldline-search]");
    if (sb && searchQuery) { setSearchQuery(""); return true; }
    if (liveEscapeTop(target)) return false;
    if (draftRef.current) { void cancelRef.current(); return true; }
    return false;
  };
  const wantsEscape = (target: HTMLElement) =>
    stripDrag.active() || dragLive() || characterHover.isOpen() || !!editorPicker || (!!draftRef.current && !liveEscapeTop(target)) ||
    !!document.querySelector("[data-menu-surface]") ||
    (!!target.closest("[data-worldline-search]") && !!searchQuery);
  const wantsRef = useRef(wantsEscape);
  wantsRef.current = wantsEscape;
  useEffect(() => {
    if (mode !== "world") return;
    const owner = { panel: () => worldPanel.current, wants: (t: HTMLElement) => wantsRef.current(t), run: (t: HTMLElement) => { escapeRef.current(t); } };
    escapeOwner.current = owner;
    const removeOwner = registerWorldlineEscape(owner);
    // Without the desktop Controller (and inside listboxes, which it skips), the page handles Escape itself.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      const t = (e.target instanceof HTMLElement && e.target !== document.body ? e.target : null) ?? (worldPanel.current?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null);
      const inPanel = t ? worldPanel.current?.contains(t) : !!draftRef.current;
      if (!inPanel) return;
      if (escapeRef.current(t ?? worldPanel.current!)) e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => { removeOwner(); window.removeEventListener("keydown", key); };
  }, [mode]);
  useEffect(() => {
    if (mode !== "world") return;
    let press: { inside: boolean; x: number; y: number } | null = null;
    const inside = (t: EventTarget | null) => {
      const el = t as Element | null;
      if (!el?.closest) return false;
      if (el.closest('[role="dialog"],[role="alertdialog"],[data-character-hover],[data-menu-surface]')) return true;
      // The selection toolbar and the diagram dropdown are rendered in body portals.
      const card = editingCardRef.current;
      if (card?.contains(liveLayerEditor(el))) return true;
      if (el.closest('[role="menu"][data-live-widget]') && card?.querySelector('[data-live-widget][role="toolbar"] [aria-expanded="true"]')) return true;
      if (el.closest('[data-slot="select-content"]') && card?.querySelector('[role="combobox"][aria-expanded="true"]')) return true;
      return !!card?.contains(el);
    };
    // §13.9: a press on a scrollbar of a scrolling element is not a click outside.
    const onScrollbar = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || !(el instanceof HTMLElement)) return false;
      const r = el.getBoundingClientRect();
      return (el.scrollHeight > el.clientHeight && e.clientX - r.left >= el.clientWidth) || (el.scrollWidth > el.clientWidth && e.clientY - r.top >= el.clientHeight);
    };
    const down = (e: PointerEvent) => {
      press = draftRef.current && e.button === 0 && !onScrollbar(e) ? { inside: inside(e.target), x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p || p.inside || e.button !== 0 || !draftRef.current) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 4 || inside(e.target)) return;
      void cancelRef.current();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("pointerup", up, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  actions.current = {
    // docs/580 §7.3 (S1) / 581 WU-32: detail 1 toggles at once; detail 2 leaves the card open and opens the editor,
    // so the card is expanded while editing and stays expanded after save or cancel.
    toggle(id, detail) {
      setEventSelection(id);
      setPinnedCard(id);
      // docs/583 R1: a collapsed card is as wide as its title, so collapsing at once would move the card out from
      // under the second click of a double click. An open card collapses after the double-click interval instead.
      // A double click on the same card cancels its pending collapse; any other click carries it out first.
      const pend = takePendingCollapse();
      const keep = !!pend && pend.id === id && detail >= 2;
      if (pend && !keep) setOpenCards((v) => { if (!v.has(pend.id)) return v; const n = new Set(v); n.delete(pend.id); return n; });
      if (detail >= 2) {
        setOpenCards((v) => (v.has(id) ? v : new Set(v).add(id)));
        const e = findWorldEvent(id);
        // docs/599 §14: a save in flight (the cancel's undo) does not refuse the edit; it opens once the undo is done.
        if (!e || query.data?.readonly || wFrozen.has(id)) return;
        if (draftRef.current?.id === id) return;
        // docs/599 §13.3: a double click on another card leaves the current edit first (its undo, if any, finishes).
        void afterCancel(() => { const cur = findWorldEvent(id); if (cur) startEdit(cur); });
        return;
      }
      if (openCardsRef.current.has(id) && pend?.id !== id) {
        pendingCollapse.current = { id, timer: setTimeout(() => {
          pendingCollapse.current = null;
          setOpenCards((v) => { if (!v.has(id)) return v; const n = new Set(v); n.delete(id); return n; });
        }, COLLAPSE_DELAY_MS) };
        return;
      }
      setOpenCards((v) => (v.has(id) ? v : new Set(v).add(id)));
    },
    // docs/584 R2: timeline clicks select; ⌘/Ctrl toggles, Shift adds; a double click opens the editor (and expands).
    select(id, detail, mods) {
      const selection = selectionRef.current;
      if (detail >= 2) { actions.current.toggle(id, 2); setSelection(new Set([id])); return; }
      setPinnedCard(id);
      if (mods.toggle) {
        const next = new Set(selection);
        if (next.has(id)) next.delete(id); else next.add(id);
        setSelection(next);
        setEventSelection((primary) => (next.has(id) ? id : primary === id ? ([...next].at(-1) ?? null) : primary));
      } else if (mods.add) {
        setSelection(new Set([...selection, id]));
        setEventSelection(id);
      } else {
        setSelection(new Set([id]));
        setEventSelection(id);
      }
    },
    expand(id) {
      setPinnedCard(id);
      setOpenCards((v) => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    },
    boxSelect(ids, additive) {
      const selection = selectionRef.current;
      const next = new Set(additive ? [...selection, ...ids] : ids);
      setSelection(next);
      setEventSelection((primary) => (primary && next.has(primary) ? primary : ([...next].at(-1) ?? null)));
    },
    clearSelection() { setSelection(new Set()); setEventSelection(null); },
    deleteSelection() {
      const ids = [...shownSelection];
      if (!ids.length || readonly || eventDraft) return;
      // Frozen history belongs to the fork source and cannot be deleted here (same rule as the single 删除).
      if (ids.some((x) => wFrozen.has(x))) { setMessage("所选事件中有冻结前史，不能删除"); return; }
      if (ids.length === 1) { setDialog({ kind: "delete-event", id: ids[0] }); return; }
      if (ids.length > 200) { setMessage("一次最多删除 200 个事件"); return; }
      setDialog({ kind: "delete-event", ids });
    },
    menu(action, id) {
      const e = findWorldEvent(id);
      if (!e) return;
      if (action === "quoteSelection") {
        const chosen = [...shownSelection].map((x) => wTree.byId.get(x)).filter((n): n is NonNullable<typeof n> => !!n)
          .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));
        quotePlanning(chosen.map((n) => [n.event.title, `${worldId}/${n.id}`] as const), "世界事件");
        return;
      }
      if (action === "deleteSelection") { actions.current.deleteSelection(); return; }
      if (action === "quote") quotePlanning(e.title, `${worldId}/${e.id}`, "世界事件");
      else if (action === "detail") setDialog({ kind: "event-detail", id: e.id });
      else if (action === "edit") void afterCancel(() => { revealEvent(e); const cur = findWorldEvent(e.id); if (cur) startEdit(cur); });
      else if (action === "copy") void afterCancel(() => put("events", { ...e, id: uid(), title: `${e.title} · 副本` }));
      else if (action === "delete") void afterCancel(() => setDialog({ kind: "delete-event", id: e.id }));
      else if (action === "fork") setDialog({ kind: "fork", id: e.id });
      else if (action === "newChild") void afterCancel(() => { const cur = findWorldEvent(e.id); return cur ? createChild(cur) : undefined; });
      else if (action === "locateChildren") {
        // docs/591 code review 2: the first shown child (a hidden child would clear the filter).
        const first = wViewTree.byId.get(e.id)?.children[0];
        setFoldedEvents((v) => { const n = new Set(v); n.delete(e.id); return n; });
        if (first) locateWorldEvent(first.id);
      }
    },
    drag(ev, id) {
      // docs/584 A3: a title drag on a card of a ≥ 2 selection moves the whole selection.
      if (shownSelection.size >= 2 && shownSelection.has(id)) startTimeDrag(ev, "events", id, "move", [...shownSelection]);
      else startTimeDrag(ev, "events", id, "move");
    },
    refs(e) { return eventReferences(e); },
  };
  /** docs/580 §7.5: one locate for tree, search, rail dots, pending and deep links. */
  /** docs/577 §13 / 581 WU-67, WU-68: the located card flashes once; CSS drops the animation under reduced motion. */
  function flashCard(root: ParentNode | null | undefined, id: string) {
    const el = root?.querySelector<HTMLElement>(`[data-event-card][data-event-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.removeAttribute("data-flash");
    void el.offsetWidth;
    el.setAttribute("data-flash", "");
    setTimeout(() => el.removeAttribute("data-flash"), 1200);
  }
  function locateWorldEvent(id: string) {
    revealEvent(wTree.byId.get(id)?.event ?? wTree.pending.find((p) => p.id === id)?.event);
    setEventSelection(id);
    if (narrowPanel.current) setTreeOn(false);
    setFoldedEvents((v) => {
      let n: Set<string> | null = null;
      for (let p = wTree.byId.get(id)?.parent ?? null; p; p = wTree.byId.get(p)?.parent ?? null) if (v.has(p)) { n ??= new Set(v); n.delete(p); }
      return n ?? v;
    });
    if (!table) {
      // Timeline: pan the window to the event and move the plane so its card sits a third down (review R5, 584 y).
      viewport.current.cancelCenterRequest();
      const n = wTree.byId.get(id);
      if (n?.start != null) setWindowRange((v) => ({ ...v, start: n.start! - v.span * 0.08 }));
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const lane = timeline.current, el = lane?.querySelector<HTMLElement>(`[data-event-card][data-event-id="${CSS.escape(id)}"]`);
        if (!lane || !el) return;
        const v = viewport.current.getSnapshot();
        viewport.current.setWindow({ y: v.y - (el.getBoundingClientRect().top - lane.getBoundingClientRect().top - lane.clientHeight / 3) });
        flashCard(lane, id);
      }));
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const sc = tableScroller.current, el = sc?.querySelector<HTMLElement>(`[data-event-card][data-event-id="${CSS.escape(id)}"]`);
      if (!sc || !el) return;
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      // docs/600 §12.2: a locate (tree, search, deep link) is user input for the table's auto-open.
      sc.dispatchEvent(new CustomEvent("worldline-locate", { detail: id }));
      sc.scrollTop = top - sc.clientHeight / 3;
      flashCard(sc, id);
    }));
  }
  // docs/591 review P0-2: the hit list changes with the filter, so the position starts again at the first hit.
  useEffect(() => { setHitIndex(0); }, [hiddenTypes, hiddenImportance]);
  // docs/591 review P0-3/P1-4: an event that is edited, saved, created or located while its type or importance is
  // hidden would vanish; the filter is cleared and the user is told, so it stays on screen.
  const showAllTypes = () => { setHiddenTypes(new Set()); setHiddenImportance(new Set()); };
  /** True when `e` (as it is now, or as it will be saved) is left out by the legend filter, its group included. */
  const filteredOut = (e: PlanningEvent) => wFiltered && filterEvents([...worldAllEvents.filter((x) => x.id !== e.id), e], { hiddenTypes, hiddenImportance }).every((x) => x.id !== e.id);
  const revealEvent = (e: PlanningEvent | undefined) => {
    if (!e || !filteredOut(e)) return;
    // docs/591 code review 4: only the types and levels of the event and its ancestors are shown again.
    const chain: PlanningEvent[] = [], seen = new Set<string>();
    for (let x: PlanningEvent | undefined = e; x && !seen.has(x.id); x = x.parent ? worldAllEvents.find((y) => y.id === x!.parent) : undefined) { seen.add(x.id); chain.push(x); }
    setHiddenTypes((v) => { const n = new Set(v); for (const x of chain) n.delete(x.category); return n; });
    setHiddenImportance((v) => { const n = new Set(v); for (const x of chain) n.delete(x.importance); return n; });
    setMessage("已显示该事件所属的类型和重要度");
  };
  useEffect(() => {
    const id = pendingLocate.current;
    if (!id || !wTree.byId.has(id)) return;
    pendingLocate.current = null;
    locateWorldEvent(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkTick, wTree]);
  function renderWorld() {
    const base = activeWorld?.timeBases?.find((b) => b.id === timeBase);
    const labelTime = worldTimeLabel;
    const fork = activeWorld?.fork;
    const forkChanged = forkChangedCount(data, worldId);
    // docs/591 review P1-5: pending, continuing, 复位/全貌 and change lanes count only the shown events.
    const events = wViewEvents.filter(
        (e) => e.parent === eventParent,
      ),
      placed = events.filter((e) => resolveTime(data, e).start !== null),
      pending = events.filter((e) => resolveTime(data, e).start === null),
      ps = periods
        ? [
            ...(activeWorld?.fork?.periods ?? []),
            ...data.periods.filter((p) => p.line === worldId),
          ]
        : [];
    const plotWidth = Math.max(1, timelineWidth - 28);
    // docs/584 R1: 复位 / 全貌 / the empty-view button fit every placed event and centre the cards (横纵).
    const resetTimeline = () => {
      setWindowRange({ ...fitTimelineWindow(placed.map((x) => { const t = resolveTime(data, x); return { start: t.start!, end: t.end } }), plotWidth), y: 0 });
      viewport.current.requestCenter();
    };
    const allPeriods = [
      ...(fork?.periods ?? []),
      ...data.periods.filter((p) => p.line === worldId),
    ];
    const visiblePeriods = ps
      .map((p) => {
        const linked = p.event ? findEvent(data, worldId, p.event) : null;
        const original = linked
          ? resolveTime(data, linked)
          : { start: p.start, end: p.end };
        const preview = timePreview?.id === p.id ? timePreview : null;
        const start =
          original.start === null
            ? null
            : original.start +
              (preview && preview.edge !== "end" ? preview.delta : 0);
        const end =
          original.end === null
            ? null
            : original.end +
              (preview && preview.edge !== "start" ? preview.delta : 0);
        return { ...p, start, end };
      })
      .filter(
        (p) =>
          p.start !== null,
      );
    const continuingAt = (start: number) =>
      placed.filter((e) => {
        const t = resolveTime(data, e);
        return t.start! < start && (t.end === null || t.end > start);
      });
    const continuing = continuingAt(viewport.current.getSnapshot().start);
    const changeItems = changes
      ? placed.flatMap((e) =>
          e.changes.flatMap((c) => {
            const at = resolveTime(data, e)[c.at];
            return at === null || e.time.kind !== "exact"
              ? []
              : [{ ...c, event: e, time: at }];
          }),
        )
      : [];
    const characterGroups = [
      ...new Set(changeItems.map((c) => c.character)),
    ].map((id) => ({
      id,
      items: changeItems.filter((c) => c.character === id),
    }));
    const locateEvent = (e: PlanningEvent) => {
      const t = resolveTime(data, e);
      setEventSelection(e.id);
      setWorldPopover(null);
      if (t.start !== null)
        setWindowRange((v) => ({
          ...v,
          start: t.start! - v.span * 0.08,
          y: 0,
        }));
      else setTable(true);
      viewport.current.cancelCenterRequest();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const lane = timeline.current, el = lane?.querySelector<HTMLElement>(`[data-event-card][data-event-id="${CSS.escape(e.id)}"]`);
        if (lane && el) { const v = viewport.current.getSnapshot(); viewport.current.setWindow({ y: v.y - (el.getBoundingClientRect().top - lane.getBoundingClientRect().top - 24) }); }
      }));
    };
    return (
      <WorldlineCardContext.Provider value={wCardContext}><TimelineZoomNoteContext.Provider value={zoomNote.current}>
      <EventEditorContext.Provider value={editorValue}>
      {mode === "world" && <CharacterHoverCard novelId={novelId} onOpen={(id, name) => openEntityRef({ kind: "character", id, name }, novelId)} />}
      <div ref={worldPanel} data-worldline-root="" className={worldId ? wl.root : `${wl.root} ${wl.rootEmpty}`}>
        {/* docs/639: a work without any worldline shows the guided empty state only — no toolbar, legend or views. */}
        {worldId && (<>
        {/* docs/577 §1, §14: one-row toolbar; every action of the old three rows is in it or under 更多. */}
        <WorldlineToolbar
          view={table ? "table" : "timeline"}
          onView={(v) => setTable(v === "table")}
          treeOn={treeOn}
          onTree={() => setTreeOn((v) => !v)}
          worldSelect={
                <SelectField
                  ariaLabel="当前世界线"
                  value={worldId}
                  onValueChange={(value) => {
                    navigateWorldParent(null, value);
                  }}
                  options={data.worlds.map((w) => ({
                    value: w.id,
                    label: `${w.name}${w.fork ? " · 分支" : ""}`,
                  }))}
                />
          }
          periodPicker={
            <SelectField
              ariaLabel="时期"
              value=""
              placeholder="时期"
              onValueChange={(value) => {
                // docs/577 §9: 全部时期（全貌） fits every placed event with fitTimelineWindow (§4, M8).
                if (value === "__all") {
                  resetTimeline();
                  setMessage("已显示全貌");
                  return;
                }
                const p = allPeriods.find((x) => x.id === value);
                if (!p) return;
                const inside = wViewEvents.filter((x) => { const t = wTree.byId.get(x.id)?.start; return t != null && t >= p.start && (p.end === null || t <= p.end) }).sort((x, y) => (wTree.byId.get(x.id)!.start! - wTree.byId.get(y.id)!.start!));
                if (table && inside[0]) locateWorldEvent(inside[0].id);
                else setWindowRange({ start: p.start - 2, span: Math.max(24, ((p.end ?? p.start + 24) - p.start) * 1.2), y: 0 });
                setMessage(`已定位到时期「${p.title}」· ${inside.length} 件事件`);
              }}
              options={[
                { value: "", label: "时期" },
                { value: "__all", label: "全部时期（全貌）" },
                ...allPeriods.map((p) => {
                  // docs/577 §9 / 581 WU-40c: swatch, range and event count; periods inside another one are indented.
                  const nested = allPeriods.some((o) => o.id !== p.id && o.start <= p.start && (o.end === null || (p.end !== null && p.end <= o.end)) && !(o.start === p.start && o.end === p.end));
                  const count = wViewEvents.filter((x) => { const s = wTree.byId.get(x.id)?.start; return s != null && s >= p.start && (p.end === null || s <= p.end) }).length;
                  const color = `var(--chart-${([...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 5) + 1})`;
                  return {
                    value: p.id,
                    label: <span style={{ color }}>{nested ? "\u3000" : ""}■ {p.title} · {labelTime(p.start)} — {p.end === null ? (p.ongoing ? "持续中" : "未定") : labelTime(p.end)} · {count} 件</span>,
                  };
                }),
              ]}
            />
          }
          allExpanded={worldAllEvents.length > 0 && worldAllEvents.every((e) => openCards.has(e.id))}
          onToggleAll={() => { takePendingCollapse(); setOpenCards((v) => (worldAllEvents.length > 0 && worldAllEvents.every((e) => v.has(e.id)) ? new Set() : new Set(worldAllEvents.map((e) => e.id)))); }}
          zoomLabel={table ? (tableRail === "aligned" ? `${Math.round(Math.exp(tableView.e) * 100)}%` : tableView.level ? RAIL_LEVEL_NAME[tableView.level] : "按事件") : <ViewportValue store={viewport.current} render={(w) => `${Math.round(w.span)} ${timeUnit(activeCalendar)}`} />}
          canZoomIn={tableView.canIn}
          canZoomOut={tableView.canOut}
          onZoom={(dir) => {
            if (table) { if (dir === 0) setTableZoom(0); else stepTable(dir > 0 ? 1 : -1, TABLE_BUTTON_STEP); }
            else if (dir === 0) resetTimeline();
            else setWindowRange((v) => ({ ...v, ...zoomAt(v.start, v.span, dir > 0 ? 1 / 1.5 : 1.5, 0.5) }));
          }}
          query={searchQuery}
          applied={searchApplied === searchQuery}
          onQuery={(q) => { setSearchQuery(q); setHitIndex(0); }}
          hitIndex={wHits.length ? Math.min(hitIndex, wHits.length - 1) : 0}
          hitCount={wHits.length}
          onStep={(dir) => {
            if (!wHits.length) return;
            const next = (hitIndex + dir + wHits.length) % wHits.length;
            setHitIndex(next);
            locateWorldEvent(wHits[next]);
          }}
          pending={pending.length}
          continuing={<ViewportValue store={viewport.current} render={(w) => continuingAt(w.start).length} />}
          continuingZero={continuing.length === 0}
          onPending={() => setWorldPopover((v) => (v === "pending" ? null : "pending"))}
          onContinuing={() => setWorldPopover((v) => (v === "continuing" ? null : "continuing"))}
          searchRef={worldSearch}
          more={
            <>
              <button
                ref={worldMoreBtn}
                type="button"
                data-card-menu=""
                className={`${wl.tb} ${wl.icon}`}
                aria-label="更多操作"
                aria-haspopup="menu"
                aria-expanded={worldMoreOpen}
                onClick={() => setWorldMoreOpen((v) => !v)}
              >
                ⋯
              </button>
              <MenuSurface
                open={worldMoreOpen}
                onOpenChange={(next) => {
                  setWorldMoreOpen(next);
                  if (!next && document.activeElement instanceof Element && document.activeElement.closest("[data-menu-surface]"))
                    worldMoreBtn.current?.focus({ preventScroll: true });
                }}
                anchor={worldMoreBtn.current}
                side="bottom"
                align="end"
                aria-label="更多操作"
              >
                <MenuItem icon={<Settings />} disabled={readonly || !activeWorld} onSelect={() => setDialog({ kind: "world", id: worldId })}>世界线设置</MenuItem>
                <MenuItem icon={<Plus />} disabled={readonly} onSelect={() => setDialog({ kind: "world" })}>＋ 世界线</MenuItem>
                <MenuItem icon={<CalendarPlus />} disabled={readonly || !!eventDraft || !worldId} onSelect={() => setDialog({ kind: "period" })}>＋ 时期</MenuItem>
                <MenuItem icon={<List />} onSelect={() => setWorldPopover("periods")}>时期列表（{allPeriods.length}）</MenuItem>
                <MenuItem icon={<Link2 />} disabled={readonly} onSelect={() => setDialog({ kind: "connection" })}>跨世界连接</MenuItem>
                <MenuItem icon={<ListTree />} disabled={readonly} onSelect={() => { setMappingEdit(timeBase); setDialog({ kind: "world", id: worldId }); }}>单位与对应</MenuItem>
                <MenuItem
                  icon={<Clock />}
                  sub={
                    <>
                      <MenuItem selected={timeBase === ""} onSelect={() => { setTimeBase(""); setWorldMoreOpen(false); }}>{activeWorld?.calendar.epoch ?? ""}</MenuItem>
                      {(activeWorld?.timeBases ?? []).map((b) => (
                        <MenuItem key={b.id} selected={timeBase === b.id} onSelect={() => { setTimeBase(b.id); setWorldMoreOpen(false); }}>
                          {`${b.name}${b.offset === null ? " · 未映射" : ""}`}
                        </MenuItem>
                      ))}
                    </>
                  }
                >
                  时间基准
                </MenuItem>
                <MenuRow>
                  <label htmlFor={`${dialogUid}-show-periods`}>显示时期</label>
                  <input id={`${dialogUid}-show-periods`} type="checkbox" checked={periods} onChange={(e) => setPeriods(e.target.checked)} />
                </MenuRow>
                <MenuRow>
                  <label htmlFor={`${dialogUid}-show-changes`}>显示角色变化</label>
                  <input id={`${dialogUid}-show-changes`} type="checkbox" checked={changes} onChange={(e) => setChanges(e.target.checked)} />
                </MenuRow>
              </MenuSurface>
            </>
          }
          onNewEvent={
            <Button
              size="sm"
              className={wl.primary}
              disabled={readonly || !worldId}
              onClick={() => void afterCancel(() => startEdit(eventSchema.parse({ id: uid(), line: worldId, parent: null, title: "未命名事件", time: { kind: "unknown" } }), { selectTitle: true }))}
            >
              ＋ 事件
            </Button>
          }
        />
        {worldId && (
          <WorldlineLegend
            counts={Object.fromEntries(EVENT_CATEGORIES.map((c) => [c, worldAllEvents.filter((e) => e.category === c).length])) as Record<PlanningEvent["category"], number>}
            hidden={hiddenTypes}
            onToggle={(c) => setHiddenTypes((v) => { const n = new Set(v); if (n.has(c)) n.delete(c); else n.add(c); return n; })}
            onSolo={(c) => setHiddenTypes(new Set(EVENT_CATEGORIES.filter((x) => x !== c)))}
            hiddenImportance={hiddenImportance}
            onToggleImportance={(i) => setHiddenImportance((v) => { const n = new Set(v); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
            range={<ViewportRange store={viewport.current} label={labelTime} />}
            total={worldAllEvents.length}
            selected={table ? 0 : shownSelection.size}
            shown={wFiltered ? wViewEvents.length : undefined}
            onShowAll={showAllTypes}
            zoomNote={<ZoomNoteLine store={zoomNote.current} />}
          />
        )}
        {fork && (
          <p className="mb-2 text-xs text-muted-foreground">
            前史固定于源版本{fork.version}
            {forkChanged ? ` · ${forkChanged}项源事实已有变化，当前分支保持冻结` : ""}
          </p>
        )}
        </>)}
        {!worldId ? (
          <section data-worldline-empty="" aria-labelledby={`${dialogUid}-empty-title`} className={s.worldEmpty}>
            <div className={s.worldEmptyGlyph} aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M3 12h18" />
                <circle cx="7" cy="12" r="2.2" fill="currentColor" stroke="none" />
                <circle cx="13" cy="12" r="2.2" fill="currentColor" stroke="none" />
                <circle cx="19" cy="12" r="2.8" fill="var(--primary)" stroke="none" />
              </svg>
            </div>
            <h3 id={`${dialogUid}-empty-title`} className={s.worldEmptyTitle}>还没有世界线</h3>
            <p className={s.worldEmptyText}>世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。</p>
            <Button className={s.worldEmptyAction} disabled={readonly} onClick={() => setDialog({ kind: "world" })}>
              ＋ 创建第一条世界线
            </Button>
            <p className={s.worldEmptyNote}>创建后可设置历法、参考零点与时间基准。</p>
            {readonly && <p className={s.worldEmptyNote}>当前作品为只读，无法新建世界线。</p>}
          </section>
        ) : (
          <>
            {worldPopover && (
              <section
                className={s.worldList}
                aria-label={
                  worldPopover === "periods"
                    ? "时期列表"
                    : worldPopover === "pending"
                      ? "待定位事件"
                      : "延续事件"
                }
              >
                <div className={s.row}>
                  <strong>
                    {worldPopover === "periods"
                      ? "所有时期"
                      : worldPopover === "pending"
                        ? "时间待定位"
                        : "从视窗外延续的事件"}
                  </strong>
                  <button onClick={() => setWorldPopover(null)}>收起</button>
                </div>
                {worldPopover === "periods"
                  ? allPeriods.map((p) => (
                      <div className={s.row} key={p.id}>
                        <span>{p.title}</span>
                        <button
                          onClick={() => {
                            const linked = p.event
                              ? findEvent(data, worldId, p.event)
                              : null;
                            const t = linked ? resolveTime(data, linked) : p;
                            navigateWorldParent(null);
                            setWindowRange({
                              start: (t.start ?? p.start) - 2,
                              span:
                                Math.max(
                                  24,
                                  (t.end ?? p.start + 24) -
                                    (t.start ?? p.start),
                                ) * 1.2,
                              y: 0,
                            });
                          }}
                        >
                          定位时期
                        </button>
                        <button
                          onClick={() =>
                            setDialog({ kind: "period-detail", id: p.id })
                          }
                        >
                          查看时期
                        </button>
                      </div>
                    ))
                  : (worldPopover === "pending" ? pending : continuing).map(
                      (e) => (
                        <div key={e.id} className={s.row}>
                          <button onClick={() => locateEvent(e)}>
                            {e.title}
                          </button>
                          <button
                            onClick={() =>
                              setDialog({ kind: "event-detail", id: e.id })
                            }
                          >
                            详情
                          </button>
                          <button
                            disabled={
                              readonly ||
                              !data.events.some(
                                (v) => v.id === e.id && v.line === worldId,
                              )
                            }
                            onClick={() => {
                              startEdit(e);
                              setTable(true);
                              setWorldPopover(null);
                            }}
                          >
                            编辑时间
                          </button>
                        </div>
                      ),
                    )}
              </section>
            )}
            {/* docs/599 §13.5: a draft with no place in the current view (new, filtered out, or unplaced on the timeline)
                is edited as a standalone card of the same form above the view. */}
            {eventDraft && standaloneDraft && (
              <div data-standalone-editor="" className={wl.standalone}>
                <EventCard
                  event={eventDraft}
                  expanded
                  selected={false}
                  hit={false}
                  dimmed={false}
                  editing
                  childCount={0}
                  descendantCount={0}
                  folded={false}
                  placed={false}
                  maxAvatars={4}
                  variant={table ? "table" : "timeline"}
                />
              </div>
            )}
            {table ? (
              <>
                  <div data-worldline-panel="" data-command-scope="worldline" className={`${wl.workspace} ${treeOn ? "" : wl.treeOff}`} style={{ height: "calc(100vh - 260px)", minHeight: 420, ...(treeWidth === null ? {} : { "--tree-w": `${treeWidth}px` }) } as React.CSSProperties}>
                    <EventTreeNav
                      tree={wViewTree}
                      folded={foldedEvents}
                      selected={eventSelection}
                      current={currentRow}
                      inView={null}
                      dimmed={wDimmed}
                      onFold={toggleFold}
                      onLocate={locateWorldEvent}
                    />
                    <TreeResizer width={treeWidth} onChange={setTreeWidth} />
                    <EventTable
                      tree={wViewTree}
                      emptyText={wFiltered && !wViewEvents.length ? "筛选后没有事件" : undefined}
                      expanded={openCards}
                      folded={foldedEvents}
                      selected={eventSelection}
                      editing={eventDraft && !standaloneDraft ? eventDraft.id : null}
                      hitId={wHits[hitIndex] ?? null}
                      dimmed={wDimmed}
                      scale={tableView.k}
                      level={tableView.level}
                      canZoomIn={tableView.canIn}
                      canZoomOut={tableView.canOut}
                      railMode={tableRail}
                      onRailMode={setTableRail}
                      periods={allPeriods.map((p) => ({ id: p.id, start: p.start ?? 0, end: p.end }))}
                      onFold={toggleFold}
                      onZoom={(step) => stepTable(step > 0 ? 1 : -1, Math.abs(step))}
                      zoomLevel={tableView.zoomLevel}
                      cardScale={tableView.cardScale}
                      allOpen={tableView.allOpen}
                      onScrollTop={setCurrentRow}
                      scrollerRef={tableScroller}
                    />
                  </div>
              </>
            ) : (
              <div data-worldline-panel="" data-command-scope="worldline" className={`${wl.workspace} ${treeOn ? "" : wl.treeOff}`} style={{ height: "calc(100vh - 260px)", minHeight: 420, ...(treeWidth === null ? {} : { "--tree-w": `${treeWidth}px` }) } as React.CSSProperties}>
                <TimelineTreeNav
                  viewport={viewport.current}
                  tree={wViewTree}
                  folded={foldedEvents}
                  selected={eventSelection}
                  current={currentRow}
                  dimmed={wDimmed}
                  onFold={toggleFold}
                  onLocate={locateWorldEvent}
                />
                <TreeResizer width={treeWidth} onChange={setTreeWidth} />
                <EventTimeline
                  tree={wViewTree}
                  emptyText={wFiltered && !wViewTree.roots.length ? "筛选后没有已定位事件" : undefined}
                  viewport={viewport.current}
                  expanded={openCards}
                  folded={foldedEvents}
                  selected={eventSelection}
                  editing={eventDraft && !standaloneDraft ? eventDraft.id : null}
                  hitId={wHits[hitIndex] ?? null}
                  dimmed={wDimmed}
                  pinned={pinnedCard}
                  periods={visiblePeriods.map((p) => ({
                    id: p.id,
                    title: p.title,
                    start: p.start!,
                    end: p.end,
                    ongoing: !!p.ongoing,
                    mutable: !readonly && !p.event && data.periods.some((v) => v.id === p.id && v.line === worldId),
                  }))}
                  laneRef={timeline}
                  timeDrag={{
                    startPeriod: (ev, id, edge) => startTimeDrag(ev, "periods", id, edge),
                    move(clientX, pxPerUnit) {
                      const drag = temporalDrag.current;
                      if (!drag) return false;
                      // 581 WU-39c: under 5px a press is still a click; no preview moves the card under the pointer.
                      if (!drag.delta && Math.abs(clientX - drag.x) < 5) return true;
                      const span = viewport.current.getSnapshot().span, plot = span * pxPerUnit;
                      drag.delta = snapTimelineDelta((clientX - drag.x) / pxPerUnit, span, plot, activeWorld?.calendar.kind === "years");
                      setTimePreview({ id: drag.id, delta: drag.delta, edge: drag.edge, ...(drag.group ? { follows: shiftSelection(data, drag.group, drag.delta).follows } : {}) });
                      return true;
                    },
                    end: () => { void finishTimeDrag(); },
                    cancel: () => { temporalDrag.current = null; setTimePreview(null); },
                    preview: timePreview && timePreview.id && data.events.some((e) => e.id === timePreview.id) ? timePreview : null,
                    onPeriodClick(id) {
                      if (suppressPeriodClick.current) { suppressPeriodClick.current = false; return; }
                      setDialog({ kind: "period-detail", id });
                    },
                  }}
                  lanes={characterGroups.map((group) => ({
                    id: group.id,
                    name: `${query.data?.characters.find((c) => c.id === group.id)?.name ?? "角色"}变化轨道`,
                    label: (
                      <span className={s.characterLaneTitle}>
                        {chip(group.id)}
                        <span>角色变化</span>
                      </span>
                    ),
                    items: group.items.map((change) => ({
                      id: change.id,
                      time: change.time,
                      height: Math.max(94, 58 + Math.ceil((change.before.length + change.after.length + change.event.title.length) / 15) * 22),
                      node: (
                        <button className={s.characterChange} style={{ position: "relative", left: 0, top: 0 }} onClick={() => locateEvent(change.event)}>
                          <small>{labelTime(change.time)} · {change.dimension}</small>
                          <span>{change.before} → {change.after}</span>
                          <small>{change.event.title}</small>
                        </button>
                      ),
                    })),
                  }))}
                  onFold={toggleFold}
                  selection={shownSelection}
                  onBoxSelect={(ids, additive) => actions.current.boxSelect(ids, additive)}
                  onClearSelection={() => actions.current.clearSelection()}
                  onDeleteSelection={() => actions.current.deleteSelection()}
                  onReset={resetTimeline}
                />
              </div>
            )}
            <div className={s.timelineFooter}>
              <span>
                拖动空白处移动画布 · 滚轮缩放 · Shift + 滚轮横移 · {desktopPlatform === "darwin" ? "⌘/⌥" : "Alt"} + 滚轮竖移 · 双击卡片原位编辑
              </span>
              <button
                disabled={!eventSelection}
                onClick={() =>
                  setDialog({ kind: "event-detail", id: eventSelection! })
                }
              >
                查看事件详情
              </button>
            </div>

            {changes && (
              <details>
                <summary>角色在视窗末端的状态（无基线的属性保持未知）</summary>
                <ViewportValue
                  store={viewport.current}
                  render={(w) =>
                    characterStatesAt(data, worldId, w.start + w.span).map((state) => (
                      <p key={`${state.character}/${state.dimension}`}>
                        {chip(state.character)} · {state.dimension}：
                        {state.values.join(" / ")}
                        {state.conflict ? " · 同时变化存在冲突" : ""}
                      </p>
                    ))
                  }
                />
              </details>
            )}
            <details>
              <summary>时期与连接列表</summary>
              {[
                ...(activeWorld?.fork?.periods ?? []),
                ...data.periods.filter((p) => p.line === worldId),
              ].map((p) => (
                <button
                  key={p.id}
                  disabled={
                    readonly ||
                    !data.periods.some(
                      (v) => v.id === p.id && v.line === worldId,
                    )
                  }
                  onClick={() => setDialog({ kind: "period-detail", id: p.id })}
                >
                  {p.title}
                </button>
              ))}
              {data.connections
                .filter((c) => c.from.line === worldId || c.to.line === worldId)
                .map((c) => (
                  <button
                    key={c.id}
                    disabled={readonly}
                    onClick={() => setDialog({ kind: "connection", id: c.id })}
                  >
                    {c.title}
                  </button>
                ))}
            </details>
          </>
        )}
      </div>
      </EventEditorContext.Provider>
      </TimelineZoomNoteContext.Provider></WorldlineCardContext.Provider>
    );
  }
  async function submitDialog(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dialog) return;
    const fd = new FormData(e.currentTarget),
      title = String(fd.get("title") || ""),
      id = dialog.id || uid();
    let ops: PlanningOperation[] = [];
    if (dialog.kind === "line")
      ops = [
        {
          kind: "put",
          collection: "lines",
          value: {
            id,
            name: title,
            primary:
              data.lines.find((l) => l.id === id)?.primary ??
              !data.lines.length,
          },
        },
      ];
    if (dialog.kind === "world") {
      const previous = data.worlds.find((w) => w.id === id);
      ops = [
        {
          kind: "put",
          collection: "worlds",
          value: {
            id,
            name: title,
            calendar: {
              ...(previous?.calendar || {}),
              epoch: String(fd.get("epoch") || "故事开始"),
              kind: String(fd.get("calendarKind") || "fixed"),
              hoursPerDay:
                fd.get("calendarKind") === "years"
                  ? null
                  : Number(fd.get("day") || 24),
              daysPerMonth:
                fd.get("month") === "" ? null : Number(fd.get("month") || 30),
              monthsPerYear:
                fd.get("year") === "" ? null : Number(fd.get("year") || 12),
            },
            timeBases: fd.get("removeBase")
              ? (previous?.timeBases ?? []).filter(
                  (b) => b.id !== fd.get("baseId"),
                )
              : String(fd.get("baseName") || "").trim()
                ? [
                    ...(previous?.timeBases?.filter(
                      (b) => b.id !== String(fd.get("baseId") || ""),
                    ) ?? []),
                    {
                      id: String(fd.get("baseId") || uid()),
                      name: String(fd.get("baseName")),
                      offset:
                        fd.get("baseOffset") === ""
                          ? null
                          : Number(fd.get("baseOffset")),
                      scale: Number(fd.get("baseScale") || 1),
                      anchor: String(fd.get("baseAnchor") || "") || null,
                      boundary: String(fd.get("baseBoundary") || "start"),
                      calendar: {
                        kind: String(fd.get("baseKind") || "fixed"),
                        epoch: String(fd.get("baseEpoch") || "对应零点"),
                        hoursPerDay: 24,
                        daysPerMonth: null,
                        monthsPerYear: null,
                      },
                    },
                  ]
                : (previous?.timeBases ?? []),
            ...(previous ? {} : { worldId: null }),
          },
        },
      ];
    }
    if (dialog.kind === "volume")
      ops = [
        {
          kind: "put",
          collection: "volumes",
          value: {
            id,
            line: lineId,
            title,
            summary: String(fd.get("summary") || ""),
            order: Number(fd.get("order") ?? data.volumes.length),
          },
        },
      ];
    if (dialog.kind === "chapter")
      ops = [
        {
          kind: "put",
          collection: "chapters",
          value: {
            id,
            line: lineId,
            title,
            volume: String(fd.get("volume") || "") || null,
            order: Number(fd.get("order") ?? data.chapters.length),
            wordMin: Number(fd.get("minimum") ?? 0),
            wordBudget: Number(fd.get("budget") || 3000),
          },
        },
      ];
    if (dialog.kind === "shared-event") {
      const w = String(fd.get("world"));
      ops = [
        {
          kind: "put",
          collection: "events",
          value: {
            id,
            line: w,
            title,
            time: {
              kind: fd.get("eventTime") === "" ? "unknown" : "exact",
              value: Number(fd.get("eventTime") || 0),
            },
          },
        },
      ];
      if (await save(ops)) {
        setDraft((d) =>
          d
            ? {
                ...d,
                tellings: d.tellings.map((t) =>
                  t.id === (activePov[d.id] || d.tellings[0].id)
                    ? {
                        ...t,
                        refs: [
                          ...t.refs,
                          {
                            line: w,
                            event: id,
                            reveal: "",
                            withheld: "",
                            source: "作者构思",
                          },
                        ],
                      }
                    : t,
                ),
              }
            : d,
        );
        setDialog(null);
      }
      return;
    }
    if (dialog.kind === "group")
      ops = [{ kind: "group", ids: selected, id, title }];
    if (dialog.kind === "assign")
      ops = selected.map((id) => ({
        kind: "put",
        collection: "cards",
        value: {
          id,
          chapter: String(fd.get("chapter") || "") || null,
          ...(!fd.get("chapter") ? { wordBudget: null } : {}),
        },
      }));
    if (dialog.kind === "import-card")
      ops = [
        {
          kind: "copy",
          id: String(fd.get("sourceCard")),
          newId: uid(),
          line: lineId,
          parent,
        },
      ];
    if (dialog.kind === "move")
      ops = [
        {
          kind: "move",
          id,
          line: String(fd.get("line")),
          parent: String(fd.get("parent") || "") || null,
          before: null,
        },
      ];
    if (dialog.kind === "delete-card") {
      const n = data.cards.find((c) => c.id === id)!;
      ops = [
        ...children(data, n.line, id).map((c) => ({
          kind: "put" as const,
          collection: "cards" as const,
          value: { id: c.id, parent: n.parent },
        })),
        { kind: "delete", collection: "cards", id },
      ];
    }
    if (dialog.kind === "delete-event")
      ops = dialog.ids ? dialog.ids.map((x) => ({ kind: "delete" as const, collection: "events" as const, id: x })) : [{ kind: "delete", collection: "events", id }];
    if (dialog.kind === "fork")
      ops = [
        { kind: "fork", id: uid(), source: worldId, event: id, name: title },
      ];
    if (dialog.kind === "period")
      ops = [
        {
          kind: "put",
          collection: "periods",
          value: {
            id,
            line: worldId,
            title,
            start: Number(fd.get("start")),
            end:
              fd.get("ongoing") === "on" || fd.get("end") === ""
                ? null
                : Number(fd.get("end")),
            ongoing: fd.get("ongoing") === "on",
            event: String(fd.get("event") || "") || null,
          },
        },
      ];
    if (dialog.kind === "connection") {
      const [fl, fe] = String(fd.get("from")).split("|"),
        [tl, te] = String(fd.get("to")).split("|");
      ops = [
        {
          kind: "put",
          collection: "connections",
          value: {
            id,
            title,
            kind: String(fd.get("kind")),
            from: { line: fl, event: fe },
            to: { line: tl, event: te },
          },
        },
      ];
    }
    const saved = await save(ops);
    // docs/584: a blocked batch delete closes with nothing deleted; the error stays in the header and the selection stays.
    if (!saved && dialog.kind === "delete-event" && dialog.ids) { setDialog(null); return; }
    if (saved) {
      if (dialog.kind === "delete-event" && dialog.ids) setSelection(new Set());
      if (dialog.kind === "group") setSelected([id]);
      if (dialog.kind === "line") {
        setLine(id);
        setParent(null);
      }
      if (dialog.kind === "world") setWorld(id);
      setDialog(null);
    }
  }
  function renderDialog() {
    if (!dialog) return null;
    if (dialog.kind === "period-detail") {
      const p = [
        ...(activeWorld?.fork?.periods ?? []),
        ...data.periods.filter((p) => p.line === worldId),
      ].find((p) => p.id === dialog.id);
      if (!p) return null;
      const source = p.event ? findEvent(data, worldId, p.event) : null;
      const range = source ? resolveTime(data, source) : p;
      const frozen = !!activeWorld?.fork?.periods.some((v) => v.id === p.id);
      return (
        <div
          className={`${s.dialog} ${s.eventDrawer}`}
          role="dialog"
          aria-modal="true"
          aria-label="时期详情"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
        >
          <section className={s.detail}>
            <div className={s.cardHead}>
              <h3>{p.title}</h3>
              <button onClick={() => setDialog(null)}>关闭详情</button>
            </div>
            <p>
              {frozen
                ? "冻结前史"
                : source
                  ? `共用事件范围：${source.title}`
                  : "独立时期"}
            </p>
            <p>
              开始：
              {range.start === null ? "未定" : worldTimeLabel(range.start)}
            </p>
            <p>
              结束：
              {range.end === null
                ? p.ongoing
                  ? "持续中"
                  : "结束未定"
                : worldTimeLabel(range.end)}
            </p>
            <button
              disabled={readonly || frozen}
              onClick={() => setDialog({ kind: "period", id: p.id })}
            >
              修改时期
            </button>
          </section>
        </div>
      );
    }
    const frozenPeriod =
      dialog.kind === "period" &&
      activeWorld?.fork?.periods.find((p) => p.id === dialog.id);
    if (frozenPeriod)
      return (
        <div
          className={s.dialog}
          role="dialog"
          aria-modal="true"
          aria-label="冻结时期详情"
        >
          <section className={s.detail}>
            <h3>{frozenPeriod.title}</h3>
            <p>冻结前史 · 源版本 {activeWorld?.fork?.version}</p>
            <p>
              {worldTimeLabel(frozenPeriod.start)} —{" "}
              {frozenPeriod.end === null
                ? "结束未定"
                : worldTimeLabel(frozenPeriod.end)}
            </p>
            <button onClick={() => setDialog(null)}>关闭</button>
          </section>
        </div>
      );
    if (dialog.kind === "event-detail") {
      const event = findEvent(data, worldId, dialog.id!);
      if (!event) return null;
      const time = resolveTime(data, event);
      return (
        <div
          className={`${s.dialog} ${s.eventDrawer}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="事件详情"
        >
          <section className={s.detail}>
            <h3>{event.title}</h3>
            <p>
              {event.category} · {IMPORTANCE_LABELS[event.importance - 1]}
            </p>
            <p>
              {activeWorld?.name} · {time.start ?? "未定"} —{" "}
              {time.end ?? time.windowEnd ?? "未定"}{" "}
              {timeUnit(activeCalendar)}
            </p>
            <MarkdownPreview source={event.fact} />
            {materialNotes(event.materialRefs)}
            <div className={s.pills}>
              {event.people.map((id) => (
                <span className={s.pill} key={id}>
                  {chip(id)}
                </span>
              ))}
            </div>
            {event.changes.map((c) => (
              <p key={c.id}>
                {query.data?.characters.find((p) => p.id === c.character)
                  ?.name || "未知角色"}{" "}
                · {c.dimension} · {c.at === "end" ? "结束时" : "开始时"}：
                {c.before} → {c.after}
              </p>
            ))}
            <button onClick={() => setDialog(null)}>关闭详情</button>
          </section>
        </div>
      );
    }
    const mapping = data.worlds
      .find((w) => w.id === dialog.id)
      ?.timeBases?.find((b) => b.id === mappingEdit);
    const titles: Record<string, string> = {
        "shared-event": "创建并引用同一共享事件",
        line: "叙事线设置",
        world: "世界线设置",
        volume: "卷设置",
        chapter: "章节设置",
        group: "归组所选",
        assign: "分配卷章",
        move: "移动卡片",
        "import-card": "从其他线引入",
        "delete-card": "删除卡片 / 取消分组",
        "delete-event": "删除事件",
        fork: "建立历史分支",
        period: "时期设置",
        connection: "跨世界连接",
      },
      previous =
        dialog.kind === "world"
          ? data.worlds.find((w) => w.id === dialog.id)
          : null,
      ch = data.chapters.find((c) => c.id === dialog.id),
      v = data.volumes.find((v) => v.id === dialog.id),
      p = data.periods.find((p) => p.id === dialog.id),
      connection = data.connections.find((c) => c.id === dialog.id);
    const lineVolumes = data.volumes.filter(v => v.line === lineId);
    const paths = query.data?.manuscriptPaths;
    const singleContainer = lineVolumes.length === 1 && paths?.[lineVolumes[0].id]?.length === 0
      ? lineVolumes[0].id : undefined;
    if (dialog.kind === "world") {
      const isNew = !dialog.id;
      const fid = (name: string) => `${dialogUid}-${name}`;
      return (
        <div className={s.dialog} role="dialog" aria-modal="true" aria-label="世界线设置">
          <form className={s.worldForm} onSubmit={submitDialog}>
            <header className={s.worldHead}>
              <h3>世界线设置</h3>
              {isNew && <p>名称与历法决定这条世界线上的时间怎么显示。</p>}
            </header>
            <div className={s.worldBody}>
              <section className={s.worldGroup}>
                <h4>基础</h4>
                <div className={s.worldField}>
                  <label htmlFor={fid("name")}>名称</label>
                  <input id={fid("name")} name="title" required placeholder="世界线名称" defaultValue={previous?.name || ""} />
                </div>
              </section>
              <section className={s.worldGroup}>
                <h4>历法</h4>
                <div className={s.worldRow2}>
                  <div className={s.worldField}>
                    <label htmlFor={fid("calendar")}>历法类型</label>
                    <FormSelect
                      key={`calendar:${previous?.id ?? "new"}`}
                      id={fid("calendar")}
                      name="calendarKind"
                      defaultValue={previous?.calendar.kind || "fixed"}
                      className="w-full"
                      options={[
                        { value: "fixed", label: "固定单位换算" },
                        { value: "gregorian", label: "公历（零点填写 ISO 日期）" },
                        { value: "years", label: "仅定义年" },
                      ]}
                    />
                  </div>
                  <div className={s.worldField}>
                    <label htmlFor={fid("epoch")}>参考零点</label>
                    <input id={fid("epoch")} name="epoch" defaultValue={previous?.calendar.epoch || "故事开始"} />
                  </div>
                </div>
                <div className={s.worldRow3}>
                  <div className={s.worldField}>
                    <label htmlFor={fid("day")}>一天的小时数</label>
                    <input id={fid("day")} name="day" type="number" min="1" defaultValue={previous?.calendar.hoursPerDay || 24} />
                  </div>
                  <div className={s.worldField}>
                    <label htmlFor={fid("month")}>一月天数</label>
                    <input id={fid("month")} name="month" type="number" min="1" placeholder="留空未知" defaultValue={previous?.calendar.daysPerMonth ?? ""} />
                  </div>
                  <div className={s.worldField}>
                    <label htmlFor={fid("year")}>一年月数</label>
                    <input id={fid("year")} name="year" type="number" min="1" placeholder="留空未知" defaultValue={previous?.calendar.monthsPerYear ?? ""} />
                  </div>
                </div>
              </section>
              <details className={s.worldBases}>
                <summary>添加或修改时间基准映射</summary>
                <p className={s.worldHint}>只改变刻度显示，不移动事件。对应值留空即保留未知。</p>
                <div className={s.worldBasesBody}>
                  <div className={s.worldField}>
                    <label htmlFor={fid("base")}>时间基准</label>
                    <FormSelect
                      id={fid("base")}
                      name="baseId"
                      value={mappingEdit}
                      onValueChange={setMappingEdit}
                      className="w-full"
                      options={[
                        { value: "", label: "新增基准" },
                        ...(previous?.timeBases ?? []).map((b) => ({ value: b.id, label: b.name })),
                      ]}
                    />
                  </div>
                  <div key={mapping?.id || "new"} className={s.worldBasesFields}>
                    {mapping && (
                      <div className={s.worldCheck}>
                        <input id={fid("remove-base")} type="checkbox" name="removeBase" />
                        <label htmlFor={fid("remove-base")}>删除此时间基准</label>
                      </div>
                    )}
                    <div className={s.worldRow2}>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-anchor")}>参考点</label>
                        <FormSelect
                          key={`anchor:${mapping?.id ?? "new"}`}
                          id={fid("base-anchor")}
                          name="baseAnchor"
                          defaultValue={mapping?.anchor || ""}
                          className="w-full"
                          options={[
                            { value: "", label: "本世界零点" },
                            ...(previous ? worldEvents(data, previous.id).map((e) => ({ value: e.id, label: e.title })) : []),
                          ]}
                        />
                      </div>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-boundary")}>事件参考边界</label>
                        <FormSelect
                          key={`boundary:${mapping?.id ?? "new"}`}
                          id={fid("base-boundary")}
                          name="baseBoundary"
                          defaultValue={mapping?.boundary || "start"}
                          className="w-full"
                          options={[
                            { value: "start", label: "开始" },
                            { value: "end", label: "结束" },
                          ]}
                        />
                      </div>
                    </div>
                    <div className={s.worldRow2}>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-name")}>基准名称</label>
                        <input id={fid("base-name")} name="baseName" defaultValue={mapping?.name || ""} placeholder="公元 / 大乾 / 星际 / 事件参考" />
                      </div>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-kind")}>历法</label>
                        <FormSelect
                          key={`kind:${mapping?.id ?? "new"}`}
                          id={fid("base-kind")}
                          name="baseKind"
                          defaultValue={mapping?.calendar.kind || "fixed"}
                          className="w-full"
                          options={[
                            { value: "fixed", label: "相对小时" },
                            { value: "gregorian", label: "公历" },
                            { value: "years", label: "年" },
                          ]}
                        />
                      </div>
                    </div>
                    <div className={s.worldRow2}>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-epoch")}>显示零点</label>
                        <input id={fid("base-epoch")} name="baseEpoch" defaultValue={mapping?.calendar.epoch || ""} placeholder="公历示例：2000-01-01T00:00:00Z" />
                      </div>
                      <div className={s.worldField}>
                        <label htmlFor={fid("base-offset")}>参考点对应值（留空未知）</label>
                        <input id={fid("base-offset")} type="number" step="any" name="baseOffset" defaultValue={mapping?.offset ?? ""} />
                      </div>
                    </div>
                    <div className={s.worldField}>
                      <label htmlFor={fid("base-scale")}>本线一单位对应多少显示单位</label>
                      <input id={fid("base-scale")} type="number" step="any" min="0.000001" name="baseScale" defaultValue={mapping?.scale ?? 1} />
                    </div>
                  </div>
                </div>
              </details>
            </div>
            {message && <p role="alert" className={s.worldAlert}>{message}</p>}
            <footer className={s.worldFoot}>
              {!isNew && (
                <button
                  type="button"
                  className={s.worldDanger}
                  disabled={readonly}
                  onClick={async () => {
                    if (await save([{ kind: "delete", collection: "worlds", id: dialog.id! }])) setDialog(null);
                  }}
                >
                  删除（有引用时先解除，可撤销）
                </button>
              )}
              <span className={s.worldSpacer} />
              <button type="button" className={s.worldCancel} onClick={() => setDialog(null)}>取消</button>
              <button className={s.worldPrimary} disabled={readonly}>确认</button>
            </footer>
          </form>
        </div>
      );
    }
    return (
      <div
        className={s.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={titles[dialog.kind]}
      >
        <form onSubmit={submitDialog}>
          <h3>{titles[dialog.kind]}</h3>
          {dialog.id &&
            [
              "line",
              "world",
              "volume",
              "chapter",
              "period",
              "connection",
            ].includes(dialog.kind) && (
              <button
                type="button"
                disabled={readonly}
                onClick={async () => {
                  const collection = (
                    {
                      line: "lines",
                      world: "worlds",
                      volume: "volumes",
                      chapter: "chapters",
                      period: "periods",
                      connection: "connections",
                    } as const
                  )[dialog.kind as "line"];
                  if (
                    await save([{ kind: "delete", collection, id: dialog.id! }])
                  )
                    setDialog(null);
                }}
              >
                删除（有引用时先解除，可撤销）
              </button>
            )}
          {![
            "assign",
            "move",
            "import-card",
            "delete-card",
            "delete-event",
          ].includes(dialog.kind) && (
            <label>
              名称
              <input
                name="title"
                required
                defaultValue={
                  previous?.name ||
                  data.lines.find((l) => l.id === dialog.id)?.name ||
                  ch?.title ||
                  v?.title ||
                  p?.title ||
                  connection?.title ||
                  ""
                }
              />
            </label>
          )}
          {dialog.kind === "shared-event" && (
            <>
              <label>
                所属世界线
                <FormSelect
                  name="world"
                  options={data.worlds.map((w) => ({ value: w.id, label: w.name }))}
                />
              </label>
              <label>
                开始时间（留空待定）
                <input name="eventTime" type="number" />
              </label>
              <p>
                创建同一份共享事件；本卡披露内容另行填写。之后可在世界线补充事实。
              </p>
            </>
          )}
          {/* docs/643: the worldline dialog is rendered by the early return above; the three world blocks below are unreachable. */}
          {dialog.kind === "world" && (
            <>
              <label>
                历法类型
                <FormSelect
                  name="calendarKind"
                  defaultValue={previous?.calendar.kind || "fixed"}
                  options={[
                    { value: "fixed", label: "固定单位换算" },
                    { value: "gregorian", label: "公历（零点填写 ISO 日期）" },
                    { value: "years", label: "仅定义年" },
                  ]}
                />
              </label>
              <label>
                参考零点
                <input
                  name="epoch"
                  defaultValue={previous?.calendar.epoch || "故事开始"}
                />
              </label>
              <label>
                一天的小时数
                <input
                  name="day"
                  type="number"
                  min="1"
                  defaultValue={previous?.calendar.hoursPerDay || 24}
                />
              </label>
            </>
          )}
          {dialog.kind === "world" && (
            <>
              <label>
                一月天数（留空未知）
                <input
                  name="month"
                  type="number"
                  min="1"
                  defaultValue={previous?.calendar.daysPerMonth ?? ""}
                />
              </label>
              <label>
                一年月数（留空未知）
                <input
                  name="year"
                  type="number"
                  min="1"
                  defaultValue={previous?.calendar.monthsPerYear ?? ""}
                />
              </label>
            </>
          )}
          {dialog.kind === "world" && (
            <details>
              <summary>添加或修改时间基准映射</summary>
              <p>只改变刻度显示，不移动事件。对应值留空即保留未知。</p>
              <label>
                时间基准
                <FormSelect
                  name="baseId"
                  value={mappingEdit}
                  onValueChange={setMappingEdit}
                  options={[
                    { value: "", label: "新增基准" },
                    ...(previous?.timeBases ?? []).map((b) => ({ value: b.id, label: b.name })),
                  ]}
                />
              </label>
              <div key={mapping?.id || "new"}>
                <label>
                  参考点
                  <FormSelect
                    name="baseAnchor"
                    defaultValue={mapping?.anchor || ""}
                    options={[
                      { value: "", label: "本世界零点" },
                      ...(previous ? worldEvents(data, previous.id).map((e) => ({ value: e.id, label: e.title })) : []),
                    ]}
                  />
                </label>
                <label>
                  事件参考边界
                  <FormSelect
                    name="baseBoundary"
                    defaultValue={mapping?.boundary || "start"}
                    options={[
                      { value: "start", label: "开始" },
                      { value: "end", label: "结束" },
                    ]}
                  />
                </label>
                {mapping && (
                  <label>
                    <input type="checkbox" name="removeBase" />
                    删除此时间基准
                  </label>
                )}

                <label>
                  基准名称
                  <input
                    name="baseName"
                    defaultValue={mapping?.name || ""}
                    placeholder="公元 / 大乾 / 星际 / 事件参考"
                  />
                </label>
                <label>
                  历法
                  <FormSelect
                    name="baseKind"
                    defaultValue={mapping?.calendar.kind || "fixed"}
                    options={[
                      { value: "fixed", label: "相对小时" },
                      { value: "gregorian", label: "公历" },
                      { value: "years", label: "年" },
                    ]}
                  />
                </label>
                <label>
                  显示零点
                  <input
                    name="baseEpoch"
                    defaultValue={mapping?.calendar.epoch || ""}
                    placeholder="公历示例：2000-01-01T00:00:00Z"
                  />
                </label>
                <label>
                  参考点对应值（留空未知）
                  <input
                    type="number"
                    step="any"
                    name="baseOffset"
                    defaultValue={mapping?.offset ?? ""}
                  />
                </label>
                <label>
                  本线一单位对应多少显示单位
                  <input
                    type="number"
                    step="any"
                    min="0.000001"
                    name="baseScale"
                    defaultValue={mapping?.scale ?? 1}
                  />
                </label>
              </div>
            </details>
          )}
          {dialog.kind === "import-card" && (
            <>
              <label>
                来源卡片
                <FormSelect
                  name="sourceCard"
                  required
                  options={data.cards
                    .filter((c) => c.line !== lineId)
                    .map((c) => ({
                      value: c.id,
                      label: `${data.lines.find((l) => l.id === c.line)?.name} · ${c.title}`,
                    }))}
                />
              </label>
              <p>
                复制为本线当前层的独立卡片并保留子树，共用原事件事实。不会改变来源线，也不继承来源卷章。
              </p>
            </>
          )}
          {dialog.kind === "volume" && (
            <label>
              卷概要
              <input name="summary" defaultValue={v?.summary || ""} />
            </label>
          )}
          {["chapter", "volume"].includes(dialog.kind) && (
            <label>
              编排序号（从0开始）
              <input
                name="order"
                type="number"
                min="0"
                defaultValue={
                  ch?.order ??
                  v?.order ??
                  (dialog.kind === "chapter"
                    ? data.chapters.length
                    : data.volumes.length)
                }
              />
            </label>
          )}
          {dialog.kind === "chapter" && (
            <>
              {singleContainer ? (
                <input type="hidden" name="volume" value={singleContainer} />
              ) : (
                <label>
                  {lineVolumes.some(v => paths?.[v.id]) ? "所属分组" : "所属卷"}
                  <FormSelect
                    name="volume"
                    defaultValue={ch?.volume ?? dialog.volume ?? ""}
                    placeholder="未分卷"
                    options={[
                      { value: "", label: "未分卷" },
                      ...lineVolumes.map(v => ({
                        value: v.id, label: paths?.[v.id]?.map(p => p.title).join(" › ") || v.title,
                      })),
                    ]}
                  />
                </label>
              )}
              <ChapterRangeFields
                key={ch?.id || "new"}
                minimum={ch?.wordMin ?? 2000}
                maximum={ch?.wordBudget ?? 3000}
              />
            </>
          )}
          {dialog.kind === "group" && (
            <p>
              所选 {selected.length}{" "}
              张卡片按当前顺序集中到首张所选位置，成为新父卡片的子卡片。非连续选择会跨过未选内容；其余卡片相对顺序不变。
            </p>
          )}
          {dialog.kind === "assign" && (
            <label>
              归属章节
              <FormSelect
                name="chapter"
                placeholder="未分章"
                options={[
                  { value: "", label: "未分章" },
                  ...data.chapters
                    .filter((c) => c.line === lineId)
                    .map((ch) => ({ value: ch.id, label: ch.title })),
                ]}
              />
            </label>
          )}
          {dialog.kind === "move" && (
            <>
              <FormSelect
                ariaLabel="目标叙事线"
                name="line"
                defaultValue={lineId}
                options={data.lines.map((l) => ({ value: l.id, label: l.name }))}
              />
              <FormSelect
                ariaLabel="目标父卡片"
                name="parent"
                placeholder="根层"
                options={[
                  { value: "", label: "根层" },
                  ...data.cards.map((c) => ({
                    value: c.id,
                    label: `${data.lines.find((l) => l.id === c.line)?.name} · ${c.title}`,
                  })),
                ]}
              />
              <p>跨线移动保留子树和引用，清除原线卷章归属。</p>
            </>
          )}
          {dialog.kind.startsWith("delete") && (
            <p>
              {dialog.kind === "delete-event" && dialog.ids
                ? `删除 ${dialog.ids.length} 个事件：${dialog.ids.slice(0, 5).map((x) => findWorldEvent(x)?.title ?? x).join("、")}${dialog.ids.length > 5 ? ` 等 ${dialog.ids.length} 个` : ""}。存在叙事引用、子事件或时间依赖时会阻止删除，一个都不会删除。删除后可撤销恢复。`
                : dialog.kind === "delete-event"
                ? "删除该事件；存在叙事引用、子事件或时间依赖时会阻止删除。删除后可撤销恢复。"
                : "父卡片的直接子卡片会提升一级；共享事件、正文和历史保留。"}
            </p>
          )}
          {dialog.kind === "fork" && (
            <p>冻结所选事件结束之前的完整历史，不复制未来，也不改原世界。</p>
          )}
          {dialog.kind === "period" && (
            <>
              <label>
                开始（{timeUnit(activeCalendar)}）
                <input
                  type="number"
                  name="start"
                  defaultValue={dialog.rangeDraft?.start ?? p?.start ?? 0}
                />
              </label>
              <label>
                结束（留空未定）
                <input
                  type="number"
                  name="end"
                  defaultValue={
                    dialog.rangeDraft
                      ? (dialog.rangeDraft.end ?? "")
                      : (p?.end ?? "")
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  name="ongoing"
                  defaultChecked={p?.ongoing ?? false}
                />
                持续中（结束时间保持未定）
              </label>
              <label>
                或共用事件范围
                <FormSelect
                  name="event"
                  defaultValue={p?.event || ""}
                  placeholder="独立时期"
                  options={[
                    { value: "", label: "独立时期" },
                    ...worldEvents(data, worldId).map((e) => ({ value: e.id, label: e.title })),
                  ]}
                />
              </label>
            </>
          )}
          {dialog.kind === "connection" && (
            <>
              <FormSelect
                name="kind"
                ariaLabel="连接类型"
                defaultValue={connection?.kind}
                options={[
                  { value: "穿越 / 虫洞", label: "穿越 / 虫洞" },
                  { value: "同一历史回返", label: "同一历史回返" },
                ]}
              />
              {["from", "to"].map((key) => (
                <label key={key}>
                  {key === "from" ? "离开事件" : "抵达事件"}
                  <FormSelect
                    name={key}
                    required
                    defaultValue={
                      connection
                        ? `${connection[key as "from" | "to"].line}|${connection[key as "from" | "to"].event}`
                        : undefined
                    }
                    options={data.worlds.flatMap((w) =>
                      worldEvents(data, w.id).map((e) => ({
                        value: `${w.id}|${e.id}`,
                        label: `${w.name} · ${e.title}`,
                      })),
                    )}
                  />
                </label>
              ))}
            </>
          )}
          <div className={s.footer}>
            <button type="button" onClick={() => setDialog(null)}>
              取消
            </button>
            <button disabled={readonly}>确认</button>
          </div>
          {message && <p role="alert">{message}</p>}
        </form>
      </div>
    );
  }
  if (query.isPending)
    return <div className={s.workspace}>加载世界线与叙事线…</div>;
  if (query.error)
    return (
      <div className={s.workspace}>
        <p role="alert">{query.error.message}</p>
        <button onClick={() => void query.refetch()}>重试</button>
      </div>
    );
  return (
    <div
      className={`${s.workspace} ${mode === "world" ? s.worldWorkspace : ""}`}
    >
      {mode === "world" ? (
        <WorldlineHeader
          version={query.data?.version}
          readonly={!!query.data?.readonly}
          saveState={saveState}
          canUndo={!readonly && !!planningUndoTarget(query.data?.history ?? [], query.data?.version ?? 0)}
          onUndo={async () => {
            const h = planningUndoTarget(query.data?.history ?? [], query.data?.version ?? 0);
            if (h) await save([], { action: "restore", snapshotId: h.id });
          }}
        />
      ) : (
        <header className={s.toolbar}>
          <h2>{mode === "projection" ? "大纲" : "叙事线"}</h2>
          <small>
            版本 {query.data?.version} ·{" "}
            {mode === "projection"
              ? "只读投影"
              : query.data?.readonly
                ? "只读"
                : "修改保存到当前作品"}
          </small>
          {mode !== "projection" && (
            <button
              disabled={
                readonly ||
                !planningUndoTarget(
                  query.data?.history ?? [],
                  query.data?.version ?? 0,
                )
              }
              onClick={async () => {
                const h = planningUndoTarget(
                  query.data?.history ?? [],
                  query.data?.version ?? 0,
                );
                if (h) await save([], { action: "restore", snapshotId: h.id });
              }}
            >
              撤销上次规划修改
            </button>
          )}
        </header>
      )}
      {message && (
        <div className={s.notice} role="status">
          {message}
        </div>
      )}
      {mode === "world" ? (
        renderWorld()
      ) : (
        <>
          <div className={s.toolbar}>
            <SelectField
              ariaLabel="当前叙事线"
              value={lineId}
              onValueChange={(value) => {
                setLine(value);
                setParent(null);
                setSelected([]);
              }}
              options={data.lines.map((l) => ({
                value: l.id,
                label: `${l.name}${l.primary ? " · 主" : ""}`,
              }))}
            />
            {mode !== "projection" && (
              <>
                <button
                  disabled={readonly}
                  onClick={() => setDialog({ kind: "line" })}
                >
                  ＋ 叙事线
                </button>
                <button
                  disabled={readonly || !lineId}
                  onClick={() => setDialog({ kind: "line", id: lineId })}
                >
                  叙事线设置
                </button>
                <button
                  disabled={readonly || !lineId || activeLine?.primary}
                  onClick={() =>
                    void save(
                      data.lines.map((l) => ({
                        kind: "put",
                        collection: "lines",
                        value: { id: l.id, primary: l.id === lineId },
                      })),
                    )
                  }
                >
                  设为主叙事线
                </button>
                <button
                  onClick={() => {
                    setView("cards");
                    setSelected([]);
                  }}
                  aria-pressed={view === "cards"}
                >
                  结构编排
                </button>
                <button
                  onClick={() => {
                    setView("chapters");
                    setSelected([]);
                  }}
                  aria-pressed={view === "chapters"}
                >
                  卷章大纲
                </button>
                <button
                  onClick={() => setView("preview")}
                  aria-pressed={view === "preview"}
                >
                  披露预览
                </button>
              </>
            )}
          </div>
          {!data.lines.length ? (
            <div className={s.empty}>
              <p>
                可以先写细纲，再安排卷章。已有大纲可接入，正文与历史保持不变。
              </p>
              <button
                disabled={readonly}
                onClick={() => void save([], { action: "import" })}
              >
                接入已有大纲 / 开始构思
              </button>
            </div>
          ) : mode === "projection" ? (
            renderChapters(true)
          ) : (
            <div className={s.layout}>
              <aside className={s.tree}>
                {data.lines.map((l) => (
                  <section key={l.id}>
                    <button
                      className={s.rootLine}
                      aria-label={`打开叙事线：${l.name}`}
                      aria-current={
                        lineId === l.id && parent === null && view === "cards"
                          ? "page"
                          : undefined
                      }
                      onClick={(e) => {
                        e.currentTarget
                          .closest(`.${s.workspace}`)
                          ?.scrollTo({ top: 0 });
                        setDraft(null);
                        setMessage("");
                        setClosed((ids) =>
                          ids.filter(
                            (id) =>
                              !data.cards.some(
                                (c) => c.line === l.id && c.id === id,
                              ),
                          ),
                        );
                        setLine(l.id);
                        setParent(null);
                        setSelected([]);
                        setView("cards");
                      }}
                    >
                      <BookOpen size={14} style={{ display: "inline" }} />{" "}
                      {l.name}
                    </button>
                    {treeNodes(null, l.id)}
                  </section>
                ))}
              </aside>
              <main>
                {view === "chapters" ? (
                  renderChapters()
                ) : view === "preview" ? (
                  <div>
                    {readingCards(data, lineId).flatMap((c) =>
                      c.tellings.map((t) => (
                        <section key={t.id} className={s.chapter}>
                          <h3>
                            {c.title} · {t.narrator}
                          </h3>
                          <p data-text-preview>{t.intent}</p>
                          {t.refs.map((r, i) => (
                            <p key={i} data-text-preview>{r.reveal}</p>
                          ))}
                        </section>
                      )),
                    )}
                  </div>
                ) : (
                  <>
                    <nav className={s.breadcrumbs} aria-label="叙事层级">
                      <ol>
                        <li>
                          <BookOpen size={15} aria-hidden="true" />
                          <button
                            title={activeLine?.name}
                            aria-current={parent ? undefined : "page"}
                            onClick={() => {
                              setParent(null);
                              setSelected([]);
                            }}
                          >
                            {activeLine?.name}
                          </button>
                        </li>
                        {narrativePath.map((card, index) => (
                          <li key={card.id}>
                            <ChevronRight size={13} aria-hidden="true" />
                            {index === narrativePath.length - 1 ? (
                              <span aria-current="page" title={card.title}>
                                {card.title}
                              </span>
                            ) : (
                              <button
                                title={card.title}
                                onClick={() => {
                                  setParent(card.id);
                                  setSelected([]);
                                }}
                              >
                                {card.title}
                              </button>
                            )}
                          </li>
                        ))}
                      </ol>
                    </nav>
                    <div className={s.toolbar}>
                      <button disabled={readonly} onClick={() => addCard()}>
                        ＋ 卡片
                      </button>
                      <button
                        disabled={readonly || selected.length < 2}
                        onClick={() => setDialog({ kind: "group" })}
                      >
                        归组所选
                      </button>
                      <button
                        disabled={readonly || !selected.length}
                        onClick={() => setDialog({ kind: "assign" })}
                      >
                        分配卷章
                      </button>
                      <button
                        disabled={
                          readonly || !data.cards.some((c) => c.line !== lineId)
                        }
                        onClick={() => setDialog({ kind: "import-card" })}
                      >
                        从其他线引入
                      </button>
                      <small>已选 {selected.length} 张</small>
                      {!!selected.length && (
                        <button onClick={() => setSelected([])}>
                          取消选择
                        </button>
                      )}
                    </div>
                    <div className={s.cards}>
                      {siblings.map((c, i) => (
                        <div key={c.id}>
                          <button
                            className={s.insert}
                            aria-label={`在${c.title}之前插入卡片`}
                            data-drop-before={c.id}
                            disabled={readonly || !!draft}
                            onDragOver={(e) => {
                              if (dragId) e.preventDefault();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (dragId && dragId !== c.id)
                                void save([
                                  {
                                    kind: "move",
                                    id: dragId,
                                    line: lineId,
                                    parent,
                                    before: c.id,
                                  },
                                ]);
                              setDragId(null);
                            }}
                            onClick={() => addCard(c.id)}
                          >
                            ＋
                          </button>
                          {draft &&
                            !data.cards.some((c) => c.id === draft.id) &&
                            newBefore.current === c.id && (
                              <div style={{ marginBottom: 30 }}>
                                {cardEditor()}
                              </div>
                            )}
                          {draft?.id === c.id ? cardEditor() : renderCard(c, i)}
                        </div>
                      ))}
                      {draft &&
                        !data.cards.some((c) => c.id === draft.id) &&
                        !newBefore.current &&
                        cardEditor()}
                      <button
                        className={s.insert}
                        aria-label="在末尾插入卡片"
                        data-drop-before=""
                        disabled={readonly || !!draft}
                        onDragOver={(e) => {
                          if (dragId) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragId && siblings.at(-1)?.id !== dragId)
                            void save([
                              {
                                kind: "move",
                                id: dragId,
                                line: lineId,
                                parent,
                                before: null,
                              },
                            ]);
                          setDragId(null);
                        }}
                        onClick={() => addCard()}
                      >
                        ＋
                      </button>
                    </div>
                    <p className={s.muted}>
                      单击选择 · Shift单击多选同层 · 拖动换序 · 双击原位编辑
                    </p>
                  </>
                )}
              </main>
            </div>
          )}
        </>
      )}
      {!!query.data?.proposals?.length && mode !== "projection" && (
        <details>
          <summary>AI规划建议（采用前不改变事实）</summary>
          {query.data.proposals.map((p) => (
            <section className={s.chapter} key={p.id}>
              <p>规划修改建议 · 采用后同步世界线、叙事线和卷章投影</p>
              <ul>
                {(
                  (p.snapshot as { operations?: PlanningOperation[] })
                    .operations ?? []
                ).map((op, i) => (
                  <li key={i}>
                    {op.kind === "put"
                      ? `${{ worlds: "世界线", lines: "叙事线", events: "事件", periods: "时期", cards: "卡片", volumes: "卷", chapters: "章", connections: "世界连接" }[op.collection]}：${String(op.value.title || op.value.name || (data[op.collection].find((v) => v.id === op.value.id) && ("title" in data[op.collection].find((v) => v.id === op.value.id)! ? (data[op.collection].find((v) => v.id === op.value.id)! as { title: string }).title : (data[op.collection].find((v) => v.id === op.value.id)! as { name: string }).name)) || "已有条目")}`
                      : op.kind === "delete"
                        ? `删除：${op.id}`
                        : op.kind === "group"
                          ? `归组${op.ids.length}张卡片：${op.title}`
                          : op.kind === "fork"
                            ? `历史分支：${op.name}`
                            : `${op.kind === "copy" ? "复制" : "移动"}卡片：${op.id}`}
                  </li>
                ))}
              </ul>
              <details>
                <summary>查看叙述与披露内容</summary>
                {(
                  (p.snapshot as { operations?: PlanningOperation[] })
                    .operations ?? []
                )
                  .filter((op) => op.kind === "put")
                  .map((op, i) =>
                    op.kind === "put" ? (
                      <section key={i}>
                        <strong>
                          {String(op.value.title || op.value.name || "")}
                        </strong>
                        {typeof op.value.fact === "string" && (
                          <p data-text-preview>{op.value.fact}</p>
                        )}
                        {Array.isArray(op.value.materialRefs) && materialNotes(op.value.materialRefs.flatMap(r => { const parsed = materialRefSchema.safeParse(r); return parsed.success ? [parsed.data] : []; }))}
                        {Array.isArray(op.value.tellings) &&
                          op.value.tellings.map((t, j) => {
                            const telling = tellingSchema.safeParse(t);
                            return telling.success ? (
                              <div key={j}>
                                <p>
                                  {telling.data.narrator} ·{" "}
                                  {telling.data.reliability}：
                                  <span data-text-preview>{telling.data.intent}</span>
                                </p>
                                {materialNotes(telling.data.materialRefs)}
                                {telling.data.refs.map((r, k) => (
                                  <p key={k}>
                                    披露：<span data-text-preview>{r.reveal}</span>；保留：<span data-text-preview>{r.withheld}</span>
                                  </p>
                                ))}
                              </div>
                            ) : null;
                          })}
                      </section>
                    ) : null,
                  )}
              </details>
              <button
                disabled={readonly}
                onClick={() =>
                  void save([], { action: "apply-proposal", proposalId: p.id })
                }
              >
                采用此建议
              </button>
            </section>
          ))}
        </details>
      )}
      {renderDialog()}
    </div>
  );
}
function chineseOrdinal(n: number): string {
  const digits = "零一二三四五六七八九";
  if (n < 10) return digits[n];
  if (n < 100)
    return `${n < 20 ? "" : digits[Math.floor(n / 10)]}十${n % 10 ? digits[n % 10] : ""}`;
  return String(n);
}
function WordRange({
  title,
  minimum,
  maximum,
  disabled,
  onChange,
}: {
  title: string;
  minimum: number;
  maximum: number;
  disabled?: boolean;
  onChange: (min: number, max: number) => void;
}) {
  const scale = Math.min(
    200000,
    Math.max(10000, Math.ceil(Math.max(minimum, maximum) / 1000) * 1000),
  );
  return (
    <div className={s.wordRange}>
      <div className={s.row}>
        <label>
          下限{" "}
          <input
            name="minimum"
            type="number"
            min="0"
            max="200000"
            required
            aria-label={`${title}字数下限`}
            value={minimum}
            disabled={disabled}
            onChange={(e) => onChange(Number(e.target.value), maximum)}
          />
        </label>
        <span className={s.muted}>至</span>
        <label>
          上限{" "}
          <input
            name="budget"
            type="number"
            min="1"
            max="200000"
            required
            aria-label={`${title}字数上限`}
            value={maximum}
            disabled={disabled}
            onChange={(e) => onChange(minimum, Number(e.target.value))}
          />
        </label>
        <span className={s.muted}>字</span>
      </div>
      <Slider.Root
        className={s.rangeRoot}
        min={0}
        max={scale}
        step={100}
        disabled={disabled}
        value={[
          Math.max(0, Math.min(minimum, maximum, scale)),
          Math.max(0, Math.min(maximum, scale)),
        ]}
        onValueChange={(values) => onChange(values[0], Math.max(1, values[1]))}
      >
        <Slider.Control className={s.rangeControl}>
          <Slider.Track className={s.rangeTrack}>
            <Slider.Indicator className={s.rangeIndicator} />
          </Slider.Track>
          <Slider.Thumb
            index={0}
            className={s.rangeThumb}
            aria-label={`${title}下限滑块`}
          />
          <Slider.Thumb
            index={1}
            className={s.rangeThumb}
            aria-label={`${title}上限滑块`}
          />
        </Slider.Control>
      </Slider.Root>
      {minimum > maximum && (
        <span role="alert" className={s.error}>
          下限不能超过上限
        </span>
      )}
    </div>
  );
}
function ChapterRangeFields({
  minimum,
  maximum,
}: {
  minimum: number;
  maximum: number;
}) {
  const [range, setRange] = useState([minimum, maximum]);
  return (
    <WordRange
      title="章节"
      minimum={range[0]}
      maximum={range[1]}
      onChange={(min, max) => setRange([min, max])}
    />
  );
}
function BudgetForm({
  title,
  chapterId,
  minimum,
  budget,
  cards,
  allCards,
  expanded,
  onToggle,
  disabled,
  onSave,
  onLocate,
}: {
  title: string;
  chapterId: string;
  minimum: number;
  budget: number;
  cards: NarrativeCard[];
  allCards: NarrativeCard[];
  expanded: boolean;
  onToggle: () => void;
  disabled: boolean;
  onSave: (
    minimum: number,
    budget: number,
    alloc: { id: string; wordBudget: number | null }[],
  ) => Promise<boolean>;
  onLocate: (c: NarrativeCard) => void;
}) {
  const [range, setRange] = useState([minimum, budget]),
    [amounts, setAmounts] = useState<Record<string, string>>(
      Object.fromEntries(
        cards.map((c) => [c.id, c.wordBudget?.toString() ?? ""]),
      ),
    );
  const allocated = Object.values(amounts).reduce(
    (sum, v) => sum + Number(v || 0),
    0,
  );
  const depthOf = (c: NarrativeCard) => {
    let depth = 0,
      parent = c.parent;
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const ancestor = allCards.find((a) => a.id === parent);
      if (!ancestor) break;
      depth++;
      parent = ancestor.parent;
    }
    return depth;
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(
          range[0],
          range[1],
          cards.map((c) => ({
            id: c.id,
            wordBudget: amounts[c.id] === "" ? null : Number(amounts[c.id]),
          })),
        );
      }}
    >
      <div className={s.budget}>
        <WordRange
          title={title}
          minimum={range[0]}
          maximum={range[1]}
          disabled={disabled}
          onChange={(min, max) => setRange([min, max])}
        />
        <span className={s.muted}>
          已分配 {allocated} · 上限余量 {range[1] - allocated}
        </span>
      </div>
      <div className={s.chapterDisclosure}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`chapter-cards-${chapterId}`}
          onClick={onToggle}
        >
          <ChevronRight
            size={14}
            className={expanded ? s.expandedChevron : undefined}
          />
          {expanded ? "收起" : "展开"} {allCards.length} 张叙事卡片
        </button>
        <span className={s.muted}>
          双击章节卡片也可{expanded ? "收起" : "展开"}
        </span>
      </div>
      <div id={`chapter-cards-${chapterId}`} hidden={!expanded}>
        {!allCards.length && (
          <p className={s.empty}>
            本章尚未分配叙事卡片，可在结构编排中选择卡片后分配到本章。
          </p>
        )}
        {allCards.map((c) => (
          <article
            key={c.id}
            className={s.chapterStory}
            style={{ marginInlineStart: Math.min(5, depthOf(c)) * 16 }}
            aria-label={c.title}
          >
            <div className={s.row}>
              <strong>{c.title}</strong>
              <span className={s.muted}>
                {cards.some((a) => a.id === c.id) ? "讲述内容" : "构思概要"}
              </span>
            </div>
            {c.tellings.map((t) => (
              <div className={s.chapterTelling} key={t.id}>
                <span className={s.muted}>{t.narrator || "待定视角"}</span>
                {t.intent && <p data-text-preview>{t.intent}</p>}
                {t.refs.map(
                  (r, i) =>
                    r.reveal && (
                      <p data-text-preview className={s.muted} key={i}>
                        {r.reveal}
                      </p>
                    ),
                )}
              </div>
            ))}
            <div className={s.row}>
              {cards.some((a) => a.id === c.id) && (
                <label>
                  字数{" "}
                  <input
                    aria-label={`${c.title}字数预算`}
                    type="number"
                    min="1"
                    max="200000"
                    placeholder="AI分配"
                    value={amounts[c.id]}
                    disabled={disabled}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAmounts((v) => ({ ...v, [c.id]: value }));
                    }}
                  />
                </label>
              )}
              <button type="button" onClick={() => onLocate(c)}>
                定位卡片
              </button>
            </div>
          </article>
        ))}
      </div>
      <button disabled={disabled || range[0] > range[1]}>保存字数范围</button>
    </form>
  );
}
