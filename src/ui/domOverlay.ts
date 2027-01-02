/**
 * DOM overlay layer (Tasks #1 / #2 / #11).
 *
 * The high-frequency core dialogs — result settlement, pause menu, perk
 * 3-choice, overtime choice, revive prompt, resume gate and the WebGL context
 * recovery layer — are rendered as pure HTML/CSS on top of the canvas instead
 * of Phaser canvas widgets. DOM text is natively vector-crisp on every DPR and
 * DOM buttons never suffer from canvas hit-area / pointer-late/scene-swallow
 * issues, which permanently fixes the occasional "settlement buttons do not
 * respond" bug on mobile.
 *
 * Every button uses `pointerup` for instant activation plus a companion `click`
 * listener for keyboard / click-only environments. Each press is tracked per
 * pointer (see `bindAction`) so one gesture can never fire twice, a release
 * that began outside the dialog can never activate it, and the ghost `click`
 * a browser synthesizes after a tap/click can never leak onto the next layer
 * that was just rendered underneath. `hideAll()` still wipes every layer on
 * scene shutdown / restart.
 */
import type { ActChoicePayload, PerkChoicePayload, PreferencePromptPayload, ResultData, RevivePromptPayload, ShopPayload } from '../uiTypes';
import { APP_VERSION } from '../constants';
import { PERK_TIER_COLOR } from '../config/perks';
import type { PerkChoice } from '../systems/PerkSystem';
import { hdTextMirror } from './hdText';
import { t, getLocale, setLocale } from '../i18n';
import { LOCALES, LOCALE_NAMES, type Locale } from '../i18n/types';

let root: HTMLElement | null = null;

/**
 * Window-level input shield for DOM dialogs.
 *
 * Phaser's TouchManager / MouseManager listen on `window` for
 * touchstart/mousedown/touchend/mouseup (so canvas pointers can be released
 * outside the canvas) and dispatch TOUCH_START to the active scenes
 * synchronously. A press that originates inside a DOM overlay therefore also
 * hit-tests the Phaser scene underneath: tapping the ⚙ settings help text once
 * fired the title's hidden「出征关卡」zone and opened the 15-stage grid on top
 * of the settings card, and every overlay tap also allocated a Phaser touch
 * pointer. Stopping those events at the overlay root keeps every overlay press
 * inside the DOM layer — scroll/pan inside scrollable cards still works because
 * propagation is stopped, not the default action.
 */
const SHIELDED_INPUT_EVENTS = [
  'touchstart', 'touchmove', 'touchend', 'touchcancel',
  'mousedown', 'mousemove', 'mouseup',
  'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
] as const;

function installInputShield(node: HTMLElement): void {
  const shield = (event: Event) => {
    event.stopPropagation();
  };
  for (const type of SHIELDED_INPUT_EVENTS) node.addEventListener(type, shield, { passive: true });
}

let rootShielded = false;

function ensureRoot(): HTMLElement {
  if (root && root.isConnected) return root;
  const host = document.getElementById('game-container');
  if (!host) throw new Error('#game-container not found');
  root = document.createElement('div');
  root.id = 'kb-overlay';
  host.appendChild(root);
  if (!rootShielded) {
    installInputShield(root);
    rootShielded = true;
  }
  syncOverlayScale();
  return root;
}

