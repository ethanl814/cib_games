import { useEffect, useMemo, useRef, useState } from 'react';
import type { hostView, playerView, screenView } from '../../../../server/games/turf/engine';
import { type PlacedStore, SIZE_LABEL, type TurfMap, customersAt, territories } from '../../../../shared/turf';
import { cx, money } from '../../util';

export type TurfPlayerView = NonNullable<ReturnType<typeof playerView>>;
export type TurfScreenView = ReturnType<typeof screenView>;
export type TurfHostView = ReturnType<typeof hostView>;
export type TurfRules = TurfPlayerView['rules'];

/** Distinct colours that read well on the dark map; a player's colour is their index in the round. */
export const PALETTE = ['#e6194b', '#3cb44b', '#ffe119', '#4f7df0', '#f58231', '#b45ee0', '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#36a39a', '#dcbeff', '#c58b4b', '#fffac8', '#ff8a80', '#aaffc3', '#b5b53a', '#ffd8b1', '#8c9cff', '#bdbdbd'];
export const colorOf = (i: number) => PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

// dark → teal → gold: "brighter = more customers"
const STOPS: [number, [number, number, number]][] = [
  [0, [20, 24, 31]],
  [0.18, [28, 55, 70]],
  [0.4, [36, 102, 104]],
  [0.65, [112, 150, 72]],
  [0.85, [214, 176, 74]],
  [1, [246, 222, 140]],
];
function heat(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    if (v <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1];
      const [b, cb] = STOPS[i];
      const f = (v - a) / (b - a);
      return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * f)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
const hexRgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export interface MapStore {
  /** Index into the round's players (decides the colour). */
  index: number;
  name: string;
  store: PlacedStore;
}

export interface TurfMapProps {
  map: TurfMap;
  /** Stores to draw and to split the map between. */
  stores: MapStore[];
  /** Whose territory to shade: everyone's, only `me`, or nobody's (borders still drawn). */
  tint: 'all' | 'mine' | 'none';
  me?: number;
  /** Your choice this turn: drawn solid and labelled "You"; your old spot (in `stores`) becomes a dashed ring. */
  ghost?: { x: number; y: number; size: PlacedStore['size'] } | null;
  /** Neighbourhood with this turn's event, and its badge text. */
  eventSpot?: { spot: number; badge: string } | null;
  names?: boolean;
  big?: boolean;
  /** Keep the map within this many pixels of height (the projector: one screen, no scrolling). */
  maxHeight?: number;
  onPick?: (x: number, y: number) => void;
  onHover?: (cell: { x: number; y: number } | null) => void;
}

