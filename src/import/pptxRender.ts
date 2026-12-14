/**
 * A small, dependency-free PPTX → HTML renderer.
 *
 * It supports what study slides typically contain: theme colors, slide/layout/master
 * backgrounds, text boxes and placeholders (with inherited positions and text styles),
 * bullets, basic shapes, pictures, groups, lines and tables. Charts/SmartArt are skipped.
 * The returned elements are absolutely-positioned HTML, ready to be snapshotted.
 */
import JSZip from 'jszip';

type El = Element;
const EMU_PER_PX = 9525;

/* ---------------------------------- XML helpers ---------------------------------- */
const kids = (el: El | null | undefined, name: string): El[] => (el ? Array.from(el.children).filter((c) => c.nodeName === name) : []);
const kid = (el: El | null | undefined, name: string): El | null => kids(el, name)[0] ?? null;
const path = (el: El | null | undefined, ...names: string[]): El | null => names.reduce<El | null>((e, n) => kid(e, n), el ?? null);
const num = (v: string | null | undefined, d = 0) => (v == null || v === '' ? d : Number(v));
const bool = (v: string | null | undefined) => v === '1' || v === 'true';

function resolvePath(base: string, target: string) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

interface Rel {
  type: string;
  target: string;
  external: boolean;
}

interface Part {
  path: string;
  doc: XMLDocument;
  rels: Map<string, Rel>;
}

class Pkg {
  private parser = new DOMParser();
  private cache = new Map<string, Part | null>();
  private media = new Map<string, Promise<string | null>>();
  constructor(public zip: JSZip) {}

  async part(p: string): Promise<Part | null> {
    if (this.cache.has(p)) return this.cache.get(p)!;
    const f = this.zip.file(p);
    if (!f) {
      this.cache.set(p, null);
      return null;
    }
    const doc = this.parser.parseFromString(await f.async('text'), 'application/xml');
    const rels = new Map<string, Rel>();
    const relsPath = p.replace(/([^/]+)$/, '_rels/$1.rels');
    const rf = this.zip.file(relsPath);
    if (rf) {
      const rdoc = this.parser.parseFromString(await rf.async('text'), 'application/xml');
      for (const r of Array.from(rdoc.getElementsByTagName('Relationship'))) {
        const external = r.getAttribute('TargetMode') === 'External';
        const target = r.getAttribute('Target') ?? '';
        rels.set(r.getAttribute('Id') ?? '', {
          type: (r.getAttribute('Type') ?? '').split('/').pop() ?? '',
          target: external ? target : resolvePath(p, target),
          external,
        });
      }
    }
    const part = { path: p, doc, rels };
    this.cache.set(p, part);
    return part;
  }

  relOfType(part: Part, type: string) {
    for (const r of part.rels.values()) if (r.type === type) return r;
    return undefined;
  }

  /** Returns a data: URL for an embedded image (data URLs keep html-to-image happy). */
  image(p: string): Promise<string | null> {
    if (!this.media.has(p)) {
      this.media.set(
        p,
        (async () => {
          const f = this.zip.file(p);
          const ext = p.split('.').pop()?.toLowerCase() ?? '';
          const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' }[ext];
          if (!f || !mime) return null; // EMF/WMF etc. are not renderable in browsers
          return `data:${mime};base64,${await f.async('base64')}`;
        })(),
      );
    }
    return this.media.get(p)!;
  }
}