/** Keeps overlay typography proportional to the canvas (containerWidth / 540). */
export function syncOverlayScale(): void {
  if (!root || !root.isConnected) return;
  const rect = root.getBoundingClientRect();
  const scale = rect.width > 0 ? rect.width / 540 : 1;
  root.style.setProperty('--kb-scale', String(scale));
  hdTextMirror.updateScale();
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  html?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

/** Timestamp of the last layer creation: ignores the ghost click of the opening press. */
let layerOpenedAt = -Infinity;

/** Full-screen layer; `kind` doubles as the DOM id and the lock key. */
function layer(kind: string): HTMLElement {
  ensureRoot();
  const old = document.getElementById(`kb-layer-${kind}`);
  if (old) old.remove();
  const node = el('div', `kb-layer kb-layer-${kind}`);
  node.id = `kb-layer-${kind}`;
  root!.appendChild(node);
  // A layer opened from a canvas pointerdown (e.g. 出征关卡 / ⚙ 设置) receives
  // the trailing compatibility `click` of that very press on the fresh DOM at
  // the same coordinates — treat it as a ghost click, never as a card tap.
  layerOpenedAt = performance.now();
  lastPointerActionAt = layerOpenedAt;
  syncLayerFlag();
  return node;
}

/** Toggles a body flag so fixed page chrome (← 官网 pill) hides under modals. */
function syncLayerFlag(): void {
  const open = !!root && root.childElementCount > 0;
  document.body.classList.toggle('kb-layer-open', open);
}

function removeLayer(kind: string): void {
  document.getElementById(`kb-layer-${kind}`)?.remove();
  syncLayerFlag();
}

function hasLayer(kind: string): boolean {
  return document.getElementById(`kb-layer-${kind}`) !== null;
}

/**
 * Touch taps and mouse clicks are handled on `pointerup` for instant feedback.
 * Browsers follow a tap with a compatibility `click` at the same coordinates;
 * when the action already swapped the overlay layer (perk → stance → act
 * choice), that trailing click would land on a button of the NEW layer and
 * auto-pick it. Any `click` arriving right after a pointer-driven action is
 * therefore treated as that trailing ghost click and ignored.
 */
const CLICK_AFTER_POINTER_MS = 650;
let lastPointerActionAt = -Infinity;

/**
 * Bind an action to a button. One press = one activation:
 *  - `pointerup` only fires when this same pointer went down on this button,
 *    so releasing a drag over a newly opened dialog never picks an option;
 *  - the trailing compatibility `click` of that press is swallowed, so it
 *    cannot re-fire the detached button or hit a button of the next layer;
 *  - keyboard / click-only environments still activate through `click`.
 */
function bindAction(scope: HTMLElement, selector: string, fn: () => void): void {
  const btn = scope.querySelector(selector);
  if (!btn) return;
  let armedPointerId: number | null = null;
  let scheduled = false;
  const fire = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'pointerup') {
      const pid = (event as PointerEvent).pointerId;
      const armed = armedPointerId === pid;
      armedPointerId = null;
      if (!armed) return;
      // Stamp synchronously so the trailing compat `click` (same task) is swallowed.
      lastPointerActionAt = performance.now();
    } else if (event.type === 'click' && performance.now() - lastPointerActionAt < CLICK_AFTER_POINTER_MS) {
      return; // ghost click synthesized right after a handled tap/click
    }
    if (scheduled) return;
    scheduled = true;
    // Run the action on the NEXT task instead of inside the pointerup handler.
    // The browser dispatches `touchend` right after `pointerup` to the same
    // node — removing the dialog synchronously here swallows that `touchend`,
    // so Phaser's window-level TouchManager never releases the touch pointer it
    // allocated at `touchstart`. Only 4 touch slots exist: after 4 overlay taps
    // (two perk + stance rounds) every canvas touch — steering, BOMB, pause —
    // would go dead. Letting the touch sequence finish first keeps Phaser's
    // pointers in sync; the dialog closes one tick later (imperceptible).
    window.setTimeout(() => {
      scheduled = false;
      fn();
    }, 0);
  };
  // Canceling pointerdown keeps focus off the button and suppresses the
  // compatibility mouse events (mousedown/mouseup) that would otherwise land
  // on the canvas underneath and start a phantom drag; keyboard activation
  // still works because it dispatches `click` only.
  btn.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    armedPointerId = (event as PointerEvent).pointerId;
  });
  btn.addEventListener('pointercancel', () => {
    armedPointerId = null;
  });
  btn.addEventListener('click', fire);
  // Some in-app browsers dispatch pointerup without click; the guard makes this safe.
  btn.addEventListener('pointerup', fire);
}

/* ------------------------------------------------------------------ */
/*  Formatting helpers (mirror the canvas HUD wording)                 */
/* ------------------------------------------------------------------ */

function fmtMMSS(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function languageRow(current: Locale): string {
  const options = LOCALES.map(
    (loc) => `<option value="${loc}" lang="${loc}"${loc === current ? ' selected' : ''}>${escHtml(LOCALE_NAMES[loc])}</option>`,
  ).join('');
  return `<span class="kb-lang-wrap"><select class="kb-lang-select" data-lang-select aria-label="${escHtml(t('common.language'))}">${options}</select></span>`;
}

function bindLanguageButtons(scope: HTMLElement): void {
  const select = scope.querySelector<HTMLSelectElement>('[data-lang-select]');
  select?.addEventListener('change', () => {
    const loc = select.value as Locale;
    if (getLocale() !== loc) setLocale(loc);
  });
}

function modeDisplay(mode: ResultData['mode']): string {
  return mode === 'campaign' ? t('mode.campaign') : mode === 'bossRush' ? t('title.bossRush') : t('mode.endless');
}

function retryLabel(d: ResultData): string {
  if (d.victory) {
    if (d.mode === 'bossRush') return t('result.retryAgainBossRush');
    return d.mode === 'endless' ? t('result.retryAgainEndless') : t('result.retryAgainCampaign');
  }
  if (d.mode === 'campaign') return d.retryStageIndex > 0 ? t('result.retryStage') : t('result.retryAgainCampaign');
  return d.mode === 'bossRush' ? t('result.retryBoss') : t('result.retryAgainEndless');
}

/* ------------------------------------------------------------------ */
/*  Result settlement (#1: always-responsive buttons, fixed grid)      */
/* ------------------------------------------------------------------ */

export function showResult(
  d: ResultData,
  actions: { onRetry: () => void; onExit: () => void },
): void {
  const node = layer('result');
  const accent = d.victory ? 'gold' : 'red';
  const stat = (label: string, value: string, cls: string) =>
    `<div class="kb-result-stat"><span class="kb-stat-label">${label}</span><b class="kb-stat-value ${cls}">${value}</b></div>`;

  const recordHtml = d.isNewRecord
    ? `<div class="kb-record-pill">${escHtml(t('result.newRecord'))}</div>`
    : `<div class="kb-best-line">${escHtml(t('result.best', { score: d.best.toLocaleString('en-US') }))}</div>`;

  node.innerHTML = `
    <div class="kb-modal-card kb-result-card accent-${accent}">
      <div class="kb-modal-top">${modeDisplay(d.mode)} · ${d.finalStageLabel}</div>
      <h2 class="kb-result-title">${d.title}</h2>
      <p class="kb-result-subtitle">${d.subtitle}</p>
      ${recordHtml}
      <div class="kb-score-block">
        <span class="kb-score-label">SCORE</span>
        <b class="kb-score-value">${d.score.toLocaleString('en-US')}</b>
      </div>
      <div class="kb-stat-grid">
        ${stat(t('result.graze'), d.graze.toLocaleString('en-US'), 'c-cyan')}
        ${stat(t('result.maxCombo'), `${d.maxCombo} ×${Math.min(4, 1 + Math.floor(d.maxCombo / 10) * 0.5).toFixed(1)}`, 'c-gold')}
        ${stat(t('result.kills'), d.kills.toLocaleString('en-US'), 'c-ink')}
        ${stat(t('result.time'), fmtMMSS(d.timeMs), 'c-ink')}
        ${stat(t('result.cleared'), `${d.stagesCleared}`, 'c-green')}
        ${stat(t('result.loop'), `${d.loop}`, 'c-violet')}
      </div>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary accent-${accent}" data-act="retry">${retryLabel(d)}</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="exit">${escHtml(t('result.exit'))}</button>
      </div>
      <div class="kb-modal-foot">
        <span>${escHtml(t('result.saved'))}</span>
        <span>${escHtml(t('result.thanks'))}</span>
      </div>
    </div>`;

  bindAction(node, '[data-act="retry"]', actions.onRetry);
  bindAction(node, '[data-act="exit"]', actions.onExit);
}

export function hideResult(): void {
  removeLayer('result');
}

/* ------------------------------------------------------------------ */
/*  Pause menu (auto pause doubles as the「点击继续战斗」resume gate)   */
/* ------------------------------------------------------------------ */

export interface PauseInfo {
  score: number;
  stageLine: string;
  /** Long-form status moved off the live HUD (AI phase, GEN, perk hint). */
  debugLine?: string;
  auto: boolean;
  muted: boolean;
  quality: 'flagship' | 'balanced' | 'saver';
}

function refreshPauseQuality(node: HTMLElement, tier: string): void {
  node.querySelectorAll<HTMLElement>('[data-quality]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.quality === tier);
  });
}

