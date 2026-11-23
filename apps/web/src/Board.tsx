import { useEffect, useRef, useState } from 'react';
import { type Hex, type HexKey, hexKey, hexToPixel, pixelToHex, hexDistance } from '@panzerwar/hex';
import { T, allHexes, hexLabel, info, keyHex, unitsAt, type GameEvent, type GameState, type Unit } from '@panzerwar/pl';

export interface Overlay {
  reach?: Set<HexKey>;
  targets?: Set<HexKey>;
  los?: { seen: Set<HexKey>; origin: Hex } | null;
  orders?: Hex[];
  flash?: GameEvent[];
  selHex?: HexKey | null;
}

const S = 27; // pixels per hex circumradius
const COLORS = {
  clear: '#cdd29a',
  woods: '#5f8a47',
  town: '#b39b7d',
  stream: '#6aa5c9',
  swamp: '#7a8f6a',
};

function hexPath(ctx: CanvasRenderingContext2D, c: { x: number; y: number }, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    const x = c.x + Math.cos(a) * r;
    const y = c.y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
const px = (h: Hex) => {
  const p = hexToPixel(h);
  return { x: p.x * S, y: p.y * S };
};

function icon(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, w: number, h: number): void {
  const t = T(u);
  ctx.strokeStyle = '#111';
  ctx.fillStyle = '#111';
  ctx.lineWidth = 1.4;
  const cx = x + w / 2;
  const cy = y + h * 0.38;
  switch (t.cat) {
    case 'infantry':
    case 'engineer':
      ctx.strokeRect(cx - 9, cy - 5, 18, 10);
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 5);
      ctx.lineTo(cx + 9, cy + 5);
      ctx.moveTo(cx + 9, cy - 5);
      ctx.lineTo(cx - 9, cy + 5);
      ctx.stroke();
      if (t.cat === 'engineer') ctx.fillText('E', cx - 3, cy + 3);
      break;
    case 'mg':
      ctx.strokeRect(cx - 9, cy - 5, 18, 10);
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 3);
      ctx.lineTo(cx + 6, cy + 3);
      ctx.moveTo(cx, cy + 3);
      ctx.lineTo(cx, cy - 4);
      ctx.stroke();
      break;
    case 'mortar':
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 9);
      ctx.stroke();
      break;
    case 'gun':
    case 'arty':
      ctx.beginPath();
      ctx.arc(cx - 2, cy + 2, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 2, cy + 2);
      ctx.lineTo(cx + 10, cy - 3);
      ctx.lineWidth = 2.4;
      ctx.stroke();
      break;
    case 'carrier':
      ctx.strokeRect(cx - 10, cy - 4, 14, 9);
      ctx.strokeRect(cx + 4, cy - 1, 6, 6);
      ctx.beginPath();
      ctx.arc(cx - 6, cy + 6, 2, 0, Math.PI * 2);
      ctx.arc(cx + 6, cy + 6, 2, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'halftrack':
      ctx.strokeRect(cx - 10, cy - 4, 20, 8);
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy + 6);
      ctx.lineTo(cx + 10, cy + 6);
      ctx.stroke();
      break;
    default: {
      // tank-like silhouettes
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, 11, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeRect(cx - 4, cy - 3, 8, 5);
      ctx.beginPath();
      ctx.moveTo(cx + 3, cy - 1);
      ctx.lineTo(cx + 13, cy - 1);
      ctx.lineWidth = t.cat === 'spa' ? 3 : 2;
      ctx.stroke();
    }
  }
}