/* ---------------------------------- Colors ---------------------------------- */
const PRESET: Record<string, string> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080',
  darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500', purple: '800080', navy: '000080',
};

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.padStart(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

interface Theme {
  colors: Record<string, string>;
  major: string;
  minor: string;
}

class Ctx {
  constructor(
    public pkg: Pkg,
    public theme: Theme,
    public clrMap: Record<string, string>,
    public scale: number, // px per EMU
  ) {}

  /** Resolves a color container (e.g. <a:solidFill>) to a CSS color. */
  color(container: El | null, phClr?: string): string | undefined {
    if (!container) return undefined;
    const c = Array.from(container.children).find((e) => /^a:(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(e.nodeName));
    if (!c) return undefined;
    let hex: string | undefined;
    switch (c.nodeName) {
      case 'a:srgbClr':
        hex = c.getAttribute('val') ?? undefined;
        break;
      case 'a:sysClr':
        hex = c.getAttribute('lastClr') ?? (c.getAttribute('val') === 'window' ? 'FFFFFF' : '000000');
        break;
      case 'a:prstClr':
        hex = PRESET[c.getAttribute('val') ?? ''] ?? '000000';
        break;
      case 'a:scrgbClr':
        hex = ['r', 'g', 'b'].map((k) => Math.round((num(c.getAttribute(k)) / 100000) * 255).toString(16).padStart(2, '0')).join('');
        break;
      case 'a:schemeClr': {
        const v = c.getAttribute('val') ?? '';
        if (v === 'phClr') {
          if (!phClr) return undefined;
          hex = phClr.replace('#', '');
        } else hex = this.theme.colors[this.clrMap[v] ?? v];
        break;
      }
    }
    if (!hex) return undefined;
    let [r, g, b] = hexToRgb(hex);
    let alpha = 1;
    for (const m of Array.from(c.children)) {
      const v = num(m.getAttribute('val')) / 100000;
      switch (m.nodeName) {
        case 'a:alpha':
          alpha = v;
          break;
        case 'a:lumMod':
        case 'a:lumOff':
        case 'a:satMod': {
          const [h, s, l] = rgbToHsl(r, g, b);
          const next =
            m.nodeName === 'a:lumMod' ? hslToRgb(h, s, Math.min(1, l * v)) : m.nodeName === 'a:lumOff' ? hslToRgb(h, s, Math.min(1, l + v)) : hslToRgb(h, Math.min(1, s * v), l);
          [r, g, b] = next;
          break;
        }
        case 'a:tint':
          [r, g, b] = [r, g, b].map((x) => x + (255 - x) * (1 - v)) as [number, number, number];
          break;
        case 'a:shade':
          [r, g, b] = [r, g, b].map((x) => x * v) as [number, number, number];
          break;
      }
    }
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;
  }

  px(emu: number) {
    return emu * this.scale;
  }

  font(typeface: string | null | undefined) {
    if (!typeface) return undefined;
    const t = typeface === '+mj-lt' ? this.theme.major : typeface === '+mn-lt' ? this.theme.minor : typeface;
    return t ? `"${t}", "Segoe UI", Calibri, Arial, sans-serif` : undefined;
  }
}

async function loadTheme(pkg: Pkg, master: Part): Promise<Theme> {
  const rel = pkg.relOfType(master, 'theme');
  const theme = rel ? await pkg.part(rel.target) : null;
  const colors: Record<string, string> = {};
  const scheme = theme?.doc.getElementsByTagName('a:clrScheme')[0];
  if (scheme)
    for (const c of Array.from(scheme.children)) {
      const inner = c.firstElementChild;
      const val = inner?.nodeName === 'a:sysClr' ? inner.getAttribute('lastClr') : inner?.getAttribute('val');
      if (val) colors[c.nodeName.replace('a:', '')] = val;
    }
  const fontOf = (tag: string) => theme?.doc.getElementsByTagName(tag)[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') ?? '';
  return { colors, major: fontOf('a:majorFont'), minor: fontOf('a:minorFont') };
}

/* ---------------------------------- Placeholders & inheritance ---------------------------------- */
interface PhInfo {
  type: string;
  idx: string | null;
}

function phOf(sp: El): PhInfo | null {
  const ph = sp.querySelector(':scope > *:first-child')?.getElementsByTagName('p:ph')[0];
  if (!ph) return null;
  return { type: ph.getAttribute('type') ?? 'obj', idx: ph.getAttribute('idx') };
}

const normType = (t: string) => (t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t);

function findPlaceholder(part: Part | null, ph: PhInfo, byIdx: boolean): El | null {
  if (!part) return null;
  const tree = part.doc.getElementsByTagName('p:spTree')[0];
  const shapes = tree ? Array.from(tree.getElementsByTagName('*')).filter((e) => e.nodeName === 'p:sp' || e.nodeName === 'p:pic') : [];
  if (byIdx && ph.idx != null) {
    const m = shapes.find((s) => phOf(s)?.idx === ph.idx);
    if (m) return m;
  }
  const t = normType(ph.type);
  return shapes.find((s) => {
    const o = phOf(s);
    return o && normType(o.type) === t;
  }) ?? null;
}

/** The chain of shapes that a slide shape inherits from: [self, layout ph, master ph]. */
interface Chain {
  shapes: El[];
  styleRoot: El | null; // master p:titleStyle / p:bodyStyle / p:otherStyle
}

/* ---------------------------------- Rendering ---------------------------------- */
interface Xfrm {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  flipH: boolean;
  flipV: boolean;
}
type Mapper = (x: Xfrm) => Xfrm;
const identity: Mapper = (x) => x;

function readXfrm(xfrm: El | null): Xfrm | null {
  const off = kid(xfrm, 'a:off');
  const ext = kid(xfrm, 'a:ext');
  if (!off || !ext) return null;
  return {
    x: num(off.getAttribute('x')),
    y: num(off.getAttribute('y')),
    w: num(ext.getAttribute('cx')),
    h: num(ext.getAttribute('cy')),
    rot: num(xfrm!.getAttribute('rot')) / 60000,
    flipH: bool(xfrm!.getAttribute('flipH')),
    flipV: bool(xfrm!.getAttribute('flipV')),
  };
}

interface Layer {
  part: Part;
  kind: 'master' | 'layout' | 'slide';
}

interface SlideEnv {
  ctx: Ctx;
  slide: Part;
  layout: Part | null;
  master: Part | null;
  txStyles: El | null;
}

function placeElement(el: HTMLElement, ctx: Ctx, x: Xfrm) {
  el.style.position = 'absolute';
  el.style.left = `${ctx.px(x.x)}px`;
  el.style.top = `${ctx.px(x.y)}px`;
  el.style.width = `${ctx.px(x.w)}px`;
  el.style.height = `${ctx.px(x.h)}px`;
  const t: string[] = [];
  if (x.rot) t.push(`rotate(${x.rot}deg)`);
  if (x.flipH) t.push('scaleX(-1)');
  if (x.flipV) t.push('scaleY(-1)');
  if (t.length) el.style.transform = t.join(' ');
}

async function fillCss(env: SlideEnv, part: Part, spPr: El | null, style: El | null): Promise<string | undefined> {
  const { ctx } = env;
  if (!spPr) return undefined;
  if (kid(spPr, 'a:noFill')) return 'transparent';
  const solid = kid(spPr, 'a:solidFill');
  if (solid) return ctx.color(solid);
  const grad = kid(spPr, 'a:gradFill');
  if (grad) return gradientCss(ctx, grad);
  const blip = kid(spPr, 'a:blipFill');
  if (blip) {
    const url = await blipUrl(env, part, blip);
    return url ? `center / cover no-repeat url("${url}")` : undefined;
  }
  const fillRef = path(style, 'a:fillRef');
  if (fillRef && num(fillRef.getAttribute('idx')) > 0) return ctx.color(fillRef);
  return undefined;
}

function gradientCss(ctx: Ctx, grad: El) {
  const stops = kids(path(grad, 'a:gsLst'), 'a:gs')
    .map((gs) => ({ pos: num(gs.getAttribute('pos')) / 1000, color: ctx.color(gs) }))
    .filter((s) => s.color)
    .sort((a, b) => a.pos - b.pos);
  if (!stops.length) return undefined;
  if (stops.length === 1) return stops[0].color;
  const ang = num(kid(grad, 'a:lin')?.getAttribute('ang')) / 60000;
  return `linear-gradient(${ang + 90}deg, ${stops.map((s) => `${s.color} ${s.pos}%`).join(', ')})`;
}

async function blipUrl(env: SlideEnv, part: Part, blipFill: El) {
  const blip = kid(blipFill, 'a:blip');
  // Office stores SVGs as an extension next to a PNG fallback; prefer the crisp SVG.
  const svg = blip?.getElementsByTagName('asvg:svgBlip')[0];
  const id = svg?.getAttribute('r:embed') || blip?.getAttribute('r:embed');
  const rel = id ? part.rels.get(id) : undefined;
  if (!rel || rel.external) return null;
  return env.ctx.pkg.image(rel.target);
}

async function renderBackground(env: SlideEnv, root: HTMLElement) {
  for (const part of [env.slide, env.layout, env.master]) {
    if (!part) continue;
    const bg = part.doc.getElementsByTagName('p:bg')[0];
    if (!bg) continue;
    const bgPr = kid(bg, 'p:bgPr');
    if (bgPr) {
      const css = await fillCss(env, part, bgPr, null);
      if (css) root.style.background = css;
      return;
    }
    const ref = kid(bg, 'p:bgRef');
    if (ref) {
      const c = env.ctx.color(ref);
      if (c) root.style.background = c;
      return;
    }
  }
  root.style.background = '#fff';
}

async function renderTree(env: SlideEnv, layer: Layer, tree: El, root: HTMLElement, map: Mapper) {
  for (const node of Array.from(tree.children)) {
    try {
      switch (node.nodeName) {
        case 'p:sp':
        case 'p:cxnSp':
          await renderShape(env, layer, node, root, map);
          break;
        case 'p:pic':
          await renderPicture(env, layer, node, root, map);
          break;
        case 'p:grpSp': {
          const gx = path(node, 'p:grpSpPr', 'a:xfrm');
          const g = readXfrm(gx);
          const chOff = kid(gx, 'a:chOff');
          const chExt = kid(gx, 'a:chExt');
          let child = map;
          if (g && chOff && chExt) {
            const cx = num(chOff.getAttribute('x')), cy = num(chOff.getAttribute('y'));
            const sx = g.w / (num(chExt.getAttribute('cx')) || g.w || 1);
            const sy = g.h / (num(chExt.getAttribute('cy')) || g.h || 1);
            child = (x) => map({ ...x, x: g.x + (x.x - cx) * sx, y: g.y + (x.y - cy) * sy, w: x.w * sx, h: x.h * sy });
          }
          await renderTree(env, layer, node, root, child);
          break;
        }
        case 'p:graphicFrame':
          await renderGraphicFrame(env, layer, node, root, map);
          break;
        case 'mc:AlternateContent': {
          const fallback = kid(node, 'mc:Fallback');
          if (fallback) await renderTree(env, layer, fallback, root, map);
          break;
        }
      }
    } catch (e) {
      console.warn('Skipped a slide element', e);
    }
  }
}

function chainFor(env: SlideEnv, layer: Layer, sp: El): Chain {
  const ph = phOf(sp);
  const shapes = [sp];
  let styleKey = 'p:otherStyle';
  if (ph) {
    const t = normType(ph.type);
    styleKey = t === 'title' ? 'p:titleStyle' : t === 'body' ? 'p:bodyStyle' : 'p:otherStyle';
    if (layer.kind === 'slide') {
      const l = findPlaceholder(env.layout, ph, true);
      if (l) shapes.push(l);
      const lph = l ? phOf(l) : null;
      const m = findPlaceholder(env.master, lph ?? ph, false);
      if (m) shapes.push(m);
    } else if (layer.kind === 'layout') {
      const m = findPlaceholder(env.master, ph, false);
      if (m) shapes.push(m);
    }
  }
  return { shapes, styleRoot: kid(env.txStyles, styleKey) };
}

function xfrmFromChain(chain: Chain, prName: string): Xfrm | null {
  for (const s of chain.shapes) {
    const x = readXfrm(path(s, prName, 'a:xfrm'));
    if (x) return x;
  }
  return null;
}

async function renderShape(env: SlideEnv, layer: Layer, sp: El, root: HTMLElement, map: Mapper) {
  const chain = chainFor(env, layer, sp);
  const ph = phOf(sp);
  // Layout/master placeholders are templates only – their sample text must not show.
  if (ph && layer.kind !== 'slide') return;
  const x0 = xfrmFromChain(chain, 'p:spPr');
  if (!x0) return;
  const x = map(x0);
  const { ctx } = env;
  const spPr = kid(sp, 'p:spPr');
  const style = kid(sp, 'p:style');

  const el = document.createElement('div');
  placeElement(el, ctx, x);
  // Marks what a voice reads aloud: the slide's own text, without date, footer and slide number.
  if (layer.kind === 'slide' && !(ph && /^(dt|ftr|hdr|sldNum)$/.test(ph.type))) el.dataset.read = ph && normType(ph.type) === 'title' ? 'title' : 'text';
  const fill = await fillCss(env, layer.part, spPr, ph ? null : style);
  if (fill) el.style.background = fill;

  const geom = path(spPr, 'a:prstGeom')?.getAttribute('prst') ?? 'rect';
  if (geom === 'ellipse') el.style.borderRadius = '50%';
  else if (geom === 'roundRect') el.style.borderRadius = `${Math.min(ctx.px(x.w), ctx.px(x.h)) * 0.16}px`;

  const ln = kid(spPr, 'a:ln');
  const lnRef = path(style, 'a:lnRef');
  const lineW = Math.max(1, ctx.px(num(ln?.getAttribute('w'), 12700)));
  let lineColor: string | undefined;
  if (ln && kid(ln, 'a:noFill')) lineColor = undefined;
  else if (ln && kid(ln, 'a:solidFill')) lineColor = ctx.color(kid(ln, 'a:solidFill'));
  else if (!ph && lnRef && num(lnRef.getAttribute('idx')) > 0) lineColor = ctx.color(lnRef);

  if (sp.nodeName === 'p:cxnSp' || geom === 'line' || geom.startsWith('straightConnector')) {
    if (lineColor) {
      const line = document.createElement('div');
      const w = ctx.px(x.w), h = ctx.px(x.h);
      const len = Math.hypot(w, h);
      const ang = (Math.atan2(h, w) * 180) / Math.PI * (x.flipV ? -1 : 1) * (x.flipH ? -1 : 1);
      line.style.cssText = `position:absolute;left:${ctx.px(x.x) + w / 2 - len / 2}px;top:${ctx.px(x.y) + h / 2 - lineW / 2}px;width:${len}px;height:${lineW}px;background:${lineColor};transform:rotate(${ang + x.rot}deg)`;
      root.appendChild(line);
    }
    return;
  }
  if (lineColor) {
    el.style.boxShadow = `inset 0 0 0 ${lineW}px ${lineColor}`;
  }

  const txBody = kid(sp, 'p:txBody');
  if (txBody) {
    const box = renderTextBody(env, txBody, chain, ph, kid(path(style, 'a:fontRef'), 'a:schemeClr') ? ctx.color(path(style, 'a:fontRef')) : undefined);
    box.dataset.fit = '1'; // shrink later if the browser's fonts make it overflow (see fitSlideText)
    el.appendChild(box);
  }
  root.appendChild(el);
}

async function renderPicture(env: SlideEnv, layer: Layer, pic: El, root: HTMLElement, map: Mapper) {
  const chain = chainFor(env, layer, pic);
  const x0 = xfrmFromChain(chain, 'p:spPr');
  if (!x0) return;
  const url = await blipUrl(env, layer.part, kid(pic, 'p:blipFill')!);
  if (!url) return;
  const img = document.createElement('img');
  img.onerror = () => img.remove();
  img.src = url;
  placeElement(img, env.ctx, map(x0));
  img.style.objectFit = 'fill';
  const src = path(pic, 'p:blipFill', 'a:srcRect');
  if (src) {
    // Approximate cropping using object-view-box where supported, otherwise ignore.
    const [l, t, r, b] = ['l', 't', 'r', 'b'].map((k) => num(src.getAttribute(k)) / 1000);
    if (l || t || r || b) img.style.setProperty('object-view-box', `inset(${t}% ${r}% ${b}% ${l}%)`);
  }
  if (path(pic, 'p:spPr', 'a:prstGeom')?.getAttribute('prst') === 'ellipse') img.style.borderRadius = '50%';
  root.appendChild(img);
}

async function renderGraphicFrame(env: SlideEnv, layer: Layer, gf: El, root: HTMLElement, map: Mapper) {
  const tbl = gf.getElementsByTagName('a:tbl')[0];
  const x0 = readXfrm(kid(gf, 'p:xfrm'));
  if (!tbl || !x0) return; // charts / SmartArt are not supported
  const { ctx } = env;
  const x = map(x0);
  const wrap = document.createElement('div');
  placeElement(wrap, ctx, x);
  if (layer.kind === 'slide') wrap.dataset.read = 'text';
  wrap.style.height = 'auto';
  const table = document.createElement('table');
  table.style.cssText = 'border-collapse:collapse;width:100%;table-layout:fixed';
  const cols = kids(path(tbl, 'a:tblGrid'), 'a:gridCol');
  const colgroup = document.createElement('colgroup');
  for (const c of cols) {
    const col = document.createElement('col');
    col.style.width = `${ctx.px(num(c.getAttribute('w')))}px`;
    colgroup.appendChild(col);
  }
  table.appendChild(colgroup);
  const chain: Chain = { shapes: [], styleRoot: kid(env.txStyles, 'p:otherStyle') };
  kids(tbl, 'a:tr').forEach((tr, ri) => {
    const row = document.createElement('tr');
    row.style.height = `${ctx.px(num(tr.getAttribute('h')))}px`;
    for (const tc of kids(tr, 'a:tc')) {
      if (bool(tc.getAttribute('hMerge')) || bool(tc.getAttribute('vMerge'))) continue;
      const td = document.createElement('td');
      const span = num(tc.getAttribute('gridSpan'), 1);
      const rspan = num(tc.getAttribute('rowSpan'), 1);
      if (span > 1) td.colSpan = span;
      if (rspan > 1) td.rowSpan = rspan;
      const tcPr = kid(tc, 'a:tcPr');
      const fill = ctx.color(kid(tcPr, 'a:solidFill'));
      td.style.cssText = `border:1px solid rgba(0,0,0,.25);vertical-align:top;padding:0;position:relative;background:${fill ?? (ri === 0 ? 'rgba(68,114,196,1)' : ri % 2 ? 'rgba(207,213,234,1)' : 'rgba(233,235,245,1)')}`;
      const body = kid(tc, 'a:txBody');
      if (body) {
        const t = renderTextBody(env, body, chain, null, ri === 0 && !fill ? '#fff' : undefined);
        t.style.position = 'relative';
        td.appendChild(t);
      }
      row.appendChild(td);
    }
    table.appendChild(row);
  });
  wrap.appendChild(table);
  root.appendChild(wrap);
}

/* ---------------------------------- Text ---------------------------------- */
function renderTextBody(env: SlideEnv, txBody: El, chain: Chain, ph: PhInfo | null, fontRefColor?: string): HTMLElement {
  const { ctx } = env;
  const bodyPrs = [kid(txBody, 'a:bodyPr'), ...chain.shapes.slice(1).map((s) => path(s, 'p:txBody', 'a:bodyPr'))].filter(Boolean) as El[];
  const bp = (attr: string) => bodyPrs.map((b) => b.getAttribute(attr)).find((v) => v != null);
  const autofit = path(txBody, 'a:bodyPr', 'a:normAutofit');
  const fontScale = autofit ? num(autofit.getAttribute('fontScale'), 100000) / 100000 : 1;
  const lnReduce = autofit ? num(autofit.getAttribute('lnSpcReduction'), 0) / 100000 : 0;

  const box = document.createElement('div');
  const anchor = bp('anchor') ?? (ph && normType(ph.type) === 'title' ? 'ctr' : 't');
  box.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start'};
    padding:${ctx.px(num(bp('tIns'), 45720))}px ${ctx.px(num(bp('rIns'), 91440))}px ${ctx.px(num(bp('bIns'), 45720))}px ${ctx.px(num(bp('lIns'), 91440))}px;
    overflow-wrap:break-word;${bp('wrap') === 'none' ? 'white-space:nowrap;' : ''}`;
  if (bp('vert') === 'vert' || bp('vert') === 'eaVert') box.style.writingMode = 'vertical-rl';

  const autoNums = new Map<number, number>();
  for (const p of kids(txBody, 'a:p')) {
    const pPr = kid(p, 'a:pPr');
    const lvl = num(pPr?.getAttribute('lvl'));
    const lvlName = `a:lvl${lvl + 1}pPr`;
    // Paragraph-property chain from most to least specific.
    const pChain = [
      pPr,
      path(txBody, 'a:lstStyle', lvlName),
      ...chain.shapes.slice(1).map((s) => path(s, 'p:txBody', 'a:lstStyle', lvlName)),
      kid(chain.styleRoot, lvlName),
    ].filter(Boolean) as El[];
    const pAttr = (a: string) => pChain.map((e) => e.getAttribute(a)).find((v) => v != null);
    const pKid = (n: string) => pChain.map((e) => kid(e, n)).find(Boolean) ?? null;
    const defRPrs = pChain.map((e) => kid(e, 'a:defRPr')).filter(Boolean) as El[];

    const div = document.createElement('div');
    div.dataset.paragraph = '';
    const algn = pAttr('algn');
    div.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left';
    const marL = ctx.px(num(pAttr('marL')));
    const indent = ctx.px(num(pAttr('indent')));
    div.style.paddingLeft = `${marL}px`;
    div.style.textIndent = `${indent}px`;
    const lnPct = num(pKid('a:lnSpc')?.firstElementChild?.getAttribute('val'), 100000) / 100000;
    div.style.lineHeight = String(Math.max(0.8, 1.15 * lnPct - lnReduce));
    const spcBef = pKid('a:spcBef')?.firstElementChild;
    const spcAft = pKid('a:spcAft')?.firstElementChild;

    const runs = Array.from(p.children).filter((c) => c.nodeName === 'a:r' || c.nodeName === 'a:br' || c.nodeName === 'a:fld');
    const endRPr = kid(p, 'a:endParaRPr');
    const runStyle = (rPr: El | null) => {
      const all = [rPr, ...defRPrs].filter(Boolean) as El[];
      const attr = (a: string) => all.map((e) => e.getAttribute(a)).find((v) => v != null);
      const sz = num(attr('sz'), 1800) / 100;
      const fontPx = sz * (96 / 72) * ctx.scale * EMU_PER_PX * fontScale;
      const colorEl = all.map((e) => kid(e, 'a:solidFill')).find(Boolean) ?? null;
      const color = ctx.color(colorEl) ?? fontRefColor ?? ctx.color(stubScheme('tx1'));
      const latin = all.map((e) => kid(e, 'a:latin')?.getAttribute('typeface')).find(Boolean);
      const font = ctx.font(latin ?? (ph && normType(ph.type) === 'title' ? '+mj-lt' : '+mn-lt'));
      return { fontPx, color, font, b: bool(attr('b')), i: bool(attr('i')), u: (attr('u') ?? 'none') !== 'none', strike: (attr('strike') ?? 'noStrike') !== 'noStrike', baseline: num(attr('baseline')) };
    };
    const first = runStyle(kid(runs.find((r) => r.nodeName !== 'a:br') ?? null, 'a:rPr') ?? endRPr);
    if (spcBef) div.style.marginTop = spacingPx(spcBef, first.fontPx, ctx);
    if (spcAft) div.style.marginBottom = spacingPx(spcAft, first.fontPx, ctx);

    // Bullets
    const hasText = runs.some((r) => (r.textContent ?? '').trim());
    // The most specific level that says anything about bullets wins (buNone switches them off).
    const firstBu = pChain.find((e) => kid(e, 'a:buNone') || kid(e, 'a:buChar') || kid(e, 'a:buAutoNum'));
    const buChar = kid(firstBu, 'a:buChar');
    const buAuto = kid(firstBu, 'a:buAutoNum');
    if (hasText && (buChar || buAuto)) {
      const bullet = document.createElement('span');
      bullet.dataset.bullet = '';
      if (buAuto) {
        const n = (autoNums.get(lvl) ?? num(buAuto?.getAttribute('startAt'), 1) - 1) + 1;
        autoNums.set(lvl, n);
        const scheme = buAuto?.getAttribute('type') ?? 'arabicPeriod';
        bullet.textContent = scheme.startsWith('alphaLc') ? `${String.fromCharCode(96 + n)}.` : scheme.startsWith('alphaUc') ? `${String.fromCharCode(64 + n)}.` : scheme.includes('Paren') ? `${n})` : `${n}.`;
      } else {
        const ch = buChar?.getAttribute('char') ?? '•';
        bullet.textContent = /[-]/.test(ch) || ch === '§' || ch === 'Ø' ? '•' : ch;
      }
      const buClr = ctx.color(pKid('a:buClr'));
      bullet.style.cssText = `display:inline-block;min-width:${Math.max(0, -indent)}px;text-indent:0;color:${buClr ?? first.color};font-size:${first.fontPx}px`;
      bullet.style.marginLeft = '0';
      div.appendChild(bullet);
    } else autoNums.delete(lvl);

    for (const r of runs) {
      if (r.nodeName === 'a:br') {
        div.appendChild(document.createElement('br'));
        continue;
      }
      const st = runStyle(kid(r, 'a:rPr'));
      const span = document.createElement('span');
      span.textContent = kid(r, 'a:t')?.textContent ?? '';
      span.style.fontSize = `${st.fontPx}px`;
      if (st.color) span.style.color = st.color;
      if (st.font) span.style.fontFamily = st.font;
      if (st.b) span.style.fontWeight = '700';
      if (st.i) span.style.fontStyle = 'italic';
      const deco = [st.u && 'underline', st.strike && 'line-through'].filter(Boolean).join(' ');
      if (deco) span.style.textDecoration = deco;
      if (st.baseline) {
        span.style.verticalAlign = st.baseline > 0 ? 'super' : 'sub';
        span.style.fontSize = `${st.fontPx * 0.7}px`;
      }
      div.appendChild(span);
    }
    if (!hasText) {
      // Empty paragraph still takes up a line.
      const st = runStyle(endRPr);
      div.style.fontSize = `${st.fontPx}px`;
      div.appendChild(document.createTextNode('​'));
    }
    box.appendChild(div);
  }
  return box;
}

function stubScheme(val: string) {
  const doc = new DOMParser().parseFromString(`<x xmlns:a="a"><a:schemeClr val="${val}"/></x>`, 'application/xml');
  return doc.documentElement;
}

function spacingPx(el: El, fontPx: number, ctx: Ctx) {
  if (el.nodeName === 'a:spcPts') return `${(num(el.getAttribute('val')) / 100) * (96 / 72) * ctx.scale * EMU_PER_PX}px`;
  return `${(num(el.getAttribute('val')) / 100000) * fontPx}px`;
}

/* ---------------------------------- Fit text ---------------------------------- */
/**
 * Browser fonts rarely match PowerPoint's metrics exactly (and missing fonts fall back
 * to wider ones), so text that fits in PowerPoint can spill out of its box and overlap
 * other content. Call this once the slide is attached to the DOM: any text box that
 * overflows gets its font sizes and paragraph spacing shrunk until it fits.
 */
export function fitSlideText(root: HTMLElement, minScale = 0.4) {
  for (const box of Array.from(root.querySelectorAll<HTMLElement>('[data-fit]'))) {
    if (box.clientHeight < 4 || !overflows(box)) continue;
    const els = [box, ...Array.from(box.querySelectorAll<HTMLElement>('*'))];
    const base = els.map((e) => ({
      e,
      fs: parseFloat(e.style.fontSize) || 0,
      mt: parseFloat(e.style.marginTop) || 0,
      mb: parseFloat(e.style.marginBottom) || 0,
    }));
    const apply = (s: number) => {
      for (const b of base) {
        if (b.fs) b.e.style.fontSize = `${b.fs * s}px`;
        if (b.mt) b.e.style.marginTop = `${b.mt * s}px`;
        if (b.mb) b.e.style.marginBottom = `${b.mb * s}px`;
      }
    };
    // Binary search for the largest scale that fits.
    let lo = minScale, hi = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      apply(mid);
      if (overflows(box)) hi = mid;
      else lo = mid;
    }
    apply(lo);
  }
}

function overflows(box: HTMLElement) {
  // Centered/bottom-anchored flex content overflows upwards too, which scrollHeight
  // doesn't report, so measure with top alignment.
  const justify = box.style.justifyContent;
  box.style.justifyContent = 'flex-start';
  const over = box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1;
  box.style.justifyContent = justify;
  return over;
}

/* ---------------------------------- Entry point ---------------------------------- */
export interface RenderedSlides {
  width: number;
  height: number;
  slides: HTMLElement[];
}

export async function renderPptxToHtml(buf: ArrayBuffer, widthPx: number): Promise<RenderedSlides> {
  const pkg = new Pkg(await JSZip.loadAsync(buf));
  const pres = await pkg.part('ppt/presentation.xml');
  if (!pres) throw new Error('Not a valid PowerPoint (.pptx) file.');
  const sz = pres.doc.getElementsByTagName('p:sldSz')[0];
  const cx = num(sz?.getAttribute('cx'), 12192000);
  const cy = num(sz?.getAttribute('cy'), 6858000);
  const scale = widthPx / cx;
  const height = Math.round(cy * scale);

  const slidePaths = Array.from(pres.doc.getElementsByTagName('p:sldId'))
    .map((s) => pres.rels.get(s.getAttribute('r:id') ?? '')?.target)
    .filter((p): p is string => !!p);

  const out: HTMLElement[] = [];
  for (const sp of slidePaths) {
    const slide = await pkg.part(sp);
    if (!slide) continue;
    if (slide.doc.documentElement.getAttribute('show') === '0') continue; // hidden slide
    const lrel = pkg.relOfType(slide, 'slideLayout');
    const layout = lrel ? await pkg.part(lrel.target) : null;
    const mrel = layout ? pkg.relOfType(layout, 'slideMaster') : undefined;
    const master = mrel ? await pkg.part(mrel.target) : null;
    const theme = master ? await loadTheme(pkg, master) : { colors: {}, major: '', minor: '' };
    const clrMapEl = slide.doc.getElementsByTagName('p:clrMapOvr')[0]?.getElementsByTagName('a:overrideClrMapping')[0] ?? master?.doc.getElementsByTagName('p:clrMap')[0];
    const clrMap: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
    if (clrMapEl) for (const a of Array.from(clrMapEl.attributes)) clrMap[a.name] = a.value;
    const ctx = new Ctx(pkg, theme, clrMap, scale);
    const env: SlideEnv = { ctx, slide, layout, master, txStyles: master?.doc.getElementsByTagName('p:txStyles')[0] ?? null };

    const root = document.createElement('div');
    root.style.cssText = `position:relative;width:${widthPx}px;height:${height}px;overflow:hidden;color:#000;font-family:Calibri, "Segoe UI", Arial, sans-serif`;
    await renderBackground(env, root);

    const showMaster = (p: Part | null) => p?.doc.documentElement.getAttribute('showMasterSp') !== '0';
    const layers: Layer[] = [];
    if (master && showMaster(slide) && showMaster(layout)) layers.push({ part: master, kind: 'master' });
    if (layout && showMaster(slide)) layers.push({ part: layout, kind: 'layout' });
    layers.push({ part: slide, kind: 'slide' });
    for (const layer of layers) {
      const tree = layer.part.doc.getElementsByTagName('p:spTree')[0];
      if (tree) await renderTree(env, layer, tree, root, identity);
    }
    out.push(root);
  }
  return { width: widthPx, height, slides: out };
}