export function showPause(
  info: PauseInfo,
  actions: {
    onResume: () => void;
    onRestart: () => void;
    onExit: () => void;
    onToggleMute: () => void;
    onQualityChange: (tier: 'flagship' | 'balanced' | 'saver') => void;
  },
): void {
  const node = layer('pause');
  const q = info.quality;
  const qBtn = (tier: string, label: string) =>
    `<button type="button" class="kb-quality-btn${q === tier ? ' is-active' : ''}" data-quality="${tier}">${label}</button>`;
  node.innerHTML = `
    <div class="kb-modal-card kb-pause-card">
      <div class="kb-pause-kicker">${info.auto ? escHtml(t('pause.autoKicker')) : escHtml(t('pause.kicker'))}</div>
      <h2 class="kb-pause-title">${escHtml(t('pause.title'))}</h2>
      <p class="kb-pause-sub">${info.auto ? escHtml(t('pause.autoSub')) : escHtml(t('pause.sub'))}</p>
      <div class="kb-score-block compact">
        <span class="kb-score-label">CURRENT SCORE</span>
        <b class="kb-score-value">${info.score.toLocaleString('en-US')}</b>
      </div>
      <div class="kb-pause-stage">${info.stageLine}</div>
      ${info.debugLine ? `<div class="kb-pause-debug">${info.debugLine}</div>` : ''}
      <div class="kb-quality-row" role="group" aria-label="${escHtml(t('pause.quality'))}">
        <span class="kb-quality-label">${escHtml(t('pause.quality'))}</span>
        ${qBtn('flagship', t('pause.qFlagship'))}
        ${qBtn('balanced', t('pause.qBalanced'))}
        ${qBtn('saver', t('pause.qSaver'))}
      </div>
      <div class="kb-quality-row kb-lang-section" role="group" aria-label="${escHtml(t('pause.language'))}">
        <span class="kb-quality-label">${escHtml(t('pause.language'))}</span>
        ${languageRow(getLocale())}
      </div>
      <div class="kb-pause-hints">
        <div><b>${escHtml(t('pause.move'))}</b><span>${escHtml(t('pause.moveDesc'))}</span></div>
        <div><b>${escHtml(t('pause.shoot'))}</b><span>${escHtml(t('pause.shootDesc'))}</span></div>
        <div><b>${escHtml(t('pause.bomb'))}</b><span>${escHtml(t('pause.bombDesc'))}</span></div>
        <div><b>${escHtml(t('pause.pause'))}</b><span>${escHtml(t('pause.pauseDesc'))}</span></div>
      </div>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-ghost" data-act="mute">${escHtml(info.muted ? t('pause.muted') : t('pause.unmuted'))}</button>
        <button type="button" class="kb-btn kb-btn-primary" data-act="resume">${escHtml(t('pause.resume'))}</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="restart">${escHtml(t('pause.restart'))}</button>
        <button type="button" class="kb-btn kb-btn-ghost danger" data-act="exit">${escHtml(t('pause.exit'))}</button>
      </div>
      <div class="kb-modal-foot">${escHtml(t('pause.foot', { version: APP_VERSION }))}</div>
    </div>`;

  bindLanguageButtons(node);
  bindAction(node, '[data-act="mute"]', actions.onToggleMute);
  bindAction(node, '[data-act="resume"]', actions.onResume);
  bindAction(node, '[data-act="restart"]', actions.onRestart);
  bindAction(node, '[data-act="exit"]', actions.onExit);
  const qbtns = node.querySelectorAll<HTMLElement>('[data-quality]');
  qbtns.forEach((btn) => {
    const tier = btn.dataset.quality as 'flagship' | 'balanced' | 'saver';
    bindAction(node, `[data-quality="${tier}"]`, () => {
      actions.onQualityChange(tier);
      refreshPauseQuality(node, tier);
    });
  });
}

