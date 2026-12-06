import { crewGoal } from '../shared/daily';
// Every DOM touch for the game screen lives here, so game.ts stays about the game.
import type { Result, Top } from '../shared/api';
import type { UpgradeKind } from '../shared/daily';
import type { SkinId } from '../shared/skins';

let hintFade = 0;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type PartRow = { name: string; pct: number; done: boolean; active: boolean };
type ShopRow = { kind: UpgradeKind; label: string; level: number; max: number; cost: number; was: number; afford: boolean };
export type SkinRow = { id: SkinId; label: string; cost: number; owned: boolean; on: boolean; afford: boolean; colors: readonly [number, number, number] };
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const show = (el: HTMLElement, on: boolean) => {
  // Sheets fade out quickly (game.css .is-closing) instead of vanishing.
  if (!on && el.classList.contains('sheet') && !el.classList.contains('is-hidden') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.classList.add('is-closing');
    setTimeout(() => el.classList.contains('is-closing') && el.classList.replace('is-closing', 'is-hidden'), 160);
    return;
  }
  el.classList.remove('is-closing');
  el.classList.toggle('is-hidden', !on);
};

let partCb: (i: number) => void = () => {};
// Toast kinds pick the icon and accent: coin pay, done, info, problem.
export type ToastKind = 'coin' | 'good' | 'info' | 'bad';
const TOAST_ICON: Record<ToastKind, string> = {
  coin: '<i class="coin"></i>',
  good: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  info: '<svg viewBox="0 0 24 24"><path d="M12 3.5c3 4.2 5.6 7.4 5.6 10.4a5.6 5.6 0 0 1-11.2 0c0-3 2.6-6.2 5.6-10.4z"/></svg>',
  bad: '<svg viewBox="0 0 24 24"><path d="M12 6.5v7M12 17.5v.01"/></svg>',
};
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const toastQueue: { text: string; kind: ToastKind }[] = [];
function playToast() {
  const next = toastQueue[0];
  if (next === undefined) return;
  const el = $('toast');
  el.dataset.kind = next.kind;
  el.innerHTML = `<span class="toast-ic">${TOAST_ICON[next.kind]}</span><span class="toast-text">${esc(next.text)}</span>`;
  el.classList.remove('is-on');
  void el.offsetWidth; // restart the spring-in
  el.classList.add('is-on');
  window.setTimeout(() => {
    toastQueue.shift();
    if (toastQueue.length) playToast();
    else el.classList.remove('is-on');
  }, toastQueue.length > 1 ? 900 : 2200);
}
let lastParts = '';

