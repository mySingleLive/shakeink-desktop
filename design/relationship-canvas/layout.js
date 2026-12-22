// Frozen layout for offline UI review, bundled from character-relations/layout.ts. No production imports.
"use strict";
var graphLayout = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/components/content/character-relations/layout.ts
  var layout_exports = {};
  __export(layout_exports, {
    layoutGraph: () => layoutGraph,
    pageLabels: () => pageLabels,
    zoomCamera: () => zoomCamera
  });
  var graphemes = new Intl.Segmenter(void 0, { granularity: "grapheme" });
  function nameSize(name, dense, center = false) {
    const chars = Array.from(graphemes.segment(name), (token) => token.segment);
    const count = Math.max(1, Math.ceil(chars.length / (dense ? 8 : 10)));
    const columns = Math.ceil(chars.length / count);
    const lines = Array.from({ length: count }, (_, i) => chars.slice(i * columns, (i + 1) * columns).join(""));
    const font = center ? dense ? 1.5 : 1.64 : dense ? 1.22 : 1.32;
    return { lines, width: (columns * 1.07 + 0.3) * font, height: (0.42 + count * 1.3) * font };
  }
  function portrait(radius, name) {
    const offset = (name.height - 0.35) / 2;
    return { x: 0, y: offset, w: Math.max(radius + 0.35, name.width / 2), h: radius + 0.35 + offset };
  }
  function zoomCamera(camera, value, anchor) {
    const zoom = Math.min(3, Math.max(0.4, value));
    const ratio = zoom / camera.zoom;
    return {
      zoom,
      x: anchor.x + (camera.x - anchor.x) * ratio,
      y: anchor.y + (camera.y - anchor.y) * ratio
    };
  }
  function pageLabels(sets) {
    const rows = sets.flatMap((set) => set.rows);
    if (rows.length <= 5) return [rows];
    const pages = [[]];
    for (const set of sets) {
      if (pages.at(-1).length + set.rows.length > 4) pages.push([]);
      pages.at(-1).push(...set.rows);
    }
    return pages;
  }
  function ring(count, width, height, offset) {
    const steps = [];
    let length = 0;
    for (let i = 0; i <= 360; i++) {
      const angle = (i - 90) * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const scale = Math.pow(Math.abs(cos) ** 2.7 + Math.abs(sin) ** 2.7, -1 / 2.7);
      const x = width * cos * scale, y = height * sin * scale;
      const prev = steps.at(-1);
      if (prev) length += Math.max(Math.abs(x - prev.x), Math.abs(y - prev.y) * 1.1);
      steps.push({ x, y, length });
    }
    let j = 1;
    return Array.from({ length: count }, (_, i) => {
      const target = (i + offset) * length / count;
      while (steps[j].length < target) j++;
      const a = steps[j - 1], b = steps[j];
      const t = (target - a.length) / (b.length - a.length);
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    });
  }
  function positions(n, w, h, dense, r) {
    if (!dense) {
      return Array.from({ length: n }, (_, i) => {
        const angle = [0, 0, 0, -90, -45, -90, -60][n] * Math.PI / 180 + i * Math.PI * 2 / n;
        const ry = Math.min(h * (n === 4 ? 0.46 : n === 6 ? 0.39 : 0.35), (h / 2 - r - 3) / (n === 4 ? 0.707 : n === 6 ? 0.866 : 1));
        return { x: Math.cos(angle) * w * (n === 4 ? 0.48 : 0.39), y: Math.sin(angle) * ry };
      });
    }
    const inner = Math.round(n * 0.16), middle = Math.round(n * 0.33);
    const rings = n <= 16 ? [[n, 0.93]] : n <= 36 ? [[middle, 0.55], [n - middle, 1]] : [[inner, 0.415], [middle, 0.715], [n - middle - inner, 1]];
    return rings.flatMap(([count, radius], i) => ring(count, (w / 2 - 3) * radius, (h / 2 - r - 2.6) * radius, [0.16, 0.48, 0.1][i]));
  }
  function project(node, gap, hub) {
    const { x, y, body, tag } = node;
    body.x = x;
    body.y = y + node.offset;
    const clearance = (box) => Math.min(
      (tag.w + box.w + 0.42) / Math.abs(x),
      (tag.h + box.h + 0.42) / Math.abs(y)
    );
    const fraction = Math.max(0.5, Math.min(1 - clearance(body), Math.max(1 - gap, clearance(hub))));
    tag.x = x * fraction;
    tag.y = y * fraction;
  }
  function separate(nodes, w, h, hub, gap) {
    const boxes = nodes.map((n) => [n.body, n.tag]);
    const center = [hub];
    for (let pass = 0; pass < 36; pass++) {
      let worst = 0;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = -1; j < i; j++) {
          const b = nodes[j];
          for (const s of boxes[i]) for (const t of boxes[j] ?? center) {
            const x = s.x - t.x, y = s.y - t.y;
            const ox = s.w + t.w + 0.38 - Math.abs(x);
            const oy = s.h + t.h + 0.44 - Math.abs(y);
            if (ox <= 0 || oy <= 0) continue;
            worst = Math.max(worst, Math.min(ox, oy));
            const dx2 = ox < oy ? x < 0 ? -ox : ox : 0;
            const dy2 = ox < oy ? 0 : y < 0 ? -oy : oy;
            a.x += dx2 * (b ? 0.55 : 1);
            a.y += dy2 * (b ? 0.55 : 1);
            project(a, gap, hub);
            if (b) {
              b.x -= dx2 * 0.55;
              b.y -= dy2 * 0.55;
              project(b, gap, hub);
            }
          }
        }
        const dx = Math.max(0, Math.abs(a.body.x) + a.body.w + 0.32 - w / 2, Math.abs(a.tag.x) + a.tag.w + 0.32 - w / 2);
        const dy = Math.max(0, Math.abs(a.body.y) + a.body.h + 0.32 - h / 2, Math.abs(a.tag.y) + a.tag.h + 0.32 - h / 2);
        if (dx || dy) {
          worst = Math.max(worst, dx, dy);
          a.x -= Math.sign(a.x) * dx;
          a.y -= Math.sign(a.y) * dy;
          project(a, gap, hub);
        }
      }
      if (worst < 0.12) return true;
    }
    return false;
  }
  function layoutGraph(items, width, height, dense, selfName = "") {
    const n = items.length;
    const gap = dense ? n > 36 ? 0.235 : n > 16 ? 0.3 : 0.39 : 0.46;
    const self = nameSize(selfName, dense, true);
    const sizes = items.map(({ name, rows }) => ({
      name: nameSize(name, dense),
      // Reserve three characters plus the spinner so the graph stays still
      // and the arrow remains visible when a short name changes to “同步中”.
      tag: Math.max(...rows.map((row) => Array.from(row.label).length), rows.length > 5 ? 5 : 4) + 2.65,
      lines: Math.min(5, rows.length)
    }));
    let unit = Math.min(12, width / 39, height / 28, dense ? Math.sqrt(width * height / (85 * n)) : 12);
    for (let attempt = 0; ; attempt++, unit *= 0.91) {
      const w = width / unit, h = height / unit;
      const r = dense ? n > 36 ? 1.25 : n > 16 ? 1.65 : 2 : Math.min(3.55, w * 0.049, h * 0.068);
      const center = dense ? 2.35 : Math.min(4.8, w * 0.074, h * 0.095);
      const hub = portrait(center, self);
      const points = positions(n, w, h, dense, r).map(({ x, y }, i) => {
        const size = sizes[i];
        const body = portrait(r, size.name);
        const tag = { x, y, w: size.tag / 2, h: size.lines };
        const node = { x, y, body, tag, name: size.name.lines, offset: y < -0.1 ? -body.y : body.y };
        project(node, gap, hub);
        return node;
      });
      const ok = hub.y + hub.h < h / 2 && separate(points, w, h, hub, gap);
      if (attempt >= 24 || ok && points.every(
        ({ tag, body }) => Math.abs(tag.x - body.x) >= tag.w + body.w + 0.2 || Math.abs(tag.y - body.y) >= tag.h + body.h + 0.2
      )) return { points, unit, hub, center, centerName: self.lines, r, w, h };
    }
  }
  return __toCommonJS(layout_exports);
})();
