/**
 * Ad_Layer: keyed DOM reconcile of `state.ads.ads` over the whole Ad_Field (Req 12.1–12.6, 9.3).
 * It only reads state and sends `adClick` / `adHover` commands. Plain_Ads draw their
 * Damage_Marks on their own canvas, redrawn only when the marks changed or still move
 * (popup-weapons Req 11.1).
 */
import { h } from '../../core/h';
import type { AdClickCommand, AdControl, AdHoverCommand } from '../../game/ads/adTypes';
import type { GameState } from '../../game/types';
import { adSignature, buildAd, updateAdText } from './adDom';
import { drawAdMarks, marksAnimating, type AdDamageState, type AdMarks } from './adDamage';

const CONTROLS: ReadonlySet<string> = new Set<AdControl>([
  'close', 'bigClose', 'tinyClose', 'ok', 'cancel', 'noThanks',
  'skip', 'confirmYes', 'confirmNo', 'fakeButton', 'body',
]);

export interface AdLayer {
  readonly element: HTMLDivElement;
  mount(host: HTMLElement): void;
  /** Reconciles the Ads; `damage` holds the Damage_Marks to draw on Plain_Ads. */
  update(state: GameState, damage?: AdDamageState): void;
  unmount(): void;
}

interface Entry {
  readonly el: HTMLElement;
  sig: string;
  shield: HTMLElement | null;
  /** The marks last drawn on this element's damage canvas, or null. */
  drawn: AdMarks | null;
}

export interface AdLayerOptions {
  /** Defaults to `window.devicePixelRatio`, capped at 2 like the lane. */
  readonly devicePixelRatio?: () => number;
}

function defaultDpr(): number {
  const raw = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 2) : 1;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

export function createAdLayer(send: (cmd: AdClickCommand | AdHoverCommand) => void, options: AdLayerOptions = {}): AdLayer {
  const dpr = options.devicePixelRatio ?? defaultDpr;
  const layer = h('div', { className: 'ad-layer' });
  const entries = new Map<number, Entry>();

  const onPointerDown = (e: PointerEvent): void => {
    // Only the primary button clicks. A right-click puts the weapon away (popup-weapons Req 1.6)
    // and must never press a pop-up control, or holstering over a fake button would spring it.
    if (typeof e.button === 'number' && e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    const adEl = target?.closest<HTMLElement>('[data-ad-id]');
    if (!target || !adEl || !layer.contains(adEl)) return;
    const ctlEl = target.closest<HTMLElement>('[data-control]');
    const control = ctlEl && adEl.contains(ctlEl) ? ctlEl.dataset.control : 'body';
    if (!control || !CONTROLS.has(control)) return;
    e.preventDefault();
    e.stopPropagation();
    send({ type: 'adClick', adId: Number(adEl.dataset.adId), control: control as AdControl });
  };

  // pointerenter does not bubble; capture on the layer and filter to runaway ✕ buttons.
  const onPointerEnter = (e: PointerEvent): void => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t || !t.classList.contains('ad-runaway-close')) return;
    const adEl = t.closest<HTMLElement>('[data-ad-id]');
    if (adEl) send({ type: 'adHover', adId: Number(adEl.dataset.adId) });
  };

  /** Draws an Ad's marks on its damage canvas at the device pixel ratio. */
  function drawMarks(entry: Entry, marks: AdMarks, w: number, h: number, tick: number): void {
    const canvas = entry.el.querySelector<HTMLCanvasElement>('canvas.ad-damage');
    if (!canvas) return;
    const scale = dpr();
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    entry.drawn = marks;
    const g = context2d(canvas);
    if (g === null) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    drawAdMarks(g, marks, w, h, tick);
  }

  function clear(): void {
    for (const e of entries.values()) { e.el.remove(); e.shield?.remove(); }
    entries.clear();
  }

  return {
    element: layer,
    mount(host) {
      host.append(layer);
      layer.addEventListener('pointerdown', onPointerDown);
      layer.addEventListener('pointerenter', onPointerEnter, true);
    },
    update(state, damage) {
      const ads = state.ads;
      if (!ads) { clear(); return; }
      const live = new Set(ads.ads.map((a) => a.id));
      for (const [id, e] of entries) {
        if (!live.has(id)) { e.el.remove(); e.shield?.remove(); entries.delete(id); }
      }
      const page = ads.balance.page;
      const order: HTMLElement[] = [];
      for (const ad of ads.ads) {
        const sig = adSignature(ad);
        let entry = entries.get(ad.id);
        if (!entry || entry.sig !== sig) {
          const el = buildAd(ad, ads.balance, state.tick);
          if (entry) { entry.el.replaceWith(el); }
          let shield = entry?.shield ?? null;
          if (shield && ad.kind !== 'interrupter') { shield.remove(); shield = null; }
          if (ad.kind === 'interrupter' && !shield) {
            shield = h('div', { className: 'ad-modal-shield', attrs: { 'data-shield-for': String(ad.id) } });
            const s = shield.style;
            s.left = `${page.x}px`; s.top = `${page.y}px`; s.width = `${page.w}px`; s.height = `${page.h}px`;
          }
          entry = { el, sig, shield, drawn: null };
          entries.set(ad.id, entry);
        } else {
          updateAdText(entry.el, ad, ads.balance, state.tick);
        }
        if (entry.shield) order.push(entry.shield);
        order.push(entry.el);
        const marks = damage?.ads[String(ad.id)];
        if (marks !== undefined && (marks !== entry.drawn || marksAnimating(marks, state.tick))) {
          drawMarks(entry, marks, ad.rect.w, ad.rect.h, state.tick);
        }
      }
      // Keep DOM order equal to id order (later ads on top), moving only nodes out of place.
      order.forEach((node, i) => {
        if (layer.children[i] !== node) layer.insertBefore(node, layer.children[i] ?? null);
      });
    },
    unmount() {
      layer.removeEventListener('pointerdown', onPointerDown);
      layer.removeEventListener('pointerenter', onPointerEnter, true);
      clear();
      layer.remove();
    },
  };
}