export function hidePause(): void {
  removeLayer('pause');
}

export function setPauseMuteLabel(muted: boolean): void {
  const btn = document.querySelector('#kb-layer-pause [data-act="mute"]');
  if (btn) btn.textContent = muted ? t('pause.muted') : t('pause.unmuted');
}

/* ------------------------------------------------------------------ */
/*  Perk / act / revive modals                                         */
/* ------------------------------------------------------------------ */

export function showPerkModal(payload: PerkChoicePayload, onPick: (id: string) => void): void {
  const node = layer('modal');
  const ot = payload.overtimeLevel > 0 ? t('perk.otBoost', { mult: (1 + 0.5 * payload.overtimeLevel).toFixed(1) }) : '';
  const cards = payload.choices
    .map((ch: PerkChoice, i: number) => {
      const tier = PERK_TIER_COLOR[ch.tier];
      return `
      <button type="button" class="kb-perk-card" data-perk="${ch.id}" style="--tier:${tier.css}">
        <span class="kb-perk-glyph">${ch.glyph}</span>
        <span class="kb-perk-main">
          <span class="kb-perk-name">${ch.name}<i class="kb-perk-tier">${ch.tierLabel} · ${ch.en}</i></span>
          <span class="kb-perk-desc">${ch.desc}</span>
          <span class="kb-perk-evo">${escHtml(ch.evoLabel || t('common.enemySync'))}</span>
          <span class="kb-perk-stacks">${escHtml(t('perk.stacks', { stacks: ch.stacks, max: ch.maxStacks }))}</span>
        </span>
        <span class="kb-perk-key">[${i + 1}]</span>
      </button>`;
    })
    .join('');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar gold"></div>
      <h2 class="kb-modal-title gold">${escHtml(t('perk.title'))}</h2>
      <p class="kb-modal-sub">${escHtml(t('perk.subtitle', { act: payload.actNumber, ot }))}</p>
      <div class="kb-perk-list">${cards}</div>
      <div class="kb-modal-foot">${escHtml(t('perk.foot'))}</div>
    </div>`;
  for (const ch of payload.choices) {
    bindAction(node, `[data-perk="${ch.id}"]`, () => onPick(ch.id));
  }
}

export function showActModal(payload: ActChoicePayload, onChoose: (choice: 'final' | 'overtime') => void): void {
  const node = layer('modal');
  const finalPrimary = !payload.isInfinite;
  const note = payload.isInfinite ? t('act.noteInfinite') : t('act.noteNormal');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar amber"></div>
      <h2 class="kb-modal-title amber">${escHtml(t('act.title'))}</h2>
      <p class="kb-modal-sub">${escHtml(t('act.sub', { act: payload.actNumber, total: payload.guaranteedActs, time: fmtMMSS(payload.stageElapsedMs), mult: payload.currentMult.toFixed(1) }))}</p>
      <p class="kb-modal-note">${escHtml(note)}</p>
      <button type="button" class="kb-option-card ${finalPrimary ? 'primary' : ''}" data-act="final" style="--opt:#ff6a4a">
        <span class="kb-opt-key">1</span>
        <span class="kb-opt-main">
          <b>${escHtml(t('act.finalTitle'))}</b>
          <span>${escHtml(t('act.finalDesc', { mult: payload.currentMult.toFixed(1) }))}</span>
        </span>
      </button>
      <button type="button" class="kb-option-card ${finalPrimary ? '' : 'primary'}" data-act="overtime" style="--opt:#ffc857">
        <span class="kb-opt-key">2</span>
        <span class="kb-opt-main">
          <b>${escHtml(t('act.otTitle'))}</b>
          <span>${escHtml(t('act.otDesc', { next: payload.nextOvertimeLevel, mult: payload.nextMult.toFixed(1) }))}</span>
        </span>
      </button>
      <div class="kb-modal-foot">${escHtml(t('act.foot'))}</div>
    </div>`;
  bindAction(node, '[data-act="final"]', () => onChoose('final'));
  bindAction(node, '[data-act="overtime"]', () => onChoose('overtime'));
}

