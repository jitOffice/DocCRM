<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { GRAPH_EDGE_LABELS, type GraphNode, type GraphEdge } from '@/services/graph';

type Point = { x: number; y: number; vx: number; vy: number; pinned?: boolean };
type Visual = {
  shape: 'square' | 'circle' | 'diamond' | 'hexagon';
  start: string;
  end: string;
  stroke: string;
  icon: string;
  radius: number;
};

const props = defineProps<{
  nodes: GraphNode[];
  edges: GraphEdge[];
  path: string[];
  selected: string;
  search: string;
  zoom: number;
  root: string;
}>();

const emit = defineEmits<{
  select: [node: GraphNode];
  expand: [node: GraphNode];
  zoom: [value: number];
}>();

const host = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const positions = new Map<string, Point>();
let observer: ResizeObserver | undefined;
let frame = 0;
let initialized = false;
let lastRoot = '';
let viewport = { width: 0, height: 0 };
let transform = { scale: 1, tx: 0, ty: 0 };
let hovered = '';
let drag:
  | { mode: 'pan'; lastX: number; lastY: number; moved: boolean }
  | { mode: 'node'; key: string; lastX: number; lastY: number; moved: boolean }
  | null = null;

const visualMap: Record<string, Visual> = {
  customer: {
    shape: 'square',
    start: '#35A7FF',
    end: '#0755E9',
    stroke: '#0755DF',
    icon: '客',
    radius: 27,
  },
  contact: {
    shape: 'circle',
    start: '#25D2BC',
    end: '#008F7D',
    stroke: '#008F7D',
    icon: '联',
    radius: 22,
  },
  lead: {
    shape: 'hexagon',
    start: '#BD8BFF',
    end: '#6D32D9',
    stroke: '#6D32D9',
    icon: '线',
    radius: 21,
  },
  opportunity: {
    shape: 'hexagon',
    start: '#BD8BFF',
    end: '#6D32D9',
    stroke: '#6D32D9',
    icon: '商',
    radius: 23,
  },
  quote: {
    shape: 'diamond',
    start: '#FFC15B',
    end: '#F07800',
    stroke: '#E66D00',
    icon: '报',
    radius: 21,
  },
  contract: {
    shape: 'diamond',
    start: '#FFC15B',
    end: '#E56A00',
    stroke: '#D45E00',
    icon: '合',
    radius: 23,
  },
  payment: {
    shape: 'diamond',
    start: '#FFD27D',
    end: '#C88725',
    stroke: '#B7791F',
    icon: '款',
    radius: 19,
  },
  receipt: {
    shape: 'diamond',
    start: '#FFD27D',
    end: '#C88725',
    stroke: '#B7791F',
    icon: '回',
    radius: 19,
  },
  delivery: {
    shape: 'circle',
    start: '#49D4B3',
    end: '#0D9488',
    stroke: '#0D887D',
    icon: '交',
    radius: 22,
  },
  milestone: {
    shape: 'circle',
    start: '#49D4B3',
    end: '#159A91',
    stroke: '#0D887D',
    icon: '里',
    radius: 18,
  },
  ticket: {
    shape: 'circle',
    start: '#65C99A',
    end: '#269B68',
    stroke: '#16845B',
    icon: '工',
    radius: 20,
  },
  success: {
    shape: 'circle',
    start: '#65C99A',
    end: '#269B68',
    stroke: '#16845B',
    icon: '成',
    radius: 21,
  },
  document: {
    shape: 'hexagon',
    start: '#7BD8E0',
    end: '#168C9A',
    stroke: '#087D8B',
    icon: '文',
    radius: 20,
  },
  binding: {
    shape: 'hexagon',
    start: '#7BD8E0',
    end: '#168C9A',
    stroke: '#087D8B',
    icon: '协',
    radius: 20,
  },
  task: {
    shape: 'circle',
    start: '#AEBBCB',
    end: '#64748B',
    stroke: '#64748B',
    icon: '任',
    radius: 17,
  },
  activity: {
    shape: 'circle',
    start: '#AEBBCB',
    end: '#64748B',
    stroke: '#64748B',
    icon: '跟',
    radius: 17,
  },
  user: {
    shape: 'circle',
    start: '#AEBBCB',
    end: '#64748B',
    stroke: '#64748B',
    icon: '人',
    radius: 17,
  },
  department: {
    shape: 'circle',
    start: '#AEBBCB',
    end: '#64748B',
    stroke: '#64748B',
    icon: '部',
    radius: 18,
  },
};