/** The city: brightness = customers, lines = territories, dots = stores. Click to place (if onPick). */
export function TurfMapCanvas({ map, stores, tint, me, ghost, eventSpot, names = false, big = false, maxHeight, onPick, onHover }: TurfMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      let w = Math.floor(el.clientWidth);
      if (maxHeight) w = Math.min(w, Math.floor((maxHeight * map.w) / map.h));
      // on a phone the map you click on stays big enough to aim (the box scrolls sideways)
      setWidth(Math.max(onPick ? 600 : 240, w));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, [maxHeight, map.w, map.h, !!onPick]);

  const terr = useMemo(() => territories(map, stores.map((s) => s.store)), [map, stores]);
  const maxD = useMemo(() => Math.max(...map.demand), [map]);

  const cell = width / map.w;
  const height = Math.round(cell * map.h);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(height * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = width / map.w;
    // round joins: outlined text without spikes on letters like M and W
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // heat, with each territory's colour washed over it
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const c = y * map.w + x;
        let [r, g, b] = heat(Math.sqrt(map.demand[c] / maxD));
        const o = terr.owner[c];
        if (o >= 0 && tint !== 'none' && (tint === 'all' || stores[o].index === me)) {
          const [cr, cg, cb] = hexRgb(colorOf(stores[o].index));
          const a = tint === 'all' ? 0.3 : 0.38;
          r = r * (1 - a) + cr * a;
          g = g * (1 - a) + cg * a;
          b = b * (1 - a) + cb * a;
        }
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        ctx.fillRect(Math.floor(x * cs), Math.floor(y * cs), Math.ceil(cs) + 1, Math.ceil(cs) + 1);
      }
    }

    // territory borders
    if (stores.length > 1) {
      ctx.strokeStyle = 'rgba(235,238,242,0.55)';
      ctx.lineWidth = big ? 2 : 1.2;
      ctx.beginPath();
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const o = terr.owner[y * map.w + x];
          if (x + 1 < map.w && terr.owner[y * map.w + x + 1] !== o) {
            ctx.moveTo((x + 1) * cs, y * cs);
            ctx.lineTo((x + 1) * cs, (y + 1) * cs);
          }
          if (y + 1 < map.h && terr.owner[(y + 1) * map.w + x] !== o) {
            ctx.moveTo(x * cs, (y + 1) * cs);
            ctx.lineTo((x + 1) * cs, (y + 1) * cs);
          }
        }
      }
      ctx.stroke();
    }

    // Boxes already used by text, so later labels can step around them.
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    const clashes = (r: { x: number; y: number; w: number; h: number }) =>
      r.x < 0 || r.x + r.w > width || r.y < 0 || r.y + r.h > height || taken.some((t) => r.x < t.x + t.w && r.x + r.w > t.x && r.y < t.y + t.h && r.y + r.h > t.y);

    // neighbourhood names
    const fs = big ? Math.max(14, cs * 0.62) : Math.max(10, Math.min(13, cs * 0.6));
    ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    map.spots.forEach((s, k) => {
      const ev = eventSpot && eventSpot.spot === k ? ` (${eventSpot.badge} this turn)` : '';
      const text = `${s.name} ≈${s.customers.toLocaleString('en-US')}${ev}`;
      const tx = (s.x + 0.5) * cs;
      const ty = Math.max(fs + 2, (s.y - 1.6) * cs);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,12,16,0.8)';
      ctx.strokeText(text, tx, ty);
      ctx.fillStyle = ev ? '#ffd166' : 'rgba(240,242,245,0.85)';
      ctx.fillText(text, tx, ty);
      const w = ctx.measureText(text).width;
      taken.push({ x: tx - w / 2, y: ty - fs, w, h: fs + 4 });
    });

    // a name in a small dark tag, placed in the first free spot around (cx, cy) at distance `gap`
    const tag = (text: string, cxp: number, cyp: number, gap: number, size: number, color = '#f2f3f5', preferAbove = false) => {
      ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
      const w = ctx.measureText(text).width + 8;
      const h = size + 5;
      const below = { x: cxp - w / 2, y: cyp + gap };
      const above = { x: cxp - w / 2, y: cyp - gap - h };
      const options = [
        ...(preferAbove ? [above, below] : [below, above]),
        { x: cxp + gap, y: cyp - h / 2 },
        { x: cxp - gap - w, y: cyp - h / 2 },
        { x: cxp - w / 2, y: cyp + gap + h + 2 },
        { x: cxp - w / 2, y: cyp - gap - 2 * h - 2 },
      ];
      const spot = options.find((o) => !clashes({ ...o, w, h })) ?? options[0];
      taken.push({ ...spot, w, h });
      ctx.fillStyle = 'rgba(12,14,18,0.86)';
      ctx.beginPath();
      ctx.roundRect(spot.x, spot.y, w, h, 4);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.fillText(text, spot.x + w / 2, spot.y + size);
    };

    // stores
    const markerR = (st: PlacedStore) => Math.max(big ? 9 : 6, cs * 0.46) * (st.size === 'flagship' ? 1.3 : st.size === 'store' ? 1.15 : 1);
    const drawStore = (st: PlacedStore, color: string, label: string, mine: boolean, dashed = false, at?: { x: number; y: number }) => {
      const cxp = at?.x ?? (st.x + 0.5) * cs;
      const cyp = at?.y ?? (st.y + 0.5) * cs;
      const rad = markerR(st) * (mine ? 1.15 : 1);
      ctx.beginPath();
      ctx.arc(cxp, cyp, rad, 0, Math.PI * 2);
      if (dashed) {
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = mine ? 3 : 1.5;
      ctx.strokeStyle = mine ? '#ffffff' : 'rgba(10,12,16,0.9)';
      ctx.stroke();
      if (rad >= 8 && label) {
        ctx.fillStyle = '#0d0f13';
        ctx.font = `700 ${Math.round(rad * 0.85)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.slice(0, 2), cxp, cyp + 0.5);
        ctx.textBaseline = 'alphabetic';
      }
    };

    // Stores on the same square fan out around it, with a ×N badge, so nobody disappears under someone else.
    const groups = new Map<string, MapStore[]>();
    for (const s of stores) {
      if (ghost && s.index === me) {
        // your spot last turn: a dashed ring if you're moving away from it
        if (s.store.x !== ghost.x || s.store.y !== ghost.y) drawStore(s.store, colorOf(s.index), '', true, true);
        continue;
      }
      const key = `${s.store.x},${s.store.y}`;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    // "You" goes first, so it gets the best spot
    const youAt = ghost ?? stores.find((s) => s.index === me)?.store ?? null;
    if (youAt && me !== undefined) tag('You', (youAt.x + 0.5) * cs, (youAt.y + 0.5) * cs, markerR(youAt) + 4, big ? 15 : 11, '#ffffff', true);
    for (const g of groups.values()) {
      const cx0 = (g[0].store.x + 0.5) * cs;
      const cy0 = (g[0].store.y + 0.5) * cs;
      const r0 = markerR(g[0].store);
      g.forEach((s, k) => {
        const a = -Math.PI / 2 + (2 * Math.PI * k) / g.length;
        const at = g.length === 1 ? undefined : { x: cx0 + r0 * 0.9 * Math.cos(a), y: cy0 + r0 * 0.9 * Math.sin(a) };
        drawStore(s.store, colorOf(s.index), g.length === 1 ? initials(s.name) : '', s.index === me, false, at);
      });
      if (g.length > 1) {
        const bx = cx0 + r0 * 1.6;
        const by = cy0 - r0 * 1.6;
        const br = Math.max(7, r0 * 0.75);
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.fillStyle = '#0d0f13';
        ctx.font = `800 ${Math.round(br * 1.05)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`×${g.length}`, bx, by + 0.5);
        ctx.textBaseline = 'alphabetic';
      }
      if (names) {
        const label = g.length === 1 ? g[0].name : g.length === 2 ? `${g[0].name} + ${g[1].name}` : `${g[0].name} + ${g.length - 1} more`;
        tag(label, cx0, cy0, r0 * (g.length > 1 ? 1.9 : 1) + 4, big ? 15 : 11);
      }
    }
    if (ghost && me !== undefined) drawStore(ghost, colorOf(me), '', true);
    if (hover && onPick) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(hover.x * cs + 1, hover.y * cs + 1, cs - 2, cs - 2);
    }
  }, [map, stores, terr, maxD, width, height, tint, me, ghost, eventSpot, names, big, hover, onPick]);

  const cellAt = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * map.w);
    const y = Math.floor(((e.clientY - r.top) / r.height) * map.h);
    return x >= 0 && y >= 0 && x < map.w && y < map.h ? { x, y } : null;
  };

  return (
    <div ref={wrapRef} className={cx('turf-map', onPick && 'pickable')}>
      <canvas
        ref={canvasRef}
        style={{ width, height }}
        aria-label="City map"
        onMouseMove={(e) => {
          if (!onPick && !onHover) return;
          const c = cellAt(e);
          setHover(c);
          onHover?.(c);
        }}
        onMouseLeave={() => {
          setHover(null);
          onHover?.(null);
        }}
        onClick={(e) => {
          const c = cellAt(e);
          if (c && onPick) onPick(c.x, c.y);
        }}
      />
    </div>
  );
}