export function showReviveModal(payload: RevivePromptPayload, onChoose: (accept: boolean) => void): void {
  const node = layer('modal');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar red"></div>
      <h2 class="kb-modal-title red">${escHtml(t('rev.title'))}</h2>
      <p class="kb-modal-sub">${escHtml(t('rev.sub'))}</p>
      <p class="kb-modal-note">${escHtml(t('rev.checkpoint', { stage: payload.stageLabel, name: payload.stageName }))}<br>${escHtml(t('rev.restore'))}<br>${escHtml(t('rev.cost', { cost: payload.cost.toLocaleString('en-US') }))}</p>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary" data-act="revive">${escHtml(t('rev.revive', { cost: payload.cost.toLocaleString('en-US') }))}</button>
        <button type="button" class="kb-btn kb-btn-ghost danger" data-act="finish">${escHtml(t('rev.finish'))}</button>
      </div>
      <div class="kb-modal-foot">${escHtml(t('rev.foot'))}</div>
    </div>`;
  bindAction(node, '[data-act="revive"]', () => onChoose(true));
  bindAction(node, '[data-act="finish"]', () => onChoose(false));
}

/**
 * V2 #8: manual difficulty stance window shown after every act mini-boss +
 * perk pick. The choice is written into DirectorProfile.playerPreferenceBias so
 * the outer recursion learns both skill data and flow preference.
 */
export function showPreferenceModal(payload: PreferencePromptPayload, onPick: (choice: 'lower' | 'maintain' | 'raise') => void): void {
  const node = layer('modal');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar cyan"></div>
      <h2 class="kb-modal-title">${escHtml(t('pref.title'))}</h2>
      <p class="kb-modal-sub">${escHtml(t('pref.sub', { act: payload.actNumber }))}</p>
      <button type="button" class="kb-option-card" data-pref="lower" style="--opt:#5cff9d">
        <span class="kb-opt-key">1</span>
        <span class="kb-opt-main">
          <b>${escHtml(t('pref.lowerTitle'))}</b>
          <span>${escHtml(t('pref.lowerDesc', { mult: payload.mults.lower.toFixed(2) }))}</span>
        </span>
      </button>
      <button type="button" class="kb-option-card primary" data-pref="maintain" style="--opt:#5fe8ff">
        <span class="kb-opt-key">2</span>
        <span class="kb-opt-main">
          <b>${escHtml(t('pref.maintainTitle'))}</b>
          <span>${escHtml(t('pref.maintainDesc', { mult: payload.mults.maintain.toFixed(2) }))}</span>
        </span>
      </button>
      <button type="button" class="kb-option-card" data-pref="raise" style="--opt:#ff6a4a">
        <span class="kb-opt-key">3</span>
        <span class="kb-opt-main">
          <b>${escHtml(t('pref.raiseTitle'))}</b>
          <span>${escHtml(t('pref.raiseDesc', { mult: payload.mults.raise.toFixed(2) }))}</span>
        </span>
      </button>
      <div class="kb-modal-foot">${escHtml(t('pref.foot'))}</div>
    </div>`;
  bindAction(node, '[data-pref="lower"]', () => onPick('lower'));
  bindAction(node, '[data-pref="maintain"]', () => onPick('maintain'));
  bindAction(node, '[data-pref="raise"]', () => onPick('raise'));
}

/**
 * v2.0 军功补给站 (Requisition Shop): 5 compact exchange cards + prominent
 * skip/continue button. Purchases never lower run.score — REQ is independent.
 */
export function showShopModal(
  payload: ShopPayload,
  onBuy: (id: string) => void,
  onClose: () => void,
): void {
  const node = layer('modal');
  const cards = payload.items.map((it, i) => `
      <button type="button" class="kb-shop-slot${it.canBuy ? '' : ' is-disabled'}" data-shop="${it.id}"${it.canBuy ? '' : ' disabled'}>
        <span class="kb-shop-glyph">${it.glyph}</span>
        <span class="kb-shop-name">${it.name}</span>
        <span class="kb-shop-desc">${it.desc}</span>
        <span class="kb-shop-meta">${escHtml(it.limitLabel)} · ${escHtml(t('shop.owned', { count: it.count }))}</span>
        <span class="kb-shop-cost">${it.cost} REQ</span>
        <span class="kb-shop-reason">${escHtml(it.canBuy ? t('shop.buy') : it.reason)}</span>
        <span class="kb-shop-key">[${i + 1}]</span>
      </button>`).join('');
  node.innerHTML = `
    <div class="kb-modal-card kb-shop-card">
      <div class="kb-modal-top-bar gold"></div>
      <h2 class="kb-modal-title gold">${escHtml(t('shop.title'))}</h2>
      <p class="kb-modal-sub">${escHtml(t('shop.sub', { act: payload.actNumber, req: payload.reqPoints, hoard: payload.hoardPct }))}</p>
      <div class="kb-shop-grid">${cards}</div>
      <div class="kb-shop-actions">
        <button type="button" class="kb-btn kb-btn-primary accent-gold" data-act="shop-continue">${escHtml(t('shop.skip'))}</button>
      </div>
      <div class="kb-modal-foot">${escHtml(t('shop.foot'))}</div>
    </div>`;
  for (const it of payload.items) {
    if (it.canBuy) bindAction(node, `[data-shop="${it.id}"]`, () => onBuy(it.id));
  }
  bindAction(node, '[data-act="shop-continue"]', onClose);
}

/** Closes the perk / act / revive modal (never the result or pause layers). */
export function hideModal(): void {
  removeLayer('modal');
}

/* ------------------------------------------------------------------ */
/*  WebGL context recovery (#11)                                       */
/* ------------------------------------------------------------------ */