export function drawBoard(
  ctx: CanvasRenderingContext2D,
  g: GameState,
  view: { ox: number; oy: number; k: number },
  sel: Set<string>,
  ov: Overlay,
  viewer: Side | null,
  hover: Hex | null,
): void {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1b1f16';
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(view.k, 0, 0, view.k, view.ox, view.oy);
  ctx.font = 'bold 9px "Barlow Condensed", Arial Narrow, sans-serif';
  const hexes = allHexes(g.map);
  for (const h of hexes) {
    const i = info(g.map, h)!;
    const c = px(h);
    hexPath(ctx, c, S);
    ctx.fillStyle = COLORS[i.t];
    ctx.fill();
    if (i.elev > 0) {
      ctx.fillStyle = i.elev === 2 ? 'rgba(120,80,30,0.55)' : 'rgba(150,110,50,0.32)';
      ctx.fill();
    }
    if (i.t === 'woods') {
      ctx.fillStyle = '#2f5a2a';
      for (const [dx, dy] of [[-8, -4], [6, -7], [0, 7], [-9, 8], [10, 5]] as const) {
        ctx.beginPath();
        ctx.arc(c.x + dx, c.y + dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (i.t === 'town') {
      ctx.fillStyle = '#6e5b43';
      for (const [dx, dy] of [[-10, -6], [3, -9], [-3, 3], [9, 5], [-12, 8]] as const) ctx.fillRect(c.x + dx, c.y + dy, 8, 6);
    }
    if (i.t === 'swamp') {
      ctx.strokeStyle = '#3d5a3a';
      ctx.lineWidth = 1;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(c.x - 10, c.y + k * 6);
        ctx.lineTo(c.x + 10, c.y + k * 6);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(40,40,20,0.5)';
    ctx.lineWidth = 0.7;
    hexPath(ctx, c, S);
    ctx.stroke();
    if (i.elev > 0) {
      ctx.strokeStyle = i.elev === 2 ? '#d98b2b' : '#8a5a22';
      ctx.lineWidth = i.elev === 2 ? 3 : 2;
      hexPath(ctx, c, S - 2);
      ctx.stroke();
    }
  }
  // roads
  ctx.strokeStyle = '#7b6a4c';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const h of hexes) {
    const i = info(g.map, h)!;
    if (!i.road) continue;
    for (const d of [1, 2, 3] as const) {
      const n = { q: h.q + [0, 1, 1, 0, -1, -1][d]!, r: h.r + [-1, -1, 0, 1, 1, 0][d]! };
      const ni = info(g.map, n);
      if (ni?.road) {
        const a = px(h);
        const b = px(n);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }
  ctx.strokeStyle = '#d8c9a0';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 5]);
  for (const h of hexes) {
    const i = info(g.map, h)!;
    if (!i.road) continue;
    for (const d of [1, 2, 3] as const) {
      const n = { q: h.q + [0, 1, 1, 0, -1, -1][d]!, r: h.r + [-1, -1, 0, 1, 1, 0][d]! };
      if (info(g.map, n)?.road) {
        const a = px(h);
        const b = px(n);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);
  for (const h of hexes) {
    const i = info(g.map, h)!;
    if (i.bridge) {
      const c = px(h);
      ctx.fillStyle = '#4b3a22';
      ctx.fillRect(c.x - 12, c.y - 4, 24, 8);
    }
  }
  // coordinates (faint)
  ctx.fillStyle = 'rgba(30,30,10,0.55)';
  ctx.font = '7px sans-serif';
  for (const h of hexes) {
    const c = px(h);
    ctx.fillText(hexLabel(h), c.x - 9, c.y - S + 11);
  }
  // overlays
  const tint = (hs: Iterable<HexKey>, fill: string) => {
    for (const k of hs) {
      hexPath(ctx, px(keyHex(k)), S - 1);
      ctx.fillStyle = fill;
      ctx.fill();
    }
  };
  if (ov.los) {
    const hs = hexes.map((h) => hexKey(h));
    tint(hs.filter((k) => ov.los!.seen.has(k)), 'rgba(80,220,100,0.22)');
    tint(hs.filter((k) => !ov.los!.seen.has(k)), 'rgba(20,20,40,0.38)');
  }
  if (ov.reach) tint(ov.reach, 'rgba(80,160,255,0.32)');
  if (ov.targets) {
    for (const k of ov.targets) {
      const c = px(keyHex(k));
      hexPath(ctx, c, S - 2);
      ctx.strokeStyle = '#ff4030';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
  // objectives
  for (const o of g.objectives) {
    const c = px(keyHex(o.hex));
    ctx.beginPath();
    ctx.arc(c.x, c.y, S * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = o.owner === 'allied' ? '#5fb1ff' : o.owner === 'german' ? '#ff6a5f' : '#ffe27a';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#000';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(`★${o.vp}`, c.x - 10, c.y + S - 5);
  }
  // mines (visible to owner only)
  for (const [k, side] of Object.entries(g.mines)) {
    if (viewer && side !== viewer) continue;
    const c = px(keyHex(k));
    ctx.fillStyle = side === 'allied' ? '#3a6f9c' : '#9c3a3a';
    ctx.beginPath();
    ctx.arc(c.x - 15, c.y + 12, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 6px sans-serif';
    ctx.fillText('M', c.x - 16.5, c.y + 14);
  }
  // wrecks
  for (const [k, n] of Object.entries(g.wrecks)) {
    const c = px(keyHex(k));
    ctx.fillStyle = '#222';
    for (let i = 0; i < n; i++) ctx.fillRect(c.x + 8 + i * 4, c.y - 20 + i * 2, 4, 4);
  }
  // indirect orders (own)
  for (const h of ov.orders ?? []) {
    const c = px(h);
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.x, c.y, S * 0.5, 0, Math.PI * 2);
    ctx.moveTo(c.x - S * 0.7, c.y);
    ctx.lineTo(c.x + S * 0.7, c.y);
    ctx.moveTo(c.x, c.y - S * 0.7);
    ctx.lineTo(c.x, c.y + S * 0.7);
    ctx.stroke();
  }
  // units
  const byHex = new Map<HexKey, Unit[]>();
  for (const u of g.units) {
    if (u.loadedOn) continue;
    const k = hexKey(u.hex);
    (byHex.get(k) ?? byHex.set(k, []).get(k)!).push(u);
  }
  for (const [k, us] of byHex) {
    const c = px(keyHex(k));
    us.forEach((u, idx) => {
      const w = 34;
      const h = 26;
      const x = c.x - w / 2 + idx * 4 - (us.length - 1) * 2;
      const y = c.y - h / 2 - idx * 4 + (us.length - 1) * 2;
      const al = u.side === 'allied';
      ctx.fillStyle = u.dispersed ? '#8a8a80' : al ? '#a9bf86' : '#a9aeb8';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = sel.has(u.id) ? '#ffec3d' : al ? '#31471c' : '#2d3340';
      ctx.lineWidth = sel.has(u.id) ? 3 : 1.5;
      ctx.strokeRect(x, y, w, h);
      icon(ctx, u, x, y, w, h);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 8px "Barlow Condensed", sans-serif';
      const t = T(u);
      ctx.fillText(`${t.as}-${t.ds}-${t.range}${t.star ? '*' : ''}-${t.ma}`, x + 3, y + h - 3);
      if (u.fired) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x, y, w, 4);
      }
      if (u.dispersed) {
        ctx.strokeStyle = '#a00';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y + h);
        ctx.moveTo(x + w, y);
        ctx.lineTo(x, y + h);
        ctx.stroke();
      }
      if (g.units.some((p) => p.loadedOn === u.id)) {
        ctx.fillStyle = '#222';
        ctx.fillRect(x + w - 8, y, 8, 8);
        ctx.fillStyle = '#fff';
        ctx.fillText('+', x + w - 7, y + 7);
      }
      if (u.spotted) {
        ctx.fillStyle = '#ff0';
        ctx.fillRect(x, y, 5, 5);
      }
    });
  }
  // flash events (attack lines)
  for (const e of ov.flash ?? []) {
    if (!e.hex || !e.from) continue;
    const a = px(e.from);
    const b = px(e.hex);
    ctx.strokeStyle = e.kind === 'overrun' || e.kind === 'cat' ? '#ff8f1f' : e.kind === 'indirect' ? '#ffd24a' : '#ff3b30';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(e.result === 'X' ? '✖' : e.result === 'D' ? '◌' : '·', b.x + 6, b.y - 8);
  }
  if (hover && info(g.map, hover)) {
    hexPath(ctx, px(hover), S - 1);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (ov.selHex) {
    hexPath(ctx, px(keyHex(ov.selHex)), S);
    ctx.strokeStyle = '#ffec3d';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

type Side = 'allied' | 'german';

function fitView(w: number, h: number): { ox: number; oy: number; k: number } {
  const mw = 1.5 * 24 * S + S;
  const mh = 16.5 * 1.732 * S;
  const k = Math.max(0.4, Math.min(1.6, Math.min(w / mw, h / mh)));
  return { k, ox: S * k + 4, oy: S * 0.87 * k + 4 };
}

export function Board(props: {
  g: GameState;
  sel: Set<string>;
  overlay: Overlay;
  viewer: Side | null;
  onHex: (h: Hex, shift: boolean) => void;
  onHover: (h: Hex | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ ox: 10, oy: 10, k: 0.9 });
  const [hover, setHover] = useState<Hex | null>(null);
  const fitted = useRef(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    const c = ref.current!;
    const w = wrap.current!;
    const resize = () => {
      c.width = w.clientWidth;
      c.height = w.clientHeight;
      if (!fitted.current && c.width > 100) {
        fitted.current = true;
        setView(fitView(c.width, c.height));
      }
      redraw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(w);
    resize();
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const redraw = () => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) drawBoard(ctx, props.g, view, props.sel, props.overlay, props.viewer, hover);
  };
  useEffect(redraw);

  const toHex = (e: { clientX: number; clientY: number }): Hex => {
    const r = ref.current!.getBoundingClientRect();
    const x = (e.clientX - r.left - view.ox) / view.k / S;
    const y = (e.clientY - r.top - view.oy) / view.k / S;
    return pixelToHex({ x, y });
  };
  return (
    <div className="board-wrap" ref={wrap}>
      <canvas
        ref={ref}
        data-testid="board"
        onMouseDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onMouseMove={(e) => {
          const d = drag.current;
          if (d && (Math.abs(e.clientX - d.x) > 4 || Math.abs(e.clientY - d.y) > 4 || d.moved)) {
            d.moved = true;
            setView((v) => ({ ...v, ox: v.ox + e.clientX - d.x, oy: v.oy + e.clientY - d.y }));
            d.x = e.clientX;
            d.y = e.clientY;
            return;
          }
          const h = toHex(e);
          const on = info(props.g.map, h) ? h : null;
          if (!on || !hover || on.q !== hover.q || on.r !== hover.r) {
            setHover(on);
            props.onHover(on);
          }
        }}
        onMouseUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) return;
          const h = toHex(e);
          if (info(props.g.map, h)) props.onHex(h, e.shiftKey);
        }}
        onMouseLeave={() => {
          drag.current = null;
          setHover(null);
          props.onHover(null);
        }}
        onWheel={(e) => {
          const r = ref.current!.getBoundingClientRect();
          const mx = e.clientX - r.left;
          const my = e.clientY - r.top;
          setView((v) => {
            const k = Math.max(0.4, Math.min(2.4, v.k * (e.deltaY < 0 ? 1.1 : 0.9)));
            return { k, ox: mx - ((mx - v.ox) / v.k) * k, oy: my - ((my - v.oy) / v.k) * k };
          });
        }}
      />
      <div className="zoom">
        <button onClick={() => setView((v) => ({ ...v, k: Math.min(2.4, v.k * 1.2) }))}>＋</button>
        <button onClick={() => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.2) }))}>－</button>
        <button onClick={() => setView(fitView(ref.current!.width, ref.current!.height))}>⌂</button>
      </div>
    </div>
  );
}
export { hexDistance, unitsAt };