const statusGood = new Set([
  'WON',
  'COMPLETED',
  'ACTIVE',
  'QUALIFIED',
  'SIGNED',
  'ACCEPTED',
  'PAID',
  'RECEIVED',
]);
const statusBad = new Set(['LOST', 'INVALID', 'HIGH', 'OVERDUE', 'REJECTED', 'VOID']);
const statusWarn = new Set(['MEDIUM', 'PENDING', 'AT_RISK', 'WAITING']);

function visual(node: GraphNode): Visual {
  return (
    visualMap[node.kind] || {
      shape: 'circle',
      start: '#AEBBCB',
      end: '#64748B',
      stroke: '#64748B',
      icon: node.typeLabel?.slice(0, 1) || '点',
      radius: 17,
    }
  );
}

function statusColor(status: string | null): string {
  if (!status) return '';
  if (statusGood.has(status)) return '#16845B';
  if (statusBad.has(status)) return '#C84B4B';
  if (statusWarn.has(status)) return '#B7791F';
  return '#64748B';
}

function relationStyle(type: string) {
  if (type === 'DOCUMENT_OF') return { color: '#159A91', dash: [5, 4], width: 1.25, arrow: false };
  if (
    ['OWNED_BY', 'IN_DEPARTMENT', 'PARENT_DEPARTMENT', 'CONTACT_OF', 'PRIMARY_CONTACT'].includes(
      type,
    )
  )
    return { color: '#9AA8B8', dash: [2, 4], width: 1.1, arrow: false };
  if (['FROM_QUOTE', 'FOR_PLAN', 'OUTCOME_CONTRACT'].includes(type))
    return { color: '#D99025', dash: [], width: 1.5, arrow: true };
  if (
    ['FROM_LEAD', 'CONVERTED_CUSTOMER', 'CONVERTED_CONTACT', 'CONVERTED_OPPORTUNITY'].includes(type)
  )
    return { color: '#8A75C9', dash: [6, 3], width: 1.4, arrow: true };
  if (['FOR_DELIVERY', 'FOR_TASK'].includes(type))
    return { color: '#159A91', dash: [], width: 1.4, arrow: true };
  return { color: '#6E91BD', dash: [], width: 1.25, arrow: false };
}

function hash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function radiusOf(node: GraphNode): number {
  return visual(node).radius;
}