export function showContextRecovery(): void {
  if (hasLayer('recovery')) return;
  const node = layer('recovery');
  node.innerHTML = `
    <div class="kb-modal-card kb-recovery-card">
      <h2 class="kb-modal-title">${escHtml(t('rec.title'))}</h2>
      <p class="kb-modal-sub">${t('rec.sub')}</p>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary" data-act="recover">${escHtml(t('rec.recover'))}</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="reload">${escHtml(t('rec.reload'))}</button>
      </div>
    </div>`;
  bindAction(node, '[data-act="recover"]', () => {
    const url = new URL(window.location.href);
    url.searchParams.set('play', '1');
    url.searchParams.set('resume', '1');
    window.location.replace(url.toString());
  });
  bindAction(node, '[data-act="reload"]', () => window.location.reload());
}

export function hideContextRecovery(): void {
  removeLayer('recovery');
}

/* ------------------------------------------------------------------ */
/*  Global reset                                                       */
/* ------------------------------------------------------------------ */

/** Removes every overlay layer and releases all action locks. */
export function hideAll(): void {
  if (!root) return;
  root.innerHTML = '';
  syncLayerFlag();
}

/* ------------------------------------------------------------------ */
/*  Title screen modals: 15-stage route select + settings / help       */
/* ------------------------------------------------------------------ */

const escHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));

export interface StageSelectItem {
  index: number;
  /** Two-digit stage number, e.g. `01`. */
  no: string;
  /** Short display name, e.g. `绯红枫城`. */
  name: string;
  /** Latin subtitle, e.g. `CRIMSON MAPLE CAPITAL`. */
  en: string;
  /** Per-stage ecological accent colour (CSS hex). */
  accent: string;
  /** cleared → ★已通关 · fresh → ◆新 (highest unlocked) · challenge → 挑战 (not cleared yet). */
  state: 'cleared' | 'fresh' | 'challenge';
}

export interface StageSelectPayload {
  selected: number;
  items: StageSelectItem[];
}

let stageSelectEl: HTMLElement | null = null;

function stageTagHtml(item: StageSelectItem): string {
  if (item.state === 'cleared') return `<span class="kb-stage-tag is-cleared">${escHtml(t('select.cleared'))}</span>`;
  if (item.state === 'fresh') return `<span class="kb-stage-tag is-fresh">${escHtml(t('select.fresh'))}</span>`;
  return `<span class="kb-stage-tag is-challenge">${escHtml(t('select.challenge'))}</span>`;
}

function updateStageSelectSelected(selected: number): void {
  const node = stageSelectEl;
  if (!node || !node.isConnected) return;
  let label = '';
  node.querySelectorAll<HTMLElement>('.kb-stage-item').forEach((btn) => {
    const idx = Number(btn.dataset.stage);
    const on = idx === selected;
    btn.classList.toggle('is-selected', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) label = `${btn.dataset.label ?? ''}`;
  });
  const cur = node.querySelector<HTMLElement>('[data-role="current"]');
  if (cur) cur.textContent = label || '—';
  const launch = node.querySelector<HTMLElement>('[data-act="stage-launch"]');
  if (launch) launch.dataset.stage = String(selected);
}

/**
 * 「15 关航线选择」full-screen frosted modal: a 3-column grid of every
 * campaign stage. Tapping a card highlights it as the pending selection
 * (the modal stays open so the player can keep browsing) and updates the
 * title selector behind it; 「直接出发」 launches the highlighted stage,
 * 「关闭返回」 / ✕ / backdrop / Esc dismisses. All 15 stages are freely
 * selectable — uncleared ones just carry a「挑战」badge instead of being locked.
 */