// ---- Panels: one thing at a time (fastest, gear, overtime, garden), opened from a result
// tile or the in-game side drawer. Back returns to wherever it was opened from.
type PanelName = 'board' | 'shop' | 'garden' | 'parts';
const TITLES: Record<PanelName, string> = { board: 'Today’s fastest', shop: 'Gear shop', garden: 'Garden', parts: 'Parts' };
let panelFrom: HTMLElement | null = null;
let drawShop = () => {};
const drawer = (open: boolean) => {
  $('edge-drawer').classList.toggle('is-open', open);
  $('edge-knob').classList.toggle('is-open', open);
  $('edge-knob').setAttribute('aria-expanded', String(open));
};
let panelNow: PanelName | null = null;
let partRows: PartRow[] = [];
let partsLive = false; // parts can be picked only in the Blast step
// Every part of the job with its cleaning progress; tap one to fly to it.
function drawParts() {
  $('parts-note').textContent = partsLive ? 'Tap a part to go to it.' : 'Soap it first; parts open up at Blast.';
  $('panel-parts').innerHTML = partRows
    .map(
      (r, i) => `<button class="part-row${r.done ? ' is-done' : ''}${r.active ? ' is-active' : ''}" data-part="${i}" ${partsLive && !r.done ? '' : 'disabled'} style="--f:${r.pct.toFixed(3)}">
  <span class="part-name">${r.name}</span><span class="part-pct">${r.done ? '✓' : `${Math.floor(r.pct * 100)}%`}</span><i class="part-bar"></i>
</button>`
    )
    .join('');
}
$('panel-parts').addEventListener('click', (e) => {
  const row = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-part]');
  if (!row || row.disabled) return;
  partCb(Number(row.dataset.part));
  if (!matchMedia('(min-width: 760px)').matches) closePanel(false); // phones: get the panel out of the view
});
function openPanel(name: PanelName, from: HTMLElement | null) {
  panelFrom = from;
  panelNow = name;
  // From the in-game drawer it's a side sheet on wide screens; from the results it replaces the card.
  $('panel').classList.toggle('is-side', !from);
  $('panel').classList.remove('is-closing');
  show($('panel-back'), !!from);
  if (from) show(from, false);
  drawer(false);
  $('panel-title').textContent = TITLES[name];
  document.querySelectorAll<HTMLElement>('#panel [data-panel]').forEach((el) => show(el, el.dataset.panel === name));
  if (name === 'shop') drawShop();
  if (name === 'parts') drawParts();
  show($('panel'), true);
}
function closePanel(back: boolean) {
  const p = $('panel');
  if (!p.classList.contains('is-hidden') && !p.classList.contains('is-closing') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    p.classList.add('is-closing'); // quick fade out, then hide
    setTimeout(() => {
      p.classList.remove('is-closing');
      if (panelNow === null) show(p, false); // not reopened meanwhile
    }, 160);
  } else show(p, false);
  panelNow = null;
  if (back && panelFrom) show(panelFrom, true);
  panelFrom = null;
}
document.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-open]');
  if (t) openPanel(t.dataset.open as PanelName, t.closest<HTMLElement>('.sheet'));
});
$('panel-back').addEventListener('click', () => closePanel(true));
$('panel-x').addEventListener('click', () => closePanel(true));
for (const id of ['ot-go', 'garden-go']) $(id).addEventListener('click', () => closePanel(false)); // they leave the results
$('edge-knob').addEventListener('click', () => drawer(!$('edge-drawer').classList.contains('is-open')));
$('modes-menu').addEventListener('click', (e) => {
  e.stopPropagation();
  drawer(!$('edge-drawer').classList.contains('is-open'));
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('panel').classList.contains('is-hidden')) closePanel(true);
});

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
    $('modes-coins').textContent = String(total);
    $('panel-coins').textContent = String(total);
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
    show($('edge-knob'), true);
    $('nudge').classList.remove('is-on'); // nudges never stay on into washing
    $('intro').classList.add('is-hidden'); // the shift card can never sit over a job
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
  toast(text: string, kind: ToastKind = 'info') {
    if (toastQueue.some((q) => q.text === text)) return; // the same message twice in a row says nothing new
    toastQueue.push({ text, kind });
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
    const key = `${+visible}` + rows.map((r) => `${r.name}${Math.round(r.pct * 50)}${+r.done}${+r.active}`).join('|');
    if (key === lastParts) return;
    lastParts = key;
    partRows = rows;
    partsLive = visible;
    if (panelNow === 'parts') drawParts();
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
    if (on) {
      show($('hud'), false);
      show($('edge-knob'), false);
      drawer(false);
      closePanel(false);
    }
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
  // Daily crew goal (intro and results): today's finishers toward the next milestone.
  crew(n: number) {
    const { goal, off, next } = crewGoal(n);
    const sale = off === 25 ? 'Gear 25% off today' : off ? `Gear ${off}% off · next goal ${next}%` : `Hit the goal: gear ${next}% off for everyone`;
    document.querySelectorAll<HTMLElement>('.crew-goal').forEach((el) => {
      el.querySelector('.crew-n')!.textContent = n.toLocaleString();
      el.querySelector('.crew-of')!.textContent = goal.toLocaleString();
      el.querySelector<HTMLElement>('.crew-fill')!.style.width = `${(n / goal) * 100}%`;
      el.querySelector('.crew-sale')!.textContent = sale;
    });
  },

  // One slide-in card at a time; gone after 5 s, a tap or a swipe right.
  nudge(o: { kind: 'sale' | 'square'; title: string; sub: string; cta: string; go: () => void }): boolean {
    const el = $('nudge');
    if (el.classList.contains('is-on')) return false;
    el.dataset.kind = o.kind;
    $('nudge-t').textContent = o.title;
    $('nudge-s').textContent = o.sub;
    $('nudge-go').textContent = o.cta;
    const off = () => {
      el.classList.remove('is-on', 'is-drag');
      el.style.removeProperty('--dx');
      clearTimeout(timer);
    };
    const timer = window.setTimeout(off, 6000);
    $('nudge-go').onclick = (e) => {
      e.stopPropagation();
      off();
      o.go();
    };
    // Drag it right to throw it off screen; a short drag springs back.
    let x0 = -1;
    el.onpointerdown = (e) => {
      if ((e.target as HTMLElement).closest('#nudge-go')) return;
      e.stopPropagation();
      x0 = e.clientX;
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-drag');
    };
    el.onpointermove = (e) => x0 >= 0 && el.style.setProperty('--dx', `${Math.max(0, e.clientX - x0)}px`);
    el.onpointerup = el.onpointercancel = (e) => {
      if (x0 < 0) return;
      const dx = e.clientX - x0;
      x0 = -1;
      el.classList.remove('is-drag');
      el.style.removeProperty('--dx');
      if (dx > 50) off();
    };
    requestAnimationFrame(() => el.classList.add('is-on'));
    return true;
  },
  openShop() {
    openPanel('shop', null);
  },

  plazaCta(pct: number) {
    $('square-pct').textContent = `${pct}% revealed`;
  },

  // Crew goal: step 1 of the shift card; resolves on Next, then the jobs step shows.
  crewStep(n: number) {
    const { goal, next } = crewGoal(n);
    const dots = Math.min(goal, 10);
    const lit = Math.min(dots, Math.floor((n / goal) * dots));
    $('cg-n').textContent = n.toLocaleString();
    $('cg-of').textContent = goal.toLocaleString();
    $('cg-chip').textContent = `-${next}% gear`;
    $('crew-step-sale').textContent = `gear ${next}% off`;
    $('cg-dots').innerHTML = Array.from({ length: dots }, (_, i) => `<i class="${i < lit ? 'on' : i === lit ? 'you' : ''}"></i>`).join('');
    $('cg-fill').style.setProperty('--w', `${Math.min(100, (n / goal) * 100)}%`);
    $('cg-ghost').style.width = `${100 / goal}%`;
    show($('intro'), true);
    show($('intro-shift'), false);
    show($('intro-crew'), true);
    return new Promise<void>((done) =>
      $('crew-next').addEventListener(
        'click',
        () => {
          show($('intro-crew'), false);
          show($('intro-shift'), true);
          done();
        },
        { once: true }
      )
    );
  },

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
          show(go, false);
          show($('intro'), false); // the shift card leaves when washing starts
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
    show($('board-empty'), top.length === 0);
    const mine = top.findIndex((t) => t.user === me);
    $('tile-board').textContent = mine >= 0 ? `You’re #${mine + 1}` : top[0] ? `Best ${fmt(top[0].seconds)}` : 'Be first';
    show($('share'), canShare);
  },

  // Gear shop rows, drawn into the panel whenever it opens (from the results or mid-shift).
  shop(shop: () => ShopRow[], buy: (k: UpgradeKind) => Promise<void>, skins: () => SkinRow[], pick: (id: SkinId) => Promise<void>) {
    drawShop = () => {
      const rows = shop();
      $('shop').innerHTML = rows
        .map(
          (s) => `<button class="upgrade" data-kind="${s.kind}" ${s.afford ? '' : 'disabled'}>
  <span class="up-name"><img class="ic" src="/icons/${s.kind}.webp" width="30" height="30" alt="" />${s.label}</span>
  <span class="up-pips">${Array.from({ length: s.max }, (_, i) => `<i class="${i < s.level ? 'on' : ''}"></i>`).join('')}</span>
  <span class="up-cost">${s.level >= s.max ? 'Maxed' : `${s.was > s.cost ? `<s>${s.was}</s>` : ''}<i class="coin"></i>${s.cost}`}</span>
</button>`
        )
        .join('') +
        `<h3 class="skins-title">Washer skins</h3><div class="skins">${skins()
          .map(
            (k) => `<button class="skin${k.on ? ' is-on' : ''}" data-skin="${k.id}" ${k.afford && !k.on ? '' : 'disabled'} aria-pressed="${k.on}">
  <i class="swatch" style="--a:${hex(k.colors[0])};--b:${hex(k.colors[1])};--c:${hex(k.colors[2])}"></i>
  <b>${k.label}</b>
  <small>${k.on ? 'In hand' : k.owned ? 'Owned' : `<i class="coin"></i>${k.cost}`}</small>
</button>`
          )
          .join('')}</div>`;
      const n = rows.filter((s) => s.afford).length;
      $('tile-shop').textContent = n ? `${n} upgrade${n === 1 ? '' : 's'} ready` : 'Save up';
    };
    $('shop').onclick = async (e) => {
      const sk = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-skin]');
      if (sk && !sk.disabled) {
        const done = pick(sk.dataset.skin as SkinId);
        drawShop();
        await done;
        drawShop();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-kind]');
      if (!b || b.disabled) return;
      b.disabled = true;
      const kind = b.dataset.kind;
      if (kind !== 'pressure' && kind !== 'nozzle') return;
      const done = buy(kind); // updates the wallet before its first await
      drawShop();
      await done;
      drawShop();
    };
    drawShop();
  },

  result(r: Result, today: boolean) {
    show($('hud'), false);
    show($('edge-knob'), false);
    drawer(false);
    $('res-time').textContent = fmt(r.seconds);
    $('res-rank').textContent = r.rank ? `#${r.rank} of ${r.finishers}` : '—';
    $('res-streak').textContent = r.streak ? `${r.streak} day${r.streak === 1 ? '' : 's'}` : '—';
    $('res-earned').textContent = `+${r.earned}`;
    ui.crew(r.finishers);
    drawShop(); // tile count of upgrades you can afford now
    $('res-note').textContent = today ? 'New shift at midnight UTC. Spend your coins on better gear.' : 'This was an older shift. Today’s is on the newest post.';
    show($('result'), true);
  },
};