function seedLayout(reset: boolean): void {
  const alive = new Set(props.nodes.map((node) => node.key));
  for (const key of positions.keys()) if (!alive.has(key)) positions.delete(key);

  const rootChanged = reset || lastRoot !== props.root || positions.size === 0;
  if (rootChanged) positions.clear();
  const existing = new Set(positions.keys());
  const byKey = new Map(props.nodes.map((node) => [node.key, node]));
  const adjacency = new Map<string, Set<string>>();
  for (const node of props.nodes) adjacency.set(node.key, new Set());
  for (const edge of props.edges) {
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }

  if (rootChanged) {
    const levels = new Map<string, number>();
    const queue = [props.root];
    if (byKey.has(props.root)) levels.set(props.root, 0);
    while (queue.length) {
      const key = queue.shift()!;
      const level = levels.get(key) ?? 0;
      for (const next of adjacency.get(key) || []) {
        if (levels.has(next)) continue;
        levels.set(next, level + 1);
        queue.push(next);
      }
    }
    const groups = new Map<number, string[]>();
    for (const node of props.nodes) {
      if (node.key === props.root) continue;
      const level = levels.get(node.key) ?? 1;
      const group = groups.get(level) || [];
      group.push(node.key);
      groups.set(level, group);
    }
    positions.set(props.root, { x: 0, y: 0, vx: 0, vy: 0, pinned: true });
    for (const [level, keys] of groups) {
      keys.sort((a, b) => hash(a) - hash(b));
      const ring = Math.max(205, (keys.length * 92) / (Math.PI * 2));
      const offset = ((hash(props.root + ':' + level) % 360) * Math.PI) / 180;
      keys.forEach((key, index) => {
        const angle = offset + (Math.PI * 2 * index) / keys.length;
        positions.set(key, {
          x: Math.cos(angle) * ring * level,
          y: Math.sin(angle) * ring * level,
          vx: 0,
          vy: 0,
        });
      });
    }
  } else {
    for (const node of props.nodes) {
      if (positions.has(node.key)) continue;
      const parent = [...(adjacency.get(node.key) || [])].find((key) => positions.has(key));
      const anchor = (parent && positions.get(parent)) ||
        positions.get(props.root) || { x: 0, y: 0 };
      const angle = ((hash(node.key) % 360) * Math.PI) / 180;
      const distance = 115 + (hash(node.key + ':radius') % 55);
      positions.set(node.key, {
        x: anchor.x + Math.cos(angle) * distance,
        y: anchor.y + Math.sin(angle) * distance,
        vx: 0,
        vy: 0,
      });
    }
  }

  const fixed = rootChanged ? new Set([props.root]) : existing;
  settleLayout(fixed);
  lastRoot = props.root;
  if (rootChanged) fit();
  scheduleDraw();
}

function settleLayout(fixed: Set<string>): void {
  const nodes = props.nodes;
  if (nodes.length < 2) return;
  const edges = props.edges;
  for (let pass = 0; pass < 96; pass += 1) {
    const fx = new Map<string, number>();
    const fy = new Map<string, number>();
    for (const node of nodes) {
      fx.set(node.key, 0);
      fy.set(node.key, 0);
    }

    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      const pa = positions.get(a.key);
      if (!pa) continue;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        const pb = positions.get(b.key);
        if (!pb) continue;
        const dx = pa.x - pb.x;
        const dy = pa.y - pb.y;
        const distance = Math.hypot(dx, dy);
        if (!(distance < 520)) continue;
        const contact = radiusOf(a) + radiusOf(b) + 58;
        const effective = Math.max(distance, contact * 0.65);
        const falloff = 1 - distance / 520;
        const force = (0.055 * contact * contact * falloff) / effective;
        const angle = ((hash(a.key + '|' + b.key) % 360) * Math.PI) / 180;
        const ux = distance > 1e-5 ? dx / distance : Math.cos(angle);
        const uy = distance > 1e-5 ? dy / distance : Math.sin(angle);
        fx.set(a.key, (fx.get(a.key) || 0) + ux * force);
        fy.set(a.key, (fy.get(a.key) || 0) + uy * force);
        fx.set(b.key, (fx.get(b.key) || 0) - ux * force);
        fy.set(b.key, (fy.get(b.key) || 0) - uy * force);
      }
    }

    for (const edge of edges) {
      const from = positions.get(edge.source);
      const to = positions.get(edge.target);
      if (!from || !to) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.hypot(dx, dy);
      if (!(distance > 1e-5)) continue;
      const rest = radiusOf(byNode(edge.source)) + radiusOf(byNode(edge.target)) + 112;
      const force = (distance - rest) * 0.008;
      const ux = dx / distance;
      const uy = dy / distance;
      fx.set(edge.source, (fx.get(edge.source) || 0) + ux * force);
      fy.set(edge.source, (fy.get(edge.source) || 0) + uy * force);
      fx.set(edge.target, (fx.get(edge.target) || 0) - ux * force);
      fy.set(edge.target, (fy.get(edge.target) || 0) - uy * force);
    }

    let energy = 0;
    for (const node of nodes) {
      const point = positions.get(node.key);
      if (!point) continue;
      if (fixed.has(node.key) || point.pinned) {
        point.vx = 0;
        point.vy = 0;
        continue;
      }
      let vx = point.vx * 0.58 + (fx.get(node.key) || 0) - point.x * 0.0022;
      let vy = point.vy * 0.58 + (fy.get(node.key) || 0) - point.y * 0.0022;
      const speed = Math.hypot(vx, vy);
      if (speed > 17) {
        vx = (vx / speed) * 17;
        vy = (vy / speed) * 17;
      }
      point.vx = Number.isFinite(vx) ? vx : 0;
      point.vy = Number.isFinite(vy) ? vy : 0;
      point.x += point.vx;
      point.y += point.vy;
      energy = Math.max(energy, Math.hypot(point.vx, point.vy));
    }
    if (energy < 0.16) break;
  }
}