export function showStageSelect(
  payload: StageSelectPayload,
  actions: {
    onPick: (index: number) => void;
    onLaunch: (index: number) => void;
    onClose: () => void;
  },
): void {
  const node = layer('stage-select');
  node.classList.add('kb-stage-layer');
  stageSelectEl = node;

  const cards = payload.items
    .map((it) => {
      const selected = it.index === payload.selected;
      const label = `${it.no} ${it.name}`;
      return `
        <button type="button" class="kb-stage-item is-${it.state}${it.state === 'challenge' ? ' is-challenge-state' : ''}${selected ? ' is-selected' : ''}"
          data-stage="${it.index}" data-label="${escHtml(label)}" aria-selected="${selected ? 'true' : 'false'}"
          style="--accent:${it.accent}">
          <span class="kb-stage-top"><span class="kb-stage-no">${it.no}</span>${stageTagHtml(it)}</span>
          <span class="kb-stage-name">${escHtml(it.name)}</span>
          <span class="kb-stage-en">${escHtml(it.en)}</span>
          <span class="kb-stage-line"></span>
        </button>`;
    })
    .join('');

  const selItem = payload.items[payload.selected];
  node.innerHTML = `
    <div class="kb-stage-card" role="dialog" aria-modal="true" aria-label="${escHtml(t('select.aria'))}">
      <div class="kb-stage-head">
        <div>
          <h2>${escHtml(t('select.title'))}</h2>
          <p>${escHtml(t('select.subtitle'))}</p>
        </div>
        <button type="button" class="kb-stage-close" data-act="stage-close" aria-label="${escHtml(t('common.close'))}">✕</button>
      </div>
      <div class="kb-stage-grid" role="grid">${cards}</div>
      <div class="kb-stage-foot">
        <span class="kb-stage-current">${escHtml(t('select.current'))}<b data-role="current">${selItem ? escHtml(`${selItem.no} ${selItem.name}`) : '—'}</b></span>
        <div class="kb-stage-actions">
          <button type="button" class="kb-stage-btn ghost" data-act="stage-close">${escHtml(t('select.back'))}</button>
          <button type="button" class="kb-stage-btn primary" data-act="stage-launch" data-stage="${payload.selected}">${escHtml(t('select.go'))}</button>
        </div>
      </div>
    </div>`;

  // Stop presses inside the card from leaking to the canvas / backdrop.
  node.querySelector('.kb-stage-card')?.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });
  // Tapping the dim backdrop closes the modal.
  node.addEventListener('pointerdown', (event) => {
    if (event.target === node) actions.onClose();
  });

  for (const it of payload.items) {
    bindAction(node, `[data-stage="${it.index}"].kb-stage-item`, () => actions.onPick(it.index));
  }
  node.querySelectorAll<HTMLElement>('[data-act="stage-close"]').forEach((btn) => {
    btn.addEventListener('pointerdown', (event) => event.stopPropagation());
    let armed: number | null = null;
    btn.addEventListener('pointerdown', (event) => { armed = (event as PointerEvent).pointerId; });
    btn.addEventListener('pointerup', (event) => {
      if (armed !== (event as PointerEvent).pointerId) return;
      armed = null;
      event.preventDefault();
      event.stopPropagation();
      window.setTimeout(() => actions.onClose(), 0);
    });
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Ignore the ghost click of the press that opened the modal.
      if (performance.now() - layerOpenedAt < CLICK_AFTER_POINTER_MS) return;
      actions.onClose();
    });
  });
  const launch = node.querySelector<HTMLElement>('[data-act="stage-launch"]');
  if (launch) {
    let armed: number | null = null;
    launch.addEventListener('pointerdown', (event) => { armed = (event as PointerEvent).pointerId; });
    launch.addEventListener('pointerup', (event) => {
      if (armed !== (event as PointerEvent).pointerId) return;
      armed = null;
      event.preventDefault();
      event.stopPropagation();
      const idx = Number(launch.dataset.stage ?? payload.selected);
      window.setTimeout(() => actions.onLaunch(idx), 0);
    });
    launch.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  // Bring the selected stage into view — deeper stages sit below the fold.
  const selBtn = node.querySelector<HTMLElement>('.kb-stage-item.is-selected');
  if (selBtn) {
    try {
      selBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch {
      /* older engines: no options support */
    }
  }
}

export function hideStageSelect(): void {
  stageSelectEl = null;
  removeLayer('stage-select');
}

/** Keyboard navigation helper while the stage grid is open. */
export function setStageSelectSelected(index: number): void {
  updateStageSelectSelected(index);
}

/* ---- Title「⚙ 设置 / 说明」modal ---- */

export interface TitleSettingsState {
  preset: string;
  durationHint: string;
  quality: string;
  lockedCurve: boolean;
  gen: number;
}

const SET_QUALITY_DEFS: { tier: string; labelKey: 'set.qFlagship' | 'set.qBalanced' | 'set.qSaver'; color: string }[] = [
  { tier: 'flagship', labelKey: 'set.qFlagship', color: '#ffc857' },
  { tier: 'balanced', labelKey: 'set.qBalanced', color: '#5fe8ff' },
  { tier: 'saver', labelKey: 'set.qSaver', color: '#5cff9d' },
];

const SET_DURATION_DEFS: { id: string; labelKey: 'set.durationInfinite' | null; label: string; color: string }[] = [
  { id: 'min15', labelKey: null, label: '15 MIN', color: '#5fe8ff' },
  { id: 'min20', labelKey: null, label: '20 MIN', color: '#a78bfa' },
  { id: 'min25', labelKey: null, label: '25 MIN', color: '#ffc857' },
  { id: 'infinite', labelKey: 'set.durationInfinite', label: '', color: '#ff7a6a' },
];

let settingsEl: HTMLElement | null = null;

export function updateTitleSettings(state: TitleSettingsState): void {
  const node = settingsEl;
  if (!node || !node.isConnected) return;
  node.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.preset === state.preset);
  });
  node.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.q === state.quality);
  });
  const lock = node.querySelector<HTMLElement>('[data-act="set-lock"]');
  if (lock) {
    lock.classList.toggle('is-active', state.lockedCurve);
    lock.textContent = state.lockedCurve ? t('set.locked') : t('set.unlocked');
  }
  const hint = node.querySelector<HTMLElement>('[data-role="duration-hint"]');
  if (hint) hint.textContent = state.durationHint;
  const gen = node.querySelector<HTMLElement>('[data-role="gen"]');
  if (gen) gen.textContent = t('set.resetDesc', { gen: state.gen });
}

/**
 * Compact「⚙ 设置 / 说明」modal: low-frequency title options (duration preset,
 * quality tier, curve lock, controls help, AI profile reset) live here so the
 * main title screen only keeps the high-frequency, thumb-friendly buttons.
 */