/** Stores from the end of last turn (public), in a form the map draws. */
export function lastStores(g: { last: (PlacedStore | null)[] | null; players: { id: string; name: string; color: number }[] }): MapStore[] {
  if (!g.last) return [];
  const out: MapStore[] = [];
  g.last.forEach((s, i) => {
    if (s) out.push({ index: i, name: g.players[i].name, store: s });
  });
  return out;
}

/** Customers a spot would get this turn if everyone else stayed where they were. */
export function previewAt(g: TurfPlayerView, x: number, y: number): number | null {
  if (!g.last) return null;
  const others = g.last.filter((s, i) => s && i !== g.myIndex) as PlacedStore[];
  if (others.length === 0) return null;
  return customersAt(g.map, others, x, y, g.rules.sizes ? g.mySize : 'kiosk');
}

export function eventBadge(e: { kind: 'boom' | 'slump'; factor: number } | null | undefined): string {
  if (!e) return '';
  return e.kind === 'boom' ? `${e.factor}×` : `${Math.round(e.factor * 100)}%`;
}

export function sizeCostText(r: TurfRules, size: PlacedStore['size']): string {
  if (!r.sizes || size === 'kiosk') return 'free';
  return `${money(size === 'store' ? r.storeCost : r.flagshipCost)} a turn`;
}

/** Plain-English rules for the settings in force this round. */
export function RulesText({ rules }: { rules: TurfRules }) {
  return (
    <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
      <li>
        Everyone plays on <b>one city map</b>. Brighter areas have more customers. Each customer you win is worth <b>$1</b>.
      </li>
      <li>
        Each turn you put your store on any square. When the timer ends (or everyone presses <b>I&apos;m done</b>), all stores appear at once and every customer goes to the <b>nearest store</b>. Customers exactly halfway are split.
      </li>
      <li>
        Your store stays where it is for the next turn unless you move it.{' '}
        {rules.moveFee > 0 ? (
          <>
            Moving costs <b>{money(rules.moveFee)}</b> in the turn you move.
          </>
        ) : (
          <>Moving is free this round.</>
        )}
      </li>
      {rules.events && <li>From turn 2, one neighbourhood booms (more customers) or slumps (fewer) each turn. It&apos;s announced before anyone moves, and lasts that turn only.</li>}
      {rules.sizes && (
        <li>
          Store sizes: a <b>Store</b> reaches {rules.reach.store}× as far as a Kiosk ({money(rules.storeCost)} a turn), a <b>Flagship</b> {rules.reach.flagship}× ({money(rules.flagshipCost)} a turn). Distance is
          measured ÷ reach, so a big store wins customers that are a bit closer to a small one.
        </li>
      )}
      {rules.lastTurnDouble && <li>The last turn&apos;s customers count double (fees and costs don&apos;t).</li>}
      <li>
        {rules.turns} turns. Your score is your total profit: customers won{rules.moveFee > 0 ? ', minus moving fees' : ''}
        {rules.sizes ? ' and store costs' : ''}.
      </li>
      <li>Two stores on the same square split everything they win. Stacked stores show as a ×N badge on the map.</li>
    </ul>
  );
}

export { SIZE_LABEL };
