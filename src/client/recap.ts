import * as THREE from 'three';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';

// Recap GIF for the time-card comment: the car going from filthy to spotless while the
// camera circles it, with one line of quiet text. Frames are rendered straight to a corner
// of the main canvas and copied out in the same task (the next composer.render() paints over
// it before the browser shows anything), so the player never sees it being made.
// 16:9 like a video. 480x270 keeps 40 frames around 1 MB, which Reddit's media upload takes
// more reliably; 1080p would pass the 20 MB cap and take a phone tens of seconds to encode.
export const RECAP_W = 480;
export const RECAP_H = 270;
const STEP = 120; // ms per frame: a calm timelapse, not a blur
const FIRST = 700; // the filthy start, so you see what it was
const LAST = 2400; // the spotless finish

export type RecapText = { day: number; time: string; rank: string };

export class Recap {
  private frames: ImageData[] = [];
  private delays: number[] = []; // ms each frame shows (pauses are long delays, not repeated frames)
  private cam = new THREE.PerspectiveCamera(34, RECAP_W / RECAP_H, 0.1, 200);
  private ctx: CanvasRenderingContext2D;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene
  ) {
    const c = document.createElement('canvas');
    c.width = RECAP_W;
    c.height = RECAP_H;
    this.ctx = c.getContext('2d', { willReadFrequently: true })!;
  }

  get count() {
    return this.frames.length;
  }

  // One frame from eye looking at target (the caller keeps eye out of walls).
  grab(eye: THREE.Vector3, target: THREE.Vector3) {
    this.cam.position.copy(eye);
    this.cam.lookAt(target);
    const r = this.renderer;
    const canvas = r.domElement;
    const pr = r.getPixelRatio();
    // CSS px, so the drawn area is RECAP_W x RECAP_H device px (or as much as the canvas has).
    const w = Math.min(RECAP_W, canvas.width);
    const h = Math.min(RECAP_H, canvas.height, Math.round((w * RECAP_H) / RECAP_W));
    const vp = r.getViewport(new THREE.Vector4());
    r.setScissorTest(true);
    r.setScissor(0, 0, w / pr, h / pr);
    r.setViewport(0, 0, w / pr, h / pr);
    r.render(this.scene, this.cam);
    this.ctx.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, RECAP_W, RECAP_H);
    r.setScissorTest(false);
    r.setViewport(vp);
    this.frames.push(this.ctx.getImageData(0, 0, RECAP_W, RECAP_H));
    this.delays.push(this.frames.length === 1 ? FIRST : STEP);
  }

  // Linger on the latest frame (a job just finished spotless).
  hold(ms: number) {
    if (this.delays.length) this.delays[this.delays.length - 1] = ms;
  }

  // Text and a thin progress line on every frame, then a shared palette and LZW. Yields to
  // the page between frames so the results screen stays responsive on a phone.
  async encode(text: RecapText): Promise<Blob | null> {
    if (this.frames.length < 2) return null;
    this.hold(LAST);
    const n = this.frames.length;
    const W = RECAP_W;
    const H = RECAP_H;
    const g = this.ctx;
    const decorated: Uint8ClampedArray[] = [];
    for (let i = 0; i < n; i++) {
      g.putImageData(this.frames[i]!, 0, 0);
      // Soft scrims top and bottom so white type reads on any background.
      let grad = g.createLinearGradient(0, 0, 0, 54);
      grad.addColorStop(0, 'rgba(6,14,22,0.55)');
      grad.addColorStop(1, 'rgba(6,14,22,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, 54);
      grad = g.createLinearGradient(0, H - 76, 0, H);
      grad.addColorStop(0, 'rgba(6,14,22,0)');
      grad.addColorStop(1, 'rgba(6,14,22,0.75)');
      g.fillStyle = grad;
      g.fillRect(0, H - 76, W, 76);
      const font = (w: number, px: number) => `${w} ${px}px ui-rounded, "SF Pro Rounded", Nunito, "Segoe UI", system-ui, sans-serif`;
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#6fe3ff';
      g.font = font(900, 12);
      g.fillText(`RINSE  #${text.day}`, 18, 26);
      g.fillStyle = '#ffffff';
      g.font = font(900, 34);
      g.fillText(text.time, 18, H - 34);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.font = font(700, 13);
      g.fillText(text.rank, 18, H - 14);
      // Wash progress: fills as the dirt comes off, full on the last frame.
      const p = i / (n - 1);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(0, H - 4, W, 4);
      g.fillStyle = '#39d5ff';
      g.fillRect(0, H - 4, W * p, 4);
      decorated.push(g.getImageData(0, 0, W, H).data);
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    // One palette from the dirtiest and the cleanest frame: no colour flicker between frames.
    const sample = new Uint8ClampedArray(decorated[0]!.length * 2);
    sample.set(decorated[0]!, 0);
    sample.set(decorated[n - 1]!, decorated[0]!.length);
    const palette = quantize(sample, 128); // 128 colours: ~20% smaller than 256, same look at this size
    const gif = GIFEncoder();
    for (let i = 0; i < n; i++) {
      const index = applyPalette(decorated[i]!, palette);
      gif.writeFrame(index, W, H, { palette: i === 0 ? palette : undefined, delay: this.delays[i]! });
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    gif.finish();
    this.frames = [];
    this.delays = [];
    return new Blob([gif.bytes()], { type: 'image/gif' });
  }
}