function byNode(key: string): GraphNode {
  return (
    props.nodes.find((node) => node.key === key) || {
      key,
      id: key,
      kind: 'activity',
      label: key,
      typeLabel: '业务记录',
      status: null,
    }
  );
}

function scheduleDraw(): void {
  if (frame) cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    frame = 0;
    draw();
  });
}

function draw(): void {
  const el = canvas.value;
  const ctx = el?.getContext('2d');
  if (!el || !ctx || !viewport.width || !viewport.height) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (
    el.width !== Math.round(viewport.width * dpr) ||
    el.height !== Math.round(viewport.height * dpr)
  ) {
    el.width = Math.round(viewport.width * dpr);
    el.height = Math.round(viewport.height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#FBFDFF';
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  drawGrid(ctx);

  ctx.setTransform(
    dpr * transform.scale,
    0,
    0,
    dpr * transform.scale,
    dpr * transform.tx,
    dpr * transform.ty,
  );
  const pathKeys = new Set(props.path);
  for (const edge of props.edges) drawEdge(ctx, edge, pathKeys);
  for (const node of props.nodes) drawNode(ctx, node);
}

function drawGrid(ctx: CanvasRenderingContext2D): void {
  const step = 48 * transform.scale;
  if (step < 14) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(65, 119, 205, 0.085)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = ((transform.tx % step) + step) % step; x < viewport.width; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, viewport.height);
  }
  for (let y = ((transform.ty % step) + step) % step; y < viewport.height; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(viewport.width, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawEdge(ctx: CanvasRenderingContext2D, edge: GraphEdge, pathKeys: Set<string>): void {
  const from = positions.get(edge.source);
  const to = positions.get(edge.target);
  if (!from || !to) return;
  const style = relationStyle(edge.type);
  const active = pathKeys.size > 1 && pathKeys.has(edge.source) && pathKeys.has(edge.target);
  ctx.save();
  ctx.globalAlpha = pathKeys.size > 1 && !active ? 0.18 : active ? 1 : 0.72;
  ctx.strokeStyle = active ? '#1769E0' : style.color;
  ctx.lineWidth = (active ? 2.8 : style.width) / transform.scale;
  if (style.dash.length) ctx.setLineDash(style.dash.map((value) => value / transform.scale));
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  if (style.arrow) drawArrow(ctx, from, to, radiusOf(byNode(edge.target)));
  if (active) drawEdgeLabel(ctx, from, to, GRAPH_EDGE_LABELS[edge.type] || '业务关联');
  ctx.restore();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  targetRadius: number,
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const size = 6 / transform.scale;
  const tipX = to.x - Math.cos(angle) * (targetRadius + 4);
  const tipY = to.y - Math.sin(angle) * (targetRadius + 4);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - Math.cos(angle - 0.42) * size, tipY - Math.sin(angle - 0.42) * size);
  ctx.lineTo(tipX - Math.cos(angle + 0.42) * size, tipY - Math.sin(angle + 0.42) * size);
  ctx.closePath();
  ctx.fillStyle = String(ctx.strokeStyle);
  ctx.fill();
}

function drawEdgeLabel(ctx: CanvasRenderingContext2D, from: Point, to: Point, label: string): void {
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2;
  ctx.save();
  ctx.font = String(11 / transform.scale) + 'px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(label).width + 14 / transform.scale;
  ctx.fillStyle = '#FFFFFF';
  ctx.globalAlpha = 0.96;
  ctx.fillRect(x - width / 2, y - 10 / transform.scale, width, 20 / transform.scale);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#1558B0';
  ctx.fillText(label, x, y);
  ctx.restore();
}

function drawNode(ctx: CanvasRenderingContext2D, node: GraphNode): void {
  const point = positions.get(node.key);
  if (!point) return;
  const style = visual(node);
  const selected = props.selected === node.key;
  const isHovered = hovered === node.key;
  const isPath = props.path.length > 1 && props.path.includes(node.key);
  const isMatched =
    !!props.search && node.label.toLowerCase().includes(props.search.trim().toLowerCase());
  const radius = node.key === props.root ? style.radius + 4 : style.radius;

  ctx.save();
  const gradient = ctx.createLinearGradient(
    point.x - radius,
    point.y - radius,
    point.x + radius,
    point.y + radius,
  );
  gradient.addColorStop(0, style.start);
  gradient.addColorStop(1, style.end);
  ctx.fillStyle = gradient;
  ctx.strokeStyle = selected
    ? '#FF7D00'
    : isPath || isMatched || isHovered
      ? '#1769E0'
      : style.stroke;
  ctx.lineWidth = (selected ? 3 : isPath || isMatched || isHovered ? 2.5 : 1.6) / transform.scale;
  traceShape(ctx, style.shape, point.x, point.y, radius);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font =
    '700 ' + Math.max(11, radius * 0.72) / transform.scale + 'px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.icon, point.x, point.y + 0.5 / transform.scale);

  const stateColor = statusColor(node.status);
  if (stateColor) {
    ctx.beginPath();
    ctx.arc(
      point.x + radius * 0.76,
      point.y - radius * 0.76,
      4.5 / transform.scale,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = stateColor;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8 / transform.scale;
    ctx.stroke();
  }

  if (transform.scale > 0.58 || selected || isHovered || isMatched || isPath) {
    const label = clip(node.label, selected || isHovered ? 16 : 12);
    ctx.font =
      String(selected || isHovered ? 600 : 500) +
      ' ' +
      12 / transform.scale +
      'px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3 / transform.scale;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.fillStyle = '#27364A';
    const y = point.y + radius + 6 / transform.scale;
    ctx.strokeText(label, point.x, y);
    ctx.fillText(label, point.x, y);
  }
  ctx.restore();
}

function traceShape(
  ctx: CanvasRenderingContext2D,
  shape: Visual['shape'],
  x: number,
  y: number,
  r: number,
): void {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  } else if (shape === 'square') {
    const c = r * 0.22;
    ctx.moveTo(x - r + c, y - r);
    ctx.lineTo(x + r - c, y - r);
    ctx.quadraticCurveTo(x + r, y - r, x + r, y - r + c);
    ctx.lineTo(x + r, y + r - c);
    ctx.quadraticCurveTo(x + r, y + r, x + r - c, y + r);
    ctx.lineTo(x - r + c, y + r);
    ctx.quadraticCurveTo(x - r, y + r, x - r, y + r - c);
    ctx.lineTo(x - r, y - r + c);
    ctx.quadraticCurveTo(x - r, y - r, x - r + c, y - r);
    ctx.closePath();
  } else {
    const sides = shape === 'diamond' ? 4 : 6;
    const offset = shape === 'diamond' ? 0 : Math.PI / 6;
    for (let index = 0; index < sides; index += 1) {
      const angle = offset + (Math.PI * 2 * index) / sides;
      const px = x + Math.cos(angle) * r;
      const py = y + Math.sin(angle) * r;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
}

function clip(value: string, max: number): string {
  const text = String(value || '');
  return text.length > max ? text.slice(0, max) + '…' : text;
}

function fit(): void {
  if (!props.nodes.length || !viewport.width || !viewport.height) return;
  const points = props.nodes
    .map((node) => positions.get(node.key))
    .filter((point): point is Point => !!point);
  if (!points.length) return;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs) - 90;
  const maxX = Math.max(...xs) + 90;
  const minY = Math.min(...ys) - 90;
  const maxY = Math.max(...ys) + 90;
  const scale = Math.min(
    (viewport.width - 48) / Math.max(1, maxX - minX),
    (viewport.height - 48) / Math.max(1, maxY - minY),
    1.35,
  );
  const nextScale = Math.max(0.22, Math.min(1.35, scale));
  transform = {
    scale: nextScale,
    tx: viewport.width / 2 - ((minX + maxX) / 2) * nextScale,
    ty: viewport.height / 2 - ((minY + maxY) / 2) * nextScale,
  };
  emit('zoom', Math.round(transform.scale * 100));
  scheduleDraw();
}

function localPoint(event: PointerEvent | WheelEvent | MouseEvent) {
  const rect = canvas.value?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function toWorld(x: number, y: number) {
  return { x: (x - transform.tx) / transform.scale, y: (y - transform.ty) / transform.scale };
}

function nodeAt(x: number, y: number): GraphNode | undefined {
  const world = toWorld(x, y);
  for (let index = props.nodes.length - 1; index >= 0; index -= 1) {
    const node = props.nodes[index];
    const point = positions.get(node.key);
    if (!point) continue;
    const radius = radiusOf(node);
    const inShape = Math.hypot(world.x - point.x, world.y - point.y) <= radius + 9;
    const labelWidth = Math.min(170, Math.max(76, node.label.length * 12));
    const labelTop = point.y + radius + 5;
    const inLabel =
      world.y >= labelTop &&
      world.y <= labelTop + 22 &&
      Math.abs(world.x - point.x) <= labelWidth / 2;
    if (inShape || inLabel) return node;
  }
  return undefined;
}

function onWheel(event: WheelEvent): void {
  event.preventDefault();
  const point = localPoint(event);
  const world = toWorld(point.x, point.y);
  const next = Math.max(
    0.22,
    Math.min(2.4, transform.scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12)),
  );
  transform = { scale: next, tx: point.x - world.x * next, ty: point.y - world.y * next };
  emit('zoom', Math.round(next * 100));
  scheduleDraw();
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  const point = localPoint(event);
  const node = nodeAt(point.x, point.y);
  if (node) {
    drag = { mode: 'node', key: node.key, lastX: point.x, lastY: point.y, moved: false };
  } else {
    drag = { mode: 'pan', lastX: point.x, lastY: point.y, moved: false };
  }
  canvas.value?.setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent): void {
  const point = localPoint(event);
  if (drag?.mode === 'pan') {
    const dx = point.x - drag.lastX;
    const dy = point.y - drag.lastY;
    drag.moved = drag.moved || Math.hypot(dx, dy) > 1;
    transform.tx += dx;
    transform.ty += dy;
    drag.lastX = point.x;
    drag.lastY = point.y;
    scheduleDraw();
    return;
  }
  if (drag?.mode === 'node') {
    const target = positions.get(drag.key);
    if (!target) return;
    drag.moved = drag.moved || Math.hypot(point.x - drag.lastX, point.y - drag.lastY) > 2;
    if (drag.moved) target.pinned = true;
    const world = toWorld(point.x, point.y);
    target.x = world.x;
    target.y = world.y;
    target.vx = 0;
    target.vy = 0;
    drag.lastX = point.x;
    drag.lastY = point.y;
    scheduleDraw();
    return;
  }
  const next = nodeAt(point.x, point.y)?.key || '';
  if (next !== hovered) {
    hovered = next;
    if (canvas.value) canvas.value.style.cursor = next ? 'pointer' : 'grab';
    const node = props.nodes.find((item) => item.key === next);
    if (host.value)
      host.value.title = node
        ? node.typeLabel + ' · ' + node.label
        : '拖动画布 · 滚轮缩放 · 双击节点展开';
    scheduleDraw();
  }
}

function onPointerUp(event: PointerEvent): void {
  const active = drag;
  if (active?.mode === 'node' && !active.moved) {
    const node = props.nodes.find((item) => item.key === active.key);
    if (node) emit('select', node);
  }
  drag = null;
  if (canvas.value?.hasPointerCapture(event.pointerId))
    canvas.value.releasePointerCapture(event.pointerId);
  scheduleDraw();
}

function onDoubleClick(event: MouseEvent): void {
  const point = localPoint(event);
  const node = nodeAt(point.x, point.y);
  if (node) emit('expand', node);
}

function measure(): void {
  if (!host.value) return;
  const next = { width: host.value.clientWidth, height: host.value.clientHeight };
  if (!next.width || !next.height) return;
  const oldCenter = toWorld(viewport.width / 2, viewport.height / 2);
  const wasInitialized = initialized;
  viewport = next;
  if (!wasInitialized) {
    initialized = true;
    seedLayout(true);
  } else {
    transform.tx = viewport.width / 2 - oldCenter.x * transform.scale;
    transform.ty = viewport.height / 2 - oldCenter.y * transform.scale;
    scheduleDraw();
  }
}

defineExpose({ fit });

onMounted(async () => {
  await nextTick();
  if (!host.value) return;
  observer = new ResizeObserver(measure);
  observer.observe(host.value);
  measure();
});

watch(
  () =>
    [
      props.root,
      props.nodes.map((node) => node.key).join('|'),
      props.edges.map((edge) => edge.source + '>' + edge.target + ':' + edge.type).join('|'),
    ].join('::'),
  () => {
    if (initialized) seedLayout(false);
  },
);

watch(
  () => [props.selected, props.search, props.path],
  () => scheduleDraw(),
  { deep: true },
);

watch(
  () => props.zoom,
  (value) => {
    const next = Math.max(0.22, Math.min(2.4, value / 100));
    if (Math.abs(transform.scale - next) < 0.015) return;
    const world = toWorld(viewport.width / 2, viewport.height / 2);
    transform = {
      scale: next,
      tx: viewport.width / 2 - world.x * next,
      ty: viewport.height / 2 - world.y * next,
    };
    scheduleDraw();
  },
);

onBeforeUnmount(() => {
  observer?.disconnect();
  if (frame) cancelAnimationFrame(frame);
});
</script>

<template>
  <div ref="host" class="business-graph">
    <div class="business-graph__canvas">
      <canvas
        ref="canvas"
        class="business-graph__surface"
        role="img"
        aria-label="业务关系图谱，可拖动画布与节点，滚轮缩放，双击节点展开关系"
        @wheel.prevent="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @dblclick="onDoubleClick"
        @pointerleave="
          hovered = '';
          scheduleDraw();
        "
      />
    </div>
    <t-select
      class="business-graph__node-picker"
      :value="selected || undefined"
      :options="
        nodes.map((node) => ({ value: node.key, label: node.typeLabel + ' · ' + node.label }))
      "
      clearable
      filterable
      placeholder="定位图谱节点"
      aria-label="定位图谱节点"
      @change="
        (value: unknown) => {
          const node = nodes.find((item) => item.key === String(value));
          if (node) emit('select', node);
        }
      "
    />
  </div>
</template>

<style scoped>
.business-graph {
  position: relative;
  width: 100%;
  height: clamp(680px, 82vh, 920px);
  min-height: 680px;
  overflow: hidden;
  touch-action: none;
  border: 1px solid #dce6f3;
  border-radius: 12px;
  background: #fbfdff;
}

.business-graph__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.business-graph__surface {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.business-graph__node-picker {
  position: absolute;
  z-index: 2;
  top: 12px;
  right: 12px;
  width: min(220px, 42%);
}

@media (max-width: 900px) {
  .business-graph {
    height: 62vh;
    min-height: 460px;
  }
}
</style>
