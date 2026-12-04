// Every DOM touch for the game screen lives here, so game.ts stays about the game.
import type { Result, Top } from '../shared/api';
import type { UpgradeKind } from '../shared/daily';

let hintFade = 0;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type PartRow = { name: string; pct: number; done: boolean; active: boolean };
type ShopRow = { kind: UpgradeKind; label: string; level: number; max: number; cost: number; afford: boolean };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const show = (el: HTMLElement, on: boolean) => el.classList.toggle('is-hidden', !on);

let partCb: (i: number) => void = () => {};
const toastQueue: string[] = [];
function playToast() {
  const text = toastQueue[0];
  if (text === undefined) return;
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('is-on');
  void el.offsetWidth; // restart the spring-in
  el.classList.add('is-on');
  window.setTimeout(() => {
    toastQueue.shift();
    if (toastQueue.length) playToast();
    else el.classList.remove('is-on');
  }, toastQueue.length > 1 ? 350 : 1600);
}
let lastParts = '';

$('parts').addEventListener('click', (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>('[data-part]');
  if (row) partCb(Number(row.dataset.part));
});

export const ui = {
  // pct (0..100) fills the bay with water; without one it's a plain message (errors, next job).
  loading(text: string | null, pct?: number) {
    const el = $('loading');
    if (text) $('loading-text').textContent = text;
    el.classList.toggle('is-msg', pct === undefined);
    if (pct !== undefined) {
      el.style.setProperty('--p', String(pct / 100));
      el.style.setProperty('--pct', String(Math.round(pct)));
    }
    show(el, text !== null);
  },

  coins(total: number, delta: number) {
    $('coins').textContent = String(total);
    if (delta > 0) {
      const pop = $('coin-pop');
      pop.textContent = `+${delta}`;
      pop.classList.remove('is-pop');
      void pop.offsetWidth; // restart the animation
      pop.classList.add('is-pop');
    }
  },

  timer(s: number) {
    $('timer').textContent = fmt(s);
  },

  round(ix: number, total: number, title: string) {
    $('round-num').textContent = `${ix + 1}/${total}`;
    $('round-title').textContent = title;
    show($('hud'), true);
  },

  stage(s: 'soap' | 'blast' | 'rinse') {
    const order = ['soap', 'blast', 'rinse'];
    document.querySelectorAll<HTMLElement>('#stages [data-stage]').forEach((li) => {
      const i = order.indexOf(li.dataset.stage!);
      li.classList.toggle('is-done', i < order.indexOf(s));
      li.classList.toggle('is-now', li.dataset.stage === s);
    });
  },

  hint(text: string) {
    const el = $('hint');
    el.textContent = text;
    el.classList.remove('is-faded');
    clearTimeout(hintFade);
    hintFade = setTimeout(() => el.classList.add('is-faded'), 4500);
  },

  // Toasts queue up and play one after another (350 ms apart) so several
  // completions read as a cascade instead of overwriting each other.
  toast(text: string) {
    toastQueue.push(text);
    if (toastQueue.length === 1) playToast();
  },

  // Spring pop on the meter when something completes.
  meterPop() {
    const el = $('meter');
    el.classList.remove('is-pop');
    void el.offsetWidth;
    el.classList.add('is-pop');
  },

  meter(v: number, label: string) {
    $('meter').style.setProperty('--p', v.toFixed(3));
    $('pct').textContent = String(Math.floor(v * 100));
    $('meter-label').textContent = label;
  },

  // Part list: only rebuilt when something visible changed.
  parts(rows: PartRow[], visible: boolean) {
    const el = $('parts');
    show(el, visible && rows.length > 1);
    const key = rows.map((r) => `${r.name}${Math.round(r.pct * 50)}${+r.done}${+r.active}`).join('|');
    if (key === lastParts) return;
    lastParts = key;
    el.innerHTML = rows
      .map(
        (r, i) => `<button class="part${r.done ? ' is-done' : ''}${r.active ? ' is-active' : ''}" data-part="${i}" style="--f:${r.pct.toFixed(3)}">
  <span class="part-name">${r.name}</span><span class="part-pct">${r.done ? '✓' : `${Math.floor(r.pct * 100)}%`}</span>
</button>`
      )
      .join('');
  },

  onPart(cb: (i: number) => void) {
    partCb = cb;
  },

  // Five stars per job, one per 20%.
  stars(n: number) {
    const el = $('stars');
    if (el.children.length !== 5) {
      el.innerHTML = Array.from({ length: 5 }, () => '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2l-5.9 3.3 1.3-6.6-4.9-4.5 6.6-.8z"/></svg>').join('');
    }
    [...el.children].forEach((c, i) => c.classList.toggle('on', i < n));
  },

  // Timelapse overlay; resolves when the player skips.
  replay(on: boolean) {
    show($('replay'), on);
    if (on) show($('hud'), false);
    return new Promise<void>((done) => $('replay-skip').addEventListener('click', () => done(), { once: true }));
  },

  replayProgress(v: number) {
    $('replay-fill').style.width = `${Math.round(v * 100)}%`;
  },

  findDirt(on: boolean) {
    show($('find'), on);
  },

  onFindDirt(cb: () => void) {
    $('find').addEventListener('click', cb);
  },

  // Shift preview shown during the opening fly-through.
  intro(day: number, jobs: { title: string; coins: number }[]) {
    $('intro-day').textContent = `Shift #${day}`;
    $('intro-jobs').innerHTML = jobs
      .map((j, i) => `<li data-job="${i}"><span class="job-num">${i + 1}</span><span class="job-title">${j.title}</span><span class="job-pay"><i class="coin"></i>${j.coins}</span></li>`)
      .join('');
    show($('intro'), true);
    show($('intro-go'), false);
  },

  introFocus(i: number) {
    document.querySelectorAll<HTMLElement>('#intro-jobs li').forEach((li) => li.classList.toggle('is-now', li.dataset.job === String(i)));
  },

  introReady() {
    const go = $('intro-go');
    show(go, true);
    return new Promise<void>((done) =>
      go.addEventListener(
        'click',
        () => {
          show($('intro'), false);
          done();
        },
        { once: true }
      )
    );
  },

  roundCard(title: string, coins: number, next: string | null) {
    $('done-title').textContent = `${title} sparkling`;
    $('done-pay').textContent = `+${coins}`;
    const btn = $('done-next');
    btn.textContent = next ? `Next: ${next}` : 'Finish shift';
    show($('round-done'), true);
    return new Promise<void>((done) =>
      btn.addEventListener(
        'click',
        () => {
          show($('round-done'), false);
          done();
        },
        { once: true }
      )
    );
  },

  // Today's fastest ten, you highlighted; and the Share button (hidden once shared / offline).
  board(top: Top[], me: string | null, canShare: boolean) {
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    $('res-top').innerHTML = top
      .map((t, i) => `<li class="${t.user === me ? 'is-now' : ''}"><span class="job-num">${i + 1}</span><span class="job-title">${esc(t.user)}</span><span class="job-pay">${fmt(t.seconds)}</span></li>`)
      .join('');
    show($('res-board'), top.length > 0);
    show($('share'), canShare);
  },

  result(r: Result, today: boolean, shop: () => ShopRow[], buy: (k: UpgradeKind) => Promise<void>) {
    show($('hud'), false);
    $('res-time').textContent = fmt(r.seconds);
    $('res-rank').textContent = r.rank ? `#${r.rank} of ${r.finishers}` : '—';
    $('res-streak').textContent = r.streak ? `${r.streak} day${r.streak === 1 ? '' : 's'}` : '—';
    $('res-earned').textContent = `+${r.earned}`;
    $('res-note').textContent = today ? 'New shift at midnight UTC. Spend your coins on better gear.' : 'This was an older shift. Today’s is on the newest post.';
    const draw = () => {
      $('shop').innerHTML = shop()
        .map(
          (s) => `<button class="upgrade" data-kind="${s.kind}" ${s.afford ? '' : 'disabled'}>
  <span class="up-name">${s.label}</span>
  <span class="up-pips">${Array.from({ length: s.max }, (_, i) => `<i class="${i < s.level ? 'on' : ''}"></i>`).join('')}</span>
  <span class="up-cost">${s.level >= s.max ? 'Maxed' : `<i class="coin"></i>${s.cost}`}</span>
</button>`
        )
        .join('');
    };
    $('shop').onclick = async (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-kind]');
      if (!b || b.disabled) return;
      b.disabled = true;
      const kind = b.dataset.kind;
      if (kind === 'pressure' || kind === 'nozzle') await buy(kind);
      draw();
    };
    draw();
    show($('result'), true);
  },
};