export function showTitleSettings(
  state: TitleSettingsState,
  actions: {
    onPreset: (id: string) => void;
    onQuality: (tier: string) => void;
    onToggleLock: () => void;
    onResetAi: () => void;
    onClose: () => void;
    /** iOS viewport / bottom black-bar forensics panel (v3.6.x). */
    onViewportDiagnostics?: () => void;
  },
): void {
  const node = layer('title-settings');
  node.classList.add('kb-set-layer');
  settingsEl = node;

  const durBtns = SET_DURATION_DEFS.map(
    (d) => `<button type="button" class="kb-pill${d.id === state.preset ? ' is-active' : ''}" data-preset="${d.id}" style="--pill:${d.color}">${escHtml(d.labelKey ? t(d.labelKey) : d.label)}</button>`,
  ).join('');
  const qBtns = SET_QUALITY_DEFS.map(
    (q) => `<button type="button" class="kb-pill${q.tier === state.quality ? ' is-active' : ''}" data-q="${q.tier}" style="--pill:${q.color}">${escHtml(t(q.labelKey))}</button>`,
  ).join('');

  node.innerHTML = `
    <div class="kb-set-card" role="dialog" aria-modal="true" aria-label="${escHtml(t('set.aria'))}">
      <div class="kb-set-head">
        <div>
          <h2>${escHtml(t('set.title'))}</h2>
          <p>${escHtml(t('set.subtitle'))}</p>
        </div>
        <button type="button" class="kb-set-close" data-act="set-close" aria-label="${escHtml(t('common.close'))}">✕</button>
      </div>
      <div class="kb-set-body">
        <section class="kb-set-sec">
          <h3>${escHtml(t('set.duration'))}</h3>
          <div class="kb-set-pills">${durBtns}</div>
          <p class="kb-set-hint" data-role="duration-hint">${escHtml(state.durationHint)}</p>
        </section>
        <section class="kb-set-sec">
          <h3>${escHtml(t('set.quality'))}</h3>
          <div class="kb-set-pills">${qBtns}</div>
        </section>
        <section class="kb-set-sec">
          <h3>${escHtml(t('set.language'))}</h3>
          ${languageRow(getLocale())}
        </section>
        <section class="kb-set-sec">
          <div class="kb-set-toggle-row">
            <div>
              <b>${escHtml(t('set.lockTitle'))}</b>
              <small>${escHtml(t('set.lockDesc'))}</small>
            </div>
            <button type="button" class="kb-pill${state.lockedCurve ? ' is-active' : ''}" data-act="set-lock" style="--pill:#ffc857">${escHtml(state.lockedCurve ? t('set.locked') : t('set.unlocked'))}</button>
          </div>
        </section>
        <section class="kb-set-sec kb-set-help">
          <h3>${escHtml(t('set.controls'))}</h3>
          <p>${t('set.ctrlPc')}</p>
          <p>${t('set.ctrlTouch')}</p>
          <p class="dim">${escHtml(t('set.ctrlTip1'))}</p>
          <p class="dim">${escHtml(t('set.ctrlTip2'))}</p>
        </section>
        <section class="kb-set-sec">
          <div class="kb-set-toggle-row">
            <div>
              <b>${escHtml(t('set.resetTitle'))}</b>
              <small data-role="gen">${escHtml(t('set.resetDesc', { gen: state.gen }))}</small>
            </div>
            <button type="button" class="kb-pill" data-act="set-reset" style="--pill:#ff6a7a">${escHtml(t('common.reset'))}</button>
          </div>
        </section>
        <section class="kb-set-sec">
          <div class="kb-set-toggle-row">
            <div>
              <b>${escHtml(t('diag.settingTitle'))}</b>
              <small>${escHtml(t('diag.settingDesc'))}</small>
            </div>
            <button type="button" class="kb-pill is-active" data-act="set-vpdiag" style="--pill:#5fe8ff">${escHtml(t('diag.settingTitle'))}</button>
          </div>
        </section>
      </div>
      <div class="kb-set-foot">
        <button type="button" class="kb-stage-btn primary" data-act="set-close">${escHtml(t('common.done'))}</button>
      </div>
    </div>`;

  node.querySelector('.kb-set-card')?.addEventListener('pointerdown', (event) => event.stopPropagation());
  node.addEventListener('pointerdown', (event) => {
    if (event.target === node) actions.onClose();
  });

  bindLanguageButtons(node);
  for (const d of SET_DURATION_DEFS) {
    bindAction(node, `[data-preset="${d.id}"]`, () => actions.onPreset(d.id));
  }
  for (const q of SET_QUALITY_DEFS) {
    bindAction(node, `[data-q="${q.tier}"]`, () => actions.onQuality(q.tier));
  }
  bindAction(node, '[data-act="set-lock"]', () => actions.onToggleLock());
  bindAction(node, '[data-act="set-reset"]', () => actions.onResetAi());
  if (actions.onViewportDiagnostics) {
    bindAction(node, '[data-act="set-vpdiag"]', () => actions.onViewportDiagnostics?.());
  }
  node.querySelectorAll<HTMLElement>('[data-act="set-close"]').forEach((btn) => {
    let armed: number | null = null;
    btn.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      armed = (event as PointerEvent).pointerId;
    });
    btn.addEventListener('pointerup', (event) => {
      if (armed !== (event as PointerEvent).pointerId) return;
      armed = null;
      event.preventDefault();
      event.stopPropagation();
      lastPointerActionAt = performance.now();
      window.setTimeout(() => actions.onClose(), 0);
    });
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (performance.now() - lastPointerActionAt < CLICK_AFTER_POINTER_MS) return;
      actions.onClose();
    });
  });
}

export function hideTitleSettings(): void {
  settingsEl = null;
  removeLayer('title-settings');
}
