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

let root: HTMLElement | null = null;

function ensureRoot(): HTMLElement {
  if (root && root.isConnected) return root;
  const host = document.getElementById('game-container');
  if (!host) throw new Error('#game-container not found');
  root = document.createElement('div');
  root.id = 'kb-overlay';
  host.appendChild(root);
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

/** Full-screen layer; `kind` doubles as the DOM id and the lock key. */
function layer(kind: string): HTMLElement {
  ensureRoot();
  const old = document.getElementById(`kb-layer-${kind}`);
  if (old) old.remove();
  const node = el('div', `kb-layer kb-layer-${kind}`);
  node.id = `kb-layer-${kind}`;
  root!.appendChild(node);
  return node;
}

function removeLayer(kind: string): void {
  document.getElementById(`kb-layer-${kind}`)?.remove();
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

function modeDisplay(mode: ResultData['mode']): string {
  return mode === 'campaign' ? '战役模式' : mode === 'bossRush' ? 'Boss Rush' : '无尽远征';
}

function retryLabel(d: ResultData): string {
  if (d.victory) {
    if (d.mode === 'bossRush') return '再次连战 Boss Rush';
    return d.mode === 'endless' ? '再次远征' : '再次挑战';
  }
  if (d.mode === 'campaign') return d.retryStageIndex > 0 ? '重试本关' : '重新挑战';
  return d.mode === 'bossRush' ? '重试本首领' : '再次远征';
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
    ? '<div class="kb-record-pill">NEW RECORD · 新纪录</div>'
    : `<div class="kb-best-line">BEST 最高分  ${d.best.toLocaleString('en-US')}</div>`;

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
        ${stat('擦弹 GRAZE', d.graze.toLocaleString('en-US'), 'c-cyan')}
        ${stat('最高连击 MAX COMBO', `${d.maxCombo} ×${Math.min(4, 1 + Math.floor(d.maxCombo / 10) * 0.5).toFixed(1)}`, 'c-gold')}
        ${stat('击破 KILLS', d.kills.toLocaleString('en-US'), 'c-ink')}
        ${stat('用时 TIME', fmtMMSS(d.timeMs), 'c-ink')}
        ${stat('通关进度 CLEARED', `${d.stagesCleared} STAGES`, 'c-green')}
        ${stat('远征轮次 LOOP', `ROUND ${d.loop}`, 'c-violet')}
      </div>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary accent-${accent}" data-act="retry">${retryLabel(d)}</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="exit">返回首页</button>
      </div>
      <div class="kb-modal-foot">
        <span>成绩已保存至本地排行榜</span>
        <span>感谢游玩 卡门线突围 · KARMAN BREACH</span>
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
      <div class="kb-pause-kicker">${info.auto ? '后台自动暂停' : '战斗暂停'}</div>
      <h2 class="kb-pause-title">PAUSED</h2>
      <p class="kb-pause-sub">${info.auto ? '已为你冻结战场 · 点击继续战斗再回到弹幕中' : '深呼吸，再突围'}</p>
      <div class="kb-score-block compact">
        <span class="kb-score-label">CURRENT SCORE</span>
        <b class="kb-score-value">${info.score.toLocaleString('en-US')}</b>
      </div>
      <div class="kb-pause-stage">${info.stageLine}</div>
      <div class="kb-quality-row" role="group" aria-label="画质">
        <span class="kb-quality-label">画质</span>
        ${qBtn('flagship', '旗舰 · 全光效')}
        ${qBtn('balanced', '均衡 · 六灯')}
        ${qBtn('saver', '省电 · 零光照')}
      </div>
      <div class="kb-pause-hints">
        <div><b>移动</b><span>WASD / 方向键 / 触屏相对拖拽</span></div>
        <div><b>射击</b><span>自动连射 · 拾取变色水晶切换或升级武器</span></div>
        <div><b>炸弹</b><span>空格 / X / 右下 BOMB 按钮（清弹 + 范围伤害）</span></div>
        <div><b>暂停</b><span>P / ESC · 静音 M</span></div>
      </div>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-ghost" data-act="mute">${info.muted ? '音效：已静音（点击恢复）' : '音效：开启（点击静音）'}</button>
        <button type="button" class="kb-btn kb-btn-primary" data-act="resume">继续战斗</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="restart">重新开始本关</button>
        <button type="button" class="kb-btn kb-btn-ghost danger" data-act="exit">返回首页</button>
      </div>
      <div class="kb-modal-foot">暂停期间战斗计时与弹幕均已冻结 · 画质切换即时生效 · v${APP_VERSION}</div>
    </div>`;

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
  if (btn) btn.textContent = muted ? '音效：已静音（点击恢复）' : '音效：开启（点击静音）';
}

/* ------------------------------------------------------------------ */
/*  Perk / act / revive modals                                         */
/* ------------------------------------------------------------------ */

export function showPerkModal(payload: PerkChoicePayload, onPick: (id: string) => void): void {
  const node = layer('modal');
  const ot = payload.overtimeLevel > 0 ? ` · 延战 ×${(1 + 0.5 * payload.overtimeLevel).toFixed(1)} 稀有/史诗概率提升` : '';
  const cards = payload.choices
    .map((ch: PerkChoice, i: number) => {
      const tier = PERK_TIER_COLOR[ch.tier];
      return `
      <button type="button" class="kb-perk-card" data-perk="${ch.id}" style="--tier:${tier.css}">
        <span class="kb-perk-glyph">${ch.glyph}</span>
        <span class="kb-perk-main">
          <span class="kb-perk-name">${ch.name}<i class="kb-perk-tier">${ch.tierLabel} · ${ch.en}</i></span>
          <span class="kb-perk-desc">${ch.desc}</span>
          <span class="kb-perk-evo">${ch.evoLabel || '⚠ 敌军同步：敌军进化'}</span>
          <span class="kb-perk-stacks">已叠加 ${ch.stacks}/${ch.maxStacks} 层 · 再选 +1 层</span>
        </span>
        <span class="kb-perk-key">[${i + 1}]</span>
      </button>`;
    })
    .join('');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar gold"></div>
      <h2 class="kb-modal-title gold">强化三选一</h2>
      <p class="kb-modal-sub">ACT ${payload.actNumber} 中 Boss 击破 · 选择 1 张强化卡（可叠加）${ot}</p>
      <div class="kb-perk-list">${cards}</div>
      <div class="kb-modal-foot">PC 按 1 / 2 / 3 或点击卡片选择 · 选卡期间战斗完全冻结</div>
    </div>`;
  for (const ch of payload.choices) {
    bindAction(node, `[data-perk="${ch.id}"]`, () => onPick(ch.id));
  }
}

export function showActModal(payload: ActChoicePayload, onChoose: (choice: 'final' | 'overtime') => void): void {
  const node = layer('modal');
  const finalPrimary = !payload.isInfinite;
  const note = payload.isInfinite
    ? '无限延战模式：每满 3 分钟都可继续深潜升压，直到你主动选择迎战终极首领！'
    : '延战可无限叠加（+3 MIN / 幕），每次都能再拿强化卡并叠加倍率，直到你选择迎战终极首领。';
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar amber"></div>
      <h2 class="kb-modal-title amber">战术抉择 · 延战或决战</h2>
      <p class="kb-modal-sub">ACT ${payload.actNumber} / ${payload.guaranteedActs} 中 Boss 已击破 · 已战 ${fmtMMSS(payload.stageElapsedMs)} · 当前倍率 ×${payload.currentMult.toFixed(1)}</p>
      <p class="kb-modal-note">${note}</p>
      <button type="button" class="kb-option-card ${finalPrimary ? 'primary' : ''}" data-act="final" style="--opt:#ff6a4a">
        <span class="kb-opt-key">1</span>
        <span class="kb-opt-main">
          <b>迎战终极首领</b>
          <span>立即进入本关最终 Boss 决战并结算过关（当前积分倍率 ×${payload.currentMult.toFixed(1)}）</span>
        </span>
      </button>
      <button type="button" class="kb-option-card ${finalPrimary ? '' : 'primary'}" data-act="overtime" style="--opt:#ffc857">
        <span class="kb-opt-key">2</span>
        <span class="kb-opt-main">
          <b>继续深潜延战 (+3 MIN)</b>
          <span>开启 OVERTIME ACT · OT-${payload.nextOvertimeLevel} · 积分倍率 ×${payload.nextMult.toFixed(1)} · 精英与稀有强化出现率大幅上升</span>
        </span>
      </button>
      <div class="kb-modal-foot">PC 按 1 迎战 / 按 2 延战 · 触屏点击 · 抉择期间战斗冻结</div>
    </div>`;
  bindAction(node, '[data-act="final"]', () => onChoose('final'));
  bindAction(node, '[data-act="overtime"]', () => onChoose('overtime'));
}

export function showReviveModal(payload: RevivePromptPayload, onChoose: (accept: boolean) => void): void {
  const node = layer('modal');
  node.innerHTML = `
    <div class="kb-modal-card kb-choice-card">
      <div class="kb-modal-top-bar red"></div>
      <h2 class="kb-modal-title red">机体坠毁</h2>
      <p class="kb-modal-sub">长局战斗可消耗积分从本幕检查点重启（每关限 1 次）</p>
      <p class="kb-modal-note">检查点：${payload.stageLabel} · ${payload.stageName}<br>重启将恢复检查点时的生命 / 护盾 / 炸弹 / 武器觉醒 / 强化卡 / 积分<br>消耗积分：-${payload.cost.toLocaleString('en-US')}</p>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary" data-act="revive">[1] 从本幕检查点重启（-${payload.cost.toLocaleString('en-US')} 分）</button>
        <button type="button" class="kb-btn kb-btn-ghost danger" data-act="finish">[2] 结束并结算</button>
      </div>
      <div class="kb-modal-foot">PC 按 1 / 2 · 触屏点击 · 重启后本关不再提供第二次检查点重启</div>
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
      <h2 class="kb-modal-title">AI 导演 · 玩家表态</h2>
      <p class="kb-modal-sub">ACT ${payload.actNumber} 击破 · 告诉导演下一幕你想要的心流（你的选择会被记住并影响递归迭代）</p>
      <button type="button" class="kb-option-card" data-pref="lower" style="--opt:#5cff9d">
        <span class="kb-opt-key">1</span>
        <span class="kb-opt-main">
          <b>降低压力</b>
          <span>下一幕敌方强度 −15% · 补给权重提高 · 积分倍率 ×${payload.mults.lower.toFixed(2)}</span>
        </span>
      </button>
      <button type="button" class="kb-option-card primary" data-pref="maintain" style="--opt:#5fe8ff">
        <span class="kb-opt-key">2</span>
        <span class="kb-opt-main">
          <b>AI 智能维持</b>
          <span>沿用 AI 导演递归曲线 · 积分倍率 ×${payload.mults.maintain.toFixed(2)}</span>
        </span>
      </button>
      <button type="button" class="kb-option-card" data-pref="raise" style="--opt:#ff6a4a">
        <span class="kb-opt-key">3</span>
        <span class="kb-opt-main">
          <b>提高挑战</b>
          <span>突袭更频繁 · 敌方强化阶梯上探 · 稀有卡权重 / 觉醒充能显著提高 · 积分倍率 ×${payload.mults.raise.toFixed(2)}</span>
        </span>
      </button>
      <div class="kb-modal-foot">PC 按 1 / 2 / 3 或点击卡片 · 表态期间战斗冻结</div>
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
        <span class="kb-shop-meta">${it.limitLabel} · 已购 ${it.count}</span>
        <span class="kb-shop-cost">${it.cost} REQ</span>
        <span class="kb-shop-reason">${it.canBuy ? '点击兑换' : it.reason}</span>
        <span class="kb-shop-key">[${i + 1}]</span>
      </button>`).join('');
  node.innerHTML = `
    <div class="kb-modal-card kb-shop-card">
      <div class="kb-modal-top-bar gold"></div>
      <h2 class="kb-modal-title gold">军功补给站 · REQUISITION</h2>
      <p class="kb-modal-sub">ACT ${payload.actNumber} 中 Boss 击破 · 未花费军功 <b class="kb-shop-req">${payload.reqPoints} REQ</b> · 守财加成 +${payload.hoardPct}%（每 10 REQ +2% · 封顶 20%）</p>
      <div class="kb-shop-grid">${cards}</div>
      <div class="kb-shop-actions">
        <button type="button" class="kb-btn kb-btn-primary accent-gold" data-act="shop-continue">跳过 / 继续</button>
      </div>
      <div class="kb-modal-foot">兑换仅消耗独立军功 REQ，不扣除排行榜总分 · 支援信标下一幕开场 3 秒后抵达</div>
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
      <h2 class="kb-modal-title">画面暂时丢失</h2>
      <p class="kb-modal-sub">系统回收了图形上下文且未能自动恢复。<br>可从最新检查点一键恢复战斗，进度不会丢失。</p>
      <div class="kb-modal-actions">
        <button type="button" class="kb-btn kb-btn-primary" data-act="recover">一键从检查点恢复</button>
        <button type="button" class="kb-btn kb-btn-ghost" data-act="reload">重新加载页面</button>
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
}
