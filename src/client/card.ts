import * as THREE from 'three';
import type { Title } from '../shared/titles';

// Time card photo for the comment: the player's own car mid-wash on the left of a diagonal
// wipe and spotless on the right (one camera, two moments of the end-of-shift replay), over a
// band with the time, the rank and the wash-style title. Shots are rendered to a corner of
// the main canvas and copied out in the same task (the next composer.render() paints over it
// before the browser shows anything), so the player never sees them being made.
export const CARD_W = 1200;
const PH = 528; // photo height
export const CARD_H = PH + 230;
export const CARD_ASPECT = CARD_W / PH;

const INK = '#0d141f';
const PANEL = '#112130';
const AQUA = '#39d5ff';
const FOAM = '#f2f9ff';
const MUTE = '#8ca3ba';
const GOLD = '#ffc93c';
const M = 36; // one margin for every edge
const WIPE_TOP = 590; // the wipe runs from here at the top to WIPE_BOT at the bottom: mostly clean
const WIPE_BOT = 410;

export type Badge = { icon: string; big: string; mid: string; sub: string };
export type CardText = { day: number; time: string; badge: Badge; title: Title; streak: number };

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null); // a missing icon leaves a gap, never a failed card
    im.src = src;
  });

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export class Card {
  private shots: (HTMLCanvasElement | null)[] = [null, null]; // [mid-wash, spotless]
  private cam = new THREE.PerspectiveCamera(30, CARD_ASPECT, 0.1, 200);

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene
  ) {}

  get ready() {
    return !!this.shots[0] && !!this.shots[1];
  }

  // One shot from eye looking at target; the caller uses the same eye for both so the wipe lines up.
  grab(which: 0 | 1, eye: THREE.Vector3, target: THREE.Vector3) {
    this.cam.position.copy(eye);
    this.cam.lookAt(target);
    const r = this.renderer;
    const canvas = r.domElement;
    // A phone draws at 1-2 device px per CSS px (less when it's slow): too few for a sharp
    // card. Grow the drawing buffer for this one frame; the caller's next render runs at the
    // usual size again.
    const pr0 = r.getPixelRatio();
    const cssW = canvas.width / pr0;
    if (canvas.width < CARD_W) r.setPixelRatio(Math.min(CARD_W / cssW, 4));
    const pr = r.getPixelRatio();
    let w = Math.min(CARD_W, canvas.width);
    let h = Math.round(w / CARD_ASPECT);
    if (h > canvas.height) {
      h = canvas.height;
      w = Math.round(h * CARD_ASPECT);
    }
    const vp = r.getViewport(new THREE.Vector4());
    r.setScissorTest(true);
    r.setScissor(0, 0, w / pr, h / pr);
    r.setViewport(0, 0, w / pr, h / pr);
    r.render(this.scene, this.cam);
    const out = document.createElement('canvas');
    out.width = CARD_W;
    out.height = PH;
    const g = out.getContext('2d');
    if (g) g.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, CARD_W, PH);
    r.setScissorTest(false);
    if (pr !== pr0) r.setPixelRatio(pr0); // resets the viewport to the full canvas too
    else r.setViewport(vp);
    this.shots[which] = out;
  }

  async draw(t: CardText): Promise<Blob | null> {
    const [before, after] = this.shots;
    if (!before || !after) return null;
    const [logo, drop, stopwatch, badgeIcon, titleIcon, streakIcon] = await Promise.all(
      ['/brand/logo.webp', '/icons/drop.webp', '/icons/stopwatch.webp', `/icons/${t.badge.icon}.webp`, `/icons/${t.title.icon}.webp`, '/icons/streak.webp'].map(load)
    );
    const c = document.createElement('canvas');
    c.width = CARD_W;
    c.height = CARD_H;
    const g = c.getContext('2d');
    if (!g) return null;
    const W = CARD_W;
    const font = getComputedStyle(document.body).fontFamily;
    const F = (px: number, weight = 900) => `${weight} ${px}px ${font}`;
    const img = (im: HTMLImageElement | null | undefined, x: number, y: number, s: number) => {
      if (im) g.drawImage(im, x, y, s, s);
    };
    // Ink box of a string (not the font's line box), for exact alignment.
    const box = (text: string, f: string) => {
      g.font = f;
      const m = g.measureText(text);
      return { w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent, left: m.actualBoundingBoxLeft };
    };
    // Draws text with its ink's left edge at x and its ink top at y; returns the ink size.
    const ink = (text: string, f: string, color: string, x: number, y: number) => {
      const b = box(text, f);
      g.fillStyle = color;
      g.textBaseline = 'alphabetic';
      g.fillText(text, x + b.left, y + b.up);
      return { w: b.w, h: b.up + b.down };
    };

    g.fillStyle = INK;
    g.fillRect(0, 0, W, CARD_H);

    // Photo: mid-wash on the left of the wipe, spotless on the right.
    g.drawImage(before, 0, 0);
    g.save();
    g.beginPath();
    g.moveTo(WIPE_TOP, 0);
    g.lineTo(W, 0);
    g.lineTo(W, PH);
    g.lineTo(WIPE_BOT, PH);
    g.closePath();
    g.clip();
    g.drawImage(after, 0, 0);
    g.restore();

    // Shade at the top for the header, a short fade into the band at the bottom.
    let grad = g.createLinearGradient(0, 0, 0, 230);
    grad.addColorStop(0, 'rgba(6,14,22,0.8)');
    grad.addColorStop(0.5, 'rgba(6,14,22,0.28)');
    grad.addColorStop(1, 'rgba(6,14,22,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, 230);
    grad = g.createLinearGradient(0, PH - 36, 0, PH);
    grad.addColorStop(0, 'rgba(13,20,31,0)');
    grad.addColorStop(1, INK);
    g.fillStyle = grad;
    g.fillRect(0, PH - 36, W, 36);

    // Wipe line: soft aqua glow, crisp white edge, both fading out just before the band.
    const along = (rgb: string) => {
      const l = g.createLinearGradient(WIPE_TOP, 0, WIPE_BOT, PH);
      l.addColorStop(0, `rgba(${rgb},1)`);
      l.addColorStop(1 - 60 / PH, `rgba(${rgb},1)`);
      l.addColorStop(1, `rgba(${rgb},0)`);
      return l;
    };
    g.save();
    g.lineCap = 'round';
    g.shadowColor = AQUA;
    g.shadowBlur = 18;
    g.strokeStyle = along('57,213,255');
    g.globalAlpha = 0.45;
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(WIPE_TOP, 0);
    g.lineTo(WIPE_BOT, PH);
    g.stroke();
    g.restore();
    g.strokeStyle = along('255,255,255');
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(WIPE_TOP, 0);
    g.lineTo(WIPE_BOT, PH);
    g.stroke();

    // Knob on the wipe, with the drop.
    const kx = WIPE_TOP + (WIPE_BOT - WIPE_TOP) * 0.45;
    const ky = PH * 0.45;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.ellipse(kx, ky + 4, 56, 54, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = FOAM;
    g.strokeStyle = AQUA;
    g.lineWidth = 6;
    g.beginPath();
    g.arc(kx, ky, 50, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    img(drop, kx - 31, ky - 31, 62);

    // Header: logo top-left, the day's number top-right, centred on one line.
    const lw = 200;
    const lh = logo ? Math.round((logo.height * lw) / logo.width) : 84;
    if (logo) g.drawImage(logo, M - 6, M - 6, lw, lh);
    const midY = M - 6 + lh / 2;
    const dayText = `#${t.day}`;
    const db = box(dayText, F(30));
    const pw = db.w + 40;
    const ph = 50;
    rrect(g, W - M - pw, midY - ph / 2, pw, ph, ph / 2);
    g.fillStyle = AQUA;
    g.fill();
    ink(dayText, F(30), INK, W - M - pw + 20, midY - (db.up + db.down) / 2);

    // Band: three columns sharing one top and one bottom line.
    const top = PH + 30;
    const bot = CARD_H - 30;
    const CH = bot - top;

    img(stopwatch, M, top, 38);
    const lb = box('SHIFT TIME', F(24, 800));
    ink('SHIFT TIME', F(24, 800), AQUA, M + 48, top + 19 - (lb.up + lb.down) / 2);
    // The time as big as fits between the label and the bottom line.
    let size = 120;
    while (size < 240) {
      const b = box(t.time, F(size + 2));
      if (b.up + b.down > CH - 52) break;
      size += 2;
    }
    const tb = box(t.time, F(size));
    ink(t.time, F(size), FOAM, M, bot - (tb.up + tb.down));

    // Rank badge (or overtime / job count), gold.
    const rx1 = W - M;
    const rx0 = rx1 - 330;
    const bx1 = rx0 - 20;
    const bx0 = M + Math.max(tb.w, 48 + lb.w) + 40;
    rrect(g, bx0, top, bx1 - bx0, CH, 26);
    g.fillStyle = 'rgba(255,201,60,0.13)';
    g.fill();
    g.strokeStyle = GOLD;
    g.lineWidth = 3;
    g.stroke();
    const bb = box(t.badge.big, F(58));
    const mb = box(t.badge.mid, F(32, 800));
    const sb = box(t.badge.sub, F(22, 700));
    const TI = 84;
    const textW = Math.max(bb.w + 16 + mb.w, sb.w);
    const gx = bx0 + (bx1 - bx0 - (TI + 22 + textW)) / 2; // icon and text centred as one group
    img(badgeIcon, gx, top + (CH - TI) / 2, TI);
    const tx = gx + TI + 22;
    const bigH = bb.up + bb.down;
    const blockY = top + (CH - (bigH + 18 + sb.up + sb.down)) / 2;
    ink(t.badge.big, F(58), GOLD, tx, blockY);
    // "of 12" sits on the big text's baseline.
    g.font = F(32, 800);
    g.fillStyle = FOAM;
    g.fillText(t.badge.mid, tx + bb.w + 16 + mb.left, blockY + bb.up);
    ink(t.badge.sub, F(22, 700), MUTE, tx, blockY + bigH + 18);

    // Two tiles: the wash-style title (outlined) and the streak.
    const tile = (y0: number, y1: number, icon: HTMLImageElement | null | undefined, big: string, small: string, outline: boolean) => {
      rrect(g, rx0, y0, rx1 - rx0, y1 - y0, 20);
      g.fillStyle = PANEL;
      g.fill();
      if (outline) {
        g.strokeStyle = AQUA;
        g.lineWidth = 3;
        g.stroke();
      }
      const h = y1 - y0;
      img(icon, rx0 + 16, y0 + (h - 44) / 2, 44);
      const a = box(big, F(28));
      const s = box(small, F(19, 700));
      const yy = y0 + (h - (a.up + a.down + 8 + s.up + s.down)) / 2;
      const r1 = ink(big, F(28), FOAM, rx0 + 76, yy);
      ink(small, F(19, 700), MUTE, rx0 + 76, yy + r1.h + 8);
    };
    const th = (CH - 12) / 2;
    tile(top, top + th, titleIcon, t.title.name, t.title.sub, true);
    tile(bot - th, bot, streakIcon, t.streak > 1 ? `${t.streak} days` : 'Day 1', t.streak > 1 ? 'washing streak' : 'streak started', false);

    this.shots = [null, null];
    return new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
  }
}
