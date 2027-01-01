import type {
  EnemyKind,
  EnvironmentEventType,
  StageConfig,
  StageEnvironmentEvent,
  StageWave,
} from '../config/stages/types';
import { ENEMY_STATS } from '../config/enemies';
import {
  ACT_DURATION_MS,
  ACT_PHASE_BOUNDS,
  ACT_PHASE_LABEL,
  type ActPhaseId,
} from '../config/runModes';
import type { GameScene } from '../scenes/GameScene';

interface PendingSpawn {
  time: number;
  wave: StageWave;
  index: number;
  count: number;
}

type EntryType = 'wave' | 'env' | 'bounty' | 'supply' | 'weatherRage' | 'miniboss' | 'blitz';

interface ActEntry {
  at: number;
  type: EntryType;
  wave?: StageWave;
  env?: StageEnvironmentEvent;
  bounty?: 'gold' | 'obsidian';
  done?: boolean;
}

interface StagePool {
  lightAir: EnemyKind[];
  heavyAir: EnemyKind[];
  ground: EnemyKind[];
  /** Special enemy kinds present in the original stage waves. */
  hasCommTower: boolean;
  hasValve: boolean;
  envTypes: EnvironmentEventType[];
}

const HEAVY_AIR: EnemyKind[] = ['bomber', 'gunship', 'transport'];
const LIGHT_AIR: EnemyKind[] = ['scout', 'interceptor', 'drone', 'stealth', 'seeker', 'runwayPlane', 'meteor'];
const GROUND_REGULAR: EnemyKind[] = ['tank', 'turret', 'oilTank', 'energyTower', 'hiddenTurret', 'trainCar', 'submarine', 'destroyer', 'gravityNode'];
const SPECIAL_KINDS: EnemyKind[] = ['commTower', 'valve'];
const MAX_PENDING = 96;
const MAX_ACTIVE_ENEMIES = 64;

type TemplateName = 'crossDive' | 'groundPush' | 'flankRaid' | 'weatherSynergy' | 'heavyEscort' | 'swarmScatter' | 'eliteStrike';

/**
 * Multi-act procedural stage director.
 *
 * Each stage is split into consecutive 3-minute Acts. Every act follows a 4-beat
 * flow (scout → tactical melee → elite/weather rage → mini-boss). Wave templates
 * are assembled procedurally from the stage's original enemy pool and environment
 * events, driven live by the AIDirector flow phase, and never repeat back-to-back.
 */
export class StageDirector {
  private scene: GameScene;
  private config!: StageConfig;
  private pool: StagePool = {
    lightAir: ['scout', 'interceptor'],
    heavyAir: ['bomber', 'gunship'],
    ground: ['tank', 'turret', 'oilTank'],
    hasCommTower: false,
    hasValve: false,
    envTypes: [],
  };
  private entries: ActEntry[] = [];
  private pending: PendingSpawn[] = [];
  private density = 1;
  private bossRush = false;

  private active = false;
  private miniBossStarted = false;
  private stoppedForFinal = false;
  private _actNumber = 1;
  private _overtimeLevel = 0;
  private _actTimeMs = 0;
  private guaranteedActs = 5;
  private nextMeleeAt: number = ACT_PHASE_BOUNDS.scoutEndMs;
  private meleeWaveIndex = 0;
  private lastTemplate: TemplateName | null = null;
  private envCursor = 0;
  // ---- V3 空屏快进 (empty-screen fast-forward) ----
  private lastFastForwardAt = -99999;
  private fastForwardCount = 0;
  /** Waves actually dispatched this act — the opening script beat is exempt from fast-forward. */
  private deliveredWaves = 0;
  private rng: () => number = Math.random;

  constructor(scene: GameScene) {
    this.scene = scene;
  }

  /** Inject a reproducible random source for QA / replays. */
  setRng(fn: () => number): void {
    this.rng = fn;
  }

  private pick<T>(arr: T[]): T {
    return arr[Math.floor(this.rng() * arr.length)];
  }

  private randInt(lo: number, hi: number): number {
    return lo + Math.floor(this.rng() * (hi - lo + 1));
  }

  setup(config: StageConfig, opts: { bossRush: boolean; density: number; guaranteedActs?: number }): void {
    this.config = config;
    this.bossRush = opts.bossRush;
    this.density = opts.density;
    this.guaranteedActs = Math.max(1, opts.guaranteedActs ?? 5);
    this.pool = this.derivePool(config);
    this.clear();
    this.active = false;
    this.miniBossStarted = false;
    this.stoppedForFinal = false;
    this._actNumber = 1;
    this._overtimeLevel = 0;
    this._actTimeMs = 0;
  }

  clear(): void {
    this.entries = [];
    this.pending = [];
    this.lastTemplate = null;
    this.envCursor = 0;
    this.meleeWaveIndex = 0;
    this.deliveredWaves = 0;
  }

  private derivePool(config: StageConfig): StagePool {
    const lightAir: EnemyKind[] = [];
    const heavyAir: EnemyKind[] = [];
    const ground: EnemyKind[] = [];
    const add = (list: EnemyKind[], kind: EnemyKind) => {
      if (!list.includes(kind)) list.push(kind);
    };
    let hasCommTower = false;
    let hasValve = false;
    for (const w of config.waves) {
      const kind = w.kind;
      if (kind === 'commTower') { hasCommTower = true; continue; }
      if (kind === 'valve') { hasValve = true; continue; }
      const stats = ENEMY_STATS[kind];
      if (!stats) continue;
      if (stats.air) {
        if (HEAVY_AIR.includes(kind)) add(heavyAir, kind);
        else add(lightAir, kind);
      } else {
        add(ground, kind);
      }
    }
    // Keep procedural pools stocked even if a stage only used a couple of kinds.
    if (lightAir.length === 0) lightAir.push('scout', 'interceptor');
    if (heavyAir.length === 0) heavyAir.push('bomber', 'gunship');
    if (ground.length === 0) ground.push('tank', 'turret', 'oilTank');
    // Avoid transport/trainCar as the only ground option; keep them but ensure a basic frontline exists.
    if (!ground.some((k) => k === 'tank' || k === 'turret' || k === 'oilTank' || k === 'hiddenTurret' || k === 'submarine' || k === 'runwayPlane')) {
      ground.push('turret');
    }
    const envTypes: EnvironmentEventType[] = [];
    for (const ev of config.environment) {
      if (!envTypes.includes(ev.type)) envTypes.push(ev.type);
    }
    const id = config.theme.id;
    const fallbackEnv: EnvironmentEventType[] =
      id === 'stage3_base' || id === 'stage4_ocean' ? ['energyRing']
        : id === 'stage1_desert' || id === 'stage2_jungle' ? ['medalRain']
          : envTypes.length > 0 ? envTypes : ['energyRing'];
    return {
      lightAir, heavyAir, ground, hasCommTower, hasValve,
      envTypes: envTypes.length > 0 ? envTypes : fallbackEnv,
    };
  }

  /* ---------------------------------------------------------------- */
  /*  Act lifecycle                                                    */
  /* ---------------------------------------------------------------- */

  beginAct(actNumber: number, overtimeLevel: number): void {
    if (this.bossRush) return;
    this.clear();
    this._actNumber = Math.max(1, actNumber);
    this._overtimeLevel = Math.max(0, overtimeLevel);
    this._actTimeMs = 0;
    this.active = true;
    this.miniBossStarted = false;
    this.stoppedForFinal = false;
    this.nextMeleeAt = ACT_PHASE_BOUNDS.scoutEndMs;
    this.lastTemplate = null;
    this.lastFastForwardAt = -99999;
    this.fastForwardCount = 0;
    this.buildSchedule();
  }

  private buildSchedule(): void {
    const entries: ActEntry[] = [];
    const ot = this._overtimeLevel;
    const act = this._actNumber;
    const add = (at: number, type: EntryType, extra: Partial<ActEntry> = {}) => {
      entries.push({ at, type, ...extra });
    };
    // V2: Stage 01 act 1 gentle open is Easy/Normal only; Hard starts with the full-density opening.
    const gentleOpen = act === 1 && this.config.theme.id === 'stage1_desert'
      && this.scene.aiDirector.spec.id !== 'hard';

    // ---- 0:00~0:35 侦察铺垫: warmup formations + ground gadget reveal + supply/medal rhythm ----
    if (gentleOpen) {
      add(3200, 'wave', { wave: this.buildScoutAir(2) });
      add(12000, 'wave', {
        wave: { at: 0, kind: 'oilTank', count: 2, x: 240, spread: 180, formation: 'line', interval: 360 },
      });
      add(21500, 'wave', { wave: this.buildScoutAir(2, true) });
      add(30000, 'wave', { wave: this.buildScoutAir(3) });
    } else {
      add(2200, 'wave', { wave: this.buildScoutAir(3) });
      add(9500, 'wave', { wave: this.buildGroundWave(1) });
      add(19500, 'wave', { wave: this.buildScoutAir(3, true) });
      add(28000, 'wave', { wave: this.buildGroundWave(1) });
      add(30000, 'wave', { wave: this.buildScoutAir(4) });
    }
    add(16000, 'supply');
    add(17500, 'env', { env: this.makeEnvEvent() });

    // ---- V2 #4: AI-deployed ecological ground arms (every map, themed camo) ----
    // One fortress per act anchoring mid-screen, 2~3 missile-truck patrols and
    // 1~2 laser emitters, spread across the tactical melee window.
    add(this.randInt(46000, 56000), 'wave', {
      wave: { at: 0, kind: 'fortress', count: 1, x: this.randInt(90, 450), y: -96, noDensity: true },
    });
    add(this.randInt(26000, 40000), 'wave', {
      wave: { at: 0, kind: 'missileTruck', count: 2, x: 270, spread: 240, formation: 'line', interval: 420 },
    });
    if (act >= 2 || ot > 0) {
      add(this.randInt(66000, 80000), 'wave', {
        wave: { at: 0, kind: 'missileTruck', count: 2, x: 270, spread: 260, formation: 'sides', interval: 420 },
      });
    }
    add(this.randInt(56000, 70000), 'wave', {
      wave: { at: 0, kind: 'laserEmitter', count: 1, x: this.randInt(80, 460), y: -76, noDensity: true },
    });
    if (act >= 2 || ot > 0) {
      add(this.randInt(98000, 118000), 'wave', {
        wave: { at: 0, kind: 'laserEmitter', count: 1, x: this.randInt(80, 460), y: -76, noDensity: true },
      });
    }

    // ---- 1:50~2:25 精英压制 + 天气暴走: heavy waves + high-frequency stage hazards ----
    add(110000, 'weatherRage');
    add(111500, 'wave', { wave: this.buildEliteWave(0) });
    add(114000, 'env', { env: this.makeEnvEvent(true) });
    add(121000, 'wave', { wave: this.buildEliteWave(1) });
    add(124500, 'env', { env: this.makeEnvEvent(true) });
    add(130000, 'wave', { wave: this.buildEliteWave(2) });
    add(136000, 'env', { env: this.makeEnvEvent(true) });
    add(139000, 'wave', { wave: this.buildEliteWave(3) });

    // ---- 2:25 幕末中 Boss ----
    add(ACT_PHASE_BOUNDS.eliteEndMs, 'miniboss');

    // ---- V2 #7: AI-planned blitz squads (1~2 per act, mid/late act) ----
    const blitzCount = this.scene.aiDirector.blitzPlannedThisAct;
    if (blitzCount >= 1) add(this.randInt(68000, 104000), 'blitz');
    if (blitzCount >= 2) add(this.randInt(108000, 128000), 'blitz');

    // ---- Bounty ships: 1~2 per act, overtime always includes an obsidian ship ----
    // v2.0: S/SS rank + high REQ hoarding nudge bounty frequency; SS raises obsidian odds.
    const bountyBonus = this.scene.aiDirector.bountyRateBonus();
    const obsidianBonus = this.scene.aiDirector.obsidianRateBonus();
    const bountyCount = ot > 0 || this.rng() < Math.min(0.95, 0.55 + bountyBonus) ? 2 : 1;
    const t1 = this.randInt(34000, 62000);
    add(t1, 'bounty', { bounty: ot > 0 && this.rng() < 0.5 ? 'obsidian' : 'gold' });
    if (bountyCount >= 2) {
      const t2 = this.randInt(76000, 118000);
      add(t2, 'bounty', {
        bounty: ot > 0 ? 'obsidian' : (this.rng() < Math.min(0.85, 0.25 + obsidianBonus) ? 'obsidian' : 'gold'),
      });
    }
    add(70000, 'supply');

    // ---- Stage-specific special entities from the original waves ----
    if (this.pool.hasCommTower && (act === 1 || act === 2)) {
      add(64000, 'wave', {
        wave: { at: 0, kind: 'commTower', count: 1, x: 456, y: -50, tag: 'secret', noDensity: true },
      });
    }
    if (this.pool.hasValve) {
      add(52000, 'wave', { wave: { at: 0, kind: 'valve', count: 1, x: 48, tag: 'valve', noDensity: true } });
      add(112000, 'wave', { wave: { at: 0, kind: 'valve', count: 1, x: 492, tag: 'valve', noDensity: true } });
    }

    entries.sort((a, b) => a.at - b.at);
    this.entries = entries;
    this.envCursor = 0;
  }

  update(scrollDelta: number, deltaMs: number): void {
    void scrollDelta;
    if (!this.active || this.bossRush || this.miniBossStarted || this.stoppedForFinal) return;
    this._actTimeMs += deltaMs;

    // Due schedule entries
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.done) continue;
      if (e.at > this._actTimeMs) break;
      e.done = true;
      this.runEntry(e);
      if (this.miniBossStarted || this.stoppedForFinal) return;
    }

    // 0:35~1:50 tactical melee: live templates chosen from AIDirector flow phase
    if (this._actTimeMs >= ACT_PHASE_BOUNDS.scoutEndMs && this._actTimeMs < ACT_PHASE_BOUNDS.meleeEndMs) {
      if (this._actTimeMs >= this.nextMeleeAt) {
        this.triggerMeleeTemplate();
        this.nextMeleeAt = this._actTimeMs + this.meleeIntervalMs();
      }
    }

    // ---- V3 空屏快进: < 2 active enemies for > 1.0s → pull the next wave forward ----
    // Never skips toward the act-end mini-boss; one wave per trigger, cooldown-gated,
    // and exempt while the act's opening script beat hasn't delivered its first wave.
    const ai = this.scene.aiDirector;
    if (this.deliveredWaves > 0
      && this._actTimeMs - this.lastFastForwardAt > 1300
      && this.fastForwardCount < 14
      && ai.telemetry.emptyScreenMs > 1000
      && ai.currentPhase !== 'RESCUE'
      && !this.scene.isBossEncounterActive()
      && !this.scene.stageClearActive
      && !this.scene.run.gameOver) {
      if (this.fastForwardNextWave()) {
        this.lastFastForwardAt = this._actTimeMs;
        this.fastForwardCount += 1;
      }
    }

    // Pending sub-spawns (formations spread over time)
    if (this.pending.length > 0) {
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const p = this.pending[i];
        if (p.time > this._actTimeMs) continue;
        this.pending.splice(i, 1);
        if (this.scene.activeEnemyCount() >= MAX_ACTIVE_ENEMIES) continue;
        this.scene.spawnWaveEnemy(p.wave, p.index, p.count, this.density);
      }
    }
  }

  private runEntry(e: ActEntry): void {
    switch (e.type) {
      case 'wave':
        if (e.wave) this.triggerWave(e.wave);
        break;
      case 'env':
        if (e.env) this.scene.triggerEnvironment(e.env);
        break;
      case 'bounty':
        this.scene.spawnBounty(e.bounty ?? 'gold');
        break;
      case 'supply':
        this.scene.spawnSupplyCache();
        break;
      case 'weatherRage':
        this.scene.triggerWeatherRage();
        break;
      case 'blitz':
        this.scene.triggerBlitzSquad();
        break;
      case 'miniboss':
        this.miniBossStarted = true;
        this.pending = [];
        this.scene.startMiniBoss();
        break;
    }
  }

  private meleeIntervalMs(): number {
    const phase = this.scene.aiDirector.currentPhase;
    let ms: number;
    switch (phase) {
      case 'PEAK': ms = this.randInt(5800, 7600); break;
      case 'RELAX': ms = this.randInt(10200, 12600); break;
      case 'RESCUE': ms = this.randInt(11800, 14000); break;
      default: ms = this.randInt(7200, 9200); break;
    }
    const spawnRate = Math.max(0.75, Math.min(1.45, this.scene.aiDirector.modifiers.spawnRateMult));
    return Math.round((ms / spawnRate) * (1 - 0.30 * this.scene.aiDirector.stompUrgency));
  }

  /**
   * V3 空屏快进: advances exactly ONE upcoming spawn (never the mini-boss).
   * Inside the melee window a fresh template fires immediately; otherwise the
   * next scheduled wave/blitz entry is pulled ~4.5s earlier (throttled by cooldown).
   */
  private fastForwardNextWave(): boolean {
    const ai = this.scene.aiDirector;
    if (this._actTimeMs >= ACT_PHASE_BOUNDS.scoutEndMs && this._actTimeMs < ACT_PHASE_BOUNDS.meleeEndMs) {
      this.triggerMeleeTemplate();
      this.nextMeleeAt = this._actTimeMs + Math.round(this.meleeIntervalMs() * 0.45);
      ai.logDecision(`[空屏 ${(ai.telemetry.emptyScreenMs / 1000).toFixed(1)}s → 快进下一波混战]`);
      return true;
    }
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.done) continue;
      // 中 Boss 绝对保护放在过期判定之前
      if (e.type === 'miniboss') return false;
      if (e.at <= this._actTimeMs) {
        e.done = true;
        continue;
      }
      if (e.type === 'wave' || e.type === 'blitz') {
        const pulledAt = Math.max(this._actTimeMs + 350, e.at - 4500);
        if (pulledAt < e.at) {
          e.at = pulledAt;
          while (i > 0 && this.entries[i].at < this.entries[i - 1].at) {
            const tmp = this.entries[i];
            this.entries[i] = this.entries[i - 1];
            this.entries[i - 1] = tmp;
            i -= 1;
          }
          ai.logDecision(`[空屏 ${(ai.telemetry.emptyScreenMs / 1000).toFixed(1)}s → 快进下一波]`);
          return true;
        }
        return false;
      }
      // 跳过 env / supply / bounty / weatherRage 继续寻找最近波次
    }
    return false;
  }

  /** V3: public heavy-escort burst for REWARD_WAVE (celebration / counter waves). */
  spawnHeavyEscortWave(): void {
    if (this.bossRush || !this.active || this.miniBossStarted || this.stoppedForFinal) return;
    this.triggerWave(this.buildHeavyWave());
    this.triggerWave({ at: 0, kind: this.pickLightAirKind('scout'), count: 3, x: 270, spread: 220, formation: 'line', interval: 170 });
  }

  /** Pick a light-air kind from the current stage pool, excluding ground-gadget kinds. */
  private pickLightAirKind(fallback: EnemyKind): EnemyKind {
    const candidates = this.pool.lightAir.filter((k) => k !== 'runwayPlane' && k !== 'meteor');
    return candidates.length > 0 ? this.pick(candidates) : fallback;
  }

  private triggerMeleeTemplate(): void {
    this.meleeWaveIndex += 1;
    const phase = this.scene.aiDirector.currentPhase;
    const ot = this._overtimeLevel;
    const weights: Record<TemplateName, number> = {
      crossDive: 1.2,
      groundPush: 1.1,
      flankRaid: 1.0,
      weatherSynergy: 0.8 + (this._actNumber >= 2 ? 0.25 : 0),
      heavyEscort: 0.7 + (ot > 0 ? 0.25 : 0),
      swarmScatter: 0.9,
      eliteStrike: 0,
    };
    if (phase === 'PEAK') {
      weights.heavyEscort += 0.7;
      weights.crossDive += 0.5;
      weights.flankRaid += 0.4;
    } else if (phase === 'RELAX') {
      weights.groundPush += 0.5;
      weights.weatherSynergy += 0.5;
      weights.heavyEscort *= 0.45;
    } else if (phase === 'RESCUE') {
      weights.swarmScatter += 0.6;
      weights.groundPush += 0.4;
      weights.heavyEscort *= 0.4;
    }
    // ---- V3 动态战术反制: shape the template mix against the player's habits ----
    const tactic = this.scene.aiDirector.counterTactic;
    if (tactic === 'FLANK_RAID') {
      weights.flankRaid += 1.5;
      weights.crossDive += 0.5;
    } else if (tactic === 'ARMOR_WALL') {
      weights.heavyEscort += 1.3;
      weights.groundPush += 0.7;
    } else if (tactic === 'AGILE_SWEEP') {
      weights.swarmScatter += 1.3;
    }
    // REWARD_WAVE materializes via GameScene spawn requests, not template bias.
    if (this.lastTemplate) weights[this.lastTemplate] *= 0.15;
    let total = 0;
    for (const k of Object.keys(weights) as TemplateName[]) total += weights[k];
    let roll = this.rng() * total;
    let chosen: TemplateName = 'crossDive';
    for (const k of Object.keys(weights) as TemplateName[]) {
      roll -= weights[k];
      if (roll <= 0) {
        chosen = k;
        break;
      }
    }
    this.lastTemplate = chosen;
    this.applyTemplate(chosen, false);
  }

  private applyTemplate(name: TemplateName, elite: boolean): void {
    switch (name) {
      case 'crossDive': {
        const a = this.pick(this.pool.lightAir);
        const b = this.pick(this.pool.lightAir);
        this.triggerWave({ at: 0, kind: a, count: this.randInt(3, 4), x: 120, formation: 'diagL', interval: 150 });
        this.triggerWave({ at: 0, kind: b, count: this.randInt(2, 3), x: 420, formation: 'diagR', interval: 160 });
        break;
      }
      case 'groundPush': {
        this.triggerWave(this.buildGroundWave(this.randInt(1, 2)));
        this.triggerWave(this.buildScoutAir(2));
        break;
      }
      case 'flankRaid': {
        const air = this.pool.lightAir.filter((k) => k !== 'runwayPlane' && k !== 'meteor');
        const k1 = this.pick(air.length > 0 ? air : this.pool.lightAir);
        const flankUpgrade = this.scene.aiDirector.counterTactic === 'FLANK_RAID';
        if (flankUpgrade) {
          // FLANK_RAID：普通侧翼波升级为高速俯冲交错（左右交替切入 + 更短间隔）
          this.triggerWave({
            at: 0, kind: k1, count: this.randInt(3, 4), x: 270, spread: 260,
            formation: 'sides', interval: this.randInt(95, 125),
            opts: { speedY: k1 === 'interceptor' ? 260 : 225 },
          });
          this.triggerWave({
            at: 0, kind: 'drone', count: this.randInt(3, 4), x: 270, spread: 240,
            formation: 'sides', interval: this.randInt(80, 110),
            opts: { speedY: 250 },
          });
        } else {
          this.triggerWave({ at: 0, kind: k1, count: this.randInt(2, 3), x: 270, spread: 250, formation: 'sides', interval: 250 });
          this.triggerWave({ at: 0, kind: 'drone', count: this.randInt(3, 4), x: 270, spread: 240, formation: 'line', interval: 130 });
        }
        break;
      }
      case 'weatherSynergy': {
        this.triggerWave(this.buildScoutAir(this.randInt(3, 4), true));
        this.scene.triggerEnvironment(this.makeEnvEvent(false));
        break;
      }
      case 'heavyEscort': {
        this.triggerWave(this.buildHeavyWave());
        this.triggerWave({ at: 0, kind: this.pickLightAirKind('scout'), count: 3, x: 270, spread: 220, formation: 'line', interval: 170 });
        break;
      }
      case 'swarmScatter': {
        const k = this.pick(['drone', 'scout'] as EnemyKind[]);
        this.triggerWave({ at: 0, kind: k, count: this.randInt(5, 7), formation: 'scatter', interval: 110 });
        break;
      }
      case 'eliteStrike': {
        this.triggerWave(this.buildHeavyWave());
        this.triggerWave(this.buildGroundWave(1));
        this.triggerWave({ at: 0, kind: this.pickLightAirKind('interceptor'), count: this.randInt(3, 4), x: 270, spread: 250, formation: 'line', interval: 150 });
        break;
      }
    }
    if (elite) {
      // Elite phase also fires an extra light-air pincer so the screen stays busy between heavy waves.
      const air = this.pickLightAirKind('scout');
      this.triggerWave({ at: 0, kind: air, count: 3, x: 270, spread: 240, formation: 'sides', interval: 180 });
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Procedural wave builders                                         */
  /* ---------------------------------------------------------------- */

  private scaleCount(base: number, isElite: boolean): number {
    const phase = this.scene.aiDirector.currentPhase;
    let n = base;
    if (isElite) n += 1;
    if (this._overtimeLevel > 0) n += 1;
    if (phase === 'PEAK') n += 1;
    else if (phase === 'RELAX' || phase === 'RESCUE') n -= 1;
    return Math.max(1, Math.min(8, n));
  }

  private buildScoutAir(count: number, sides = false): StageWave {
    const candidates = this.pool.lightAir.filter((k) => k !== 'runwayPlane' && k !== 'meteor' && k !== 'gravityNode');
    const kind = this.pick(candidates.length > 0 ? candidates : ['scout', 'interceptor'] as EnemyKind[]);
    const n = this.scaleCount(count, false);
    if (kind === 'transport') {
      return this.buildTransportWave();
    }
    if (kind === 'meteor') {
      return { at: 0, kind, count: Math.min(4, n), x: 270, spread: 280, formation: 'line', interval: 280, opts: { driftX: this.randInt(-22, 22) } };
    }
    if (sides && this.scene.aiDirector.counterTactic === 'FLANK_RAID') {
      // FLANK_RAID：侧翼波升级为高速俯冲交错（sides 左右交替 + 压缩间隔 + 俯冲加速）
      return {
        at: 0,
        kind,
        count: n,
        x: 270,
        spread: this.randInt(240, 300),
        formation: 'sides',
        interval: this.randInt(85, 120),
        opts: { speedY: kind === 'interceptor' ? 255 : 215 },
      };
    }
    const formations: NonNullable<StageWave['formation']>[] = sides ? ['sides', 'diagL', 'diagR'] : ['line', 'sides', 'diagL', 'diagR'];
    const formation = this.pick(formations);
    const x = formation === 'diagL' ? this.randInt(100, 160) : formation === 'diagR' ? this.randInt(380, 440) : 270;
    return {
      at: 0,
      kind,
      count: n,
      x,
      spread: this.randInt(180, 280),
      formation,
      interval: this.randInt(130, 210),
    };
  }

  private buildTransportWave(): StageWave {
    const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
    return {
      at: 0,
      kind: 'transport',
      count: 1,
      x: dir === 1 ? -70 : 610,
      y: this.randInt(115, 165),
      opts: { direction: dir, speedX: this.randInt(86, 100) },
    };
  }

  private buildGroundWave(count: number): StageWave {
    const kind = this.pick(this.pool.ground);
    const ot = this._overtimeLevel;
    const bump = ot > 0 ? 1 : 0;
    switch (kind) {
      case 'oilTank':
        return { at: 0, kind, count: Math.min(5, 3 + bump), x: 270, spread: 200 + this.randInt(0, 80), formation: 'line', interval: 200, tag: 'chain' };
      case 'tank':
        return { at: 0, kind, count: Math.min(4, 2 + bump), x: 270, spread: this.randInt(220, 300), formation: 'line', interval: 370 };
      case 'turret':
        return { at: 0, kind, count: Math.min(3, 2), x: 270, spread: this.randInt(280, 340), formation: 'line', interval: 270 };
      case 'hiddenTurret':
        return { at: 0, kind, count: 2, x: 270, spread: 300, formation: 'sides', interval: 290, opts: { disguised: true } };
      case 'energyTower':
        return { at: 0, kind, count: 1, x: this.randInt(90, 450), tag: 'tower' };
      case 'runwayPlane':
        return { at: 0, kind, count: Math.min(3, 2 + bump), x: 126, y: 800, formation: 'column', interval: 440 };
      case 'submarine':
        return { at: 0, kind, count: Math.min(3, 2), x: 270, spread: 250, formation: 'sides', interval: 470 };
      case 'destroyer':
        return { at: 0, kind, count: 1, x: this.randInt(230, 310), y: -120 };
      case 'trainCar':
        return { at: 0, kind, count: 4, x: 660, y: 140, spread: 280, formation: 'line', interval: 0, tag: 'train' };
      case 'gravityNode':
        return { at: 0, kind, count: 1, x: this.rng() < 0.5 ? 84 : 456, y: 215, noDensity: true };
      default:
        return { at: 0, kind, count, x: 270, spread: 240, formation: 'line', interval: 300 };
    }
  }

  private buildHeavyWave(): StageWave {
    const kind = this.pick(this.pool.heavyAir);
    if (kind === 'transport') return this.buildTransportWave();
    if (kind === 'gunship') {
      return { at: 0, kind, count: 1, x: this.pick([150, 270, 390]) };
    }
    return { at: 0, kind, count: this._overtimeLevel > 0 ? 2 : 1, x: 270, spread: 220, formation: 'line', interval: 460 };
  }

  private buildEliteWave(index: number): StageWave {
    const name: TemplateName = (['eliteStrike', 'heavyEscort', 'flankRaid', 'groundPush'] as TemplateName[])[index % 4];
    this.lastTemplate = name;
    return { at: 0, kind: '__bundle__' as EnemyKind, count: 0, tag: name };
  }

  private makeEnvEvent(elite = false): StageEnvironmentEvent {
    const types = this.pool.envTypes;
    const type = types[this.envCursor % types.length];
    this.envCursor += 1;
    const ev: StageEnvironmentEvent = { at: 0, type };
    switch (type) {
      case 'lavaVent':
        ev.count = elite ? this.randInt(2, 3) : 1;
        break;
      case 'iceCrack':
        ev.x = this.randInt(90, 450);
        break;
      case 'energyRing':
        ev.x = this.randInt(110, 430);
        break;
      case 'medalRain':
        ev.count = elite ? this.randInt(12, 16) : this.randInt(8, 11);
        break;
      case 'meteorShower':
        ev.count = elite ? this.randInt(3, 4) : 2;
        break;
    }
    return ev;
  }

  private triggerWave(wave: StageWave): void {
    // Elite-phase bundles expand into a full combined-arms strike.
    if ((wave.kind as string) === '__bundle__') {
      let tpl = (wave.tag as TemplateName) || 'eliteStrike';
      const tactic = this.scene.aiDirector.counterTactic;
      if (tactic === 'FLANK_RAID') tpl = 'flankRaid';
      else if (tactic === 'AGILE_SWEEP') tpl = 'swarmScatter';
      else if (tactic === 'ARMOR_WALL') tpl = 'heavyEscort';
      this.applyTemplate(tpl, true);
      return;
    }
    if (this.pending.length >= MAX_PENDING) return;
    this.deliveredWaves += 1;
    let count = wave.count ?? 1;
    if (this.density > 1 && !wave.noDensity && wave.kind !== 'commTower' && wave.kind !== 'valve') {
      count = Math.ceil(count * Math.min(1.6, this.density));
    }
    const mods = this.scene.aiDirector.modifiers;
    if (this.scene.aiDirector.currentPhase === 'PEAK' && !wave.noDensity && count < 12 && this.rng() < mods.eliteChance) {
      count += 1;
    }
    count = Math.max(1, Math.min(12, count));
    const interval = (wave.interval ?? 180) / Math.max(0.65, mods.spawnRateMult);
    for (let i = 0; i < count; i++) {
      this.pending.push({
        time: this._actTimeMs + i * interval,
        wave,
        index: i,
        count,
      });
    }
  }

  markMiniBossStarted(): void {
    this.miniBossStarted = true;
    this.pending = [];
    this.active = false;
  }

  stopForFinalBoss(): void {
    this.stoppedForFinal = true;
    this.miniBossStarted = false;
    this.active = false;
    this.pending = [];
  }

  /* ---------------------------------------------------------------- */
  /*  Getters for HUD / GameScene                                      */
  /* ---------------------------------------------------------------- */

  get actNumber(): number {
    return this._actNumber;
  }

  get overtimeLevel(): number {
    return this._overtimeLevel;
  }

  get actTimeMs(): number {
    return this._actTimeMs;
  }

  get isActive(): boolean {
    return this.active && !this.miniBossStarted && !this.stoppedForFinal;
  }

  get phase(): ActPhaseId {
    if (this.miniBossStarted) return 'miniboss';
    if (this._actTimeMs < ACT_PHASE_BOUNDS.scoutEndMs) return 'scout';
    if (this._actTimeMs < ACT_PHASE_BOUNDS.meleeEndMs) return 'melee';
    return 'elite';
  }

  get phaseLabel(): string {
    return ACT_PHASE_LABEL[this.phase];
  }

  get actProgress(): number {
    return Math.max(0, Math.min(1, this._actTimeMs / ACT_DURATION_MS));
  }

  get phaseProgress(): number {
    const t = this._actTimeMs;
    const b = ACT_PHASE_BOUNDS;
    if (this.miniBossStarted) return Math.max(0, Math.min(1, (t - b.eliteEndMs) / (b.durationMs - b.eliteEndMs)));
    if (t < b.scoutEndMs) return Math.max(0, t / b.scoutEndMs);
    if (t < b.meleeEndMs) return (t - b.scoutEndMs) / (b.meleeEndMs - b.scoutEndMs);
    return Math.max(0, Math.min(1, (t - b.meleeEndMs) / (b.eliteEndMs - b.meleeEndMs)));
  }

  /** Overall stage progress (overtime acts stay pinned at 100%). */
  get progress(): number {
    if (this.bossRush) return 0;
    if (this._overtimeLevel > 0) return 1;
    const total = Math.max(1, this.guaranteedActs);
    return Math.max(0, Math.min(1, (this._actNumber - 1 + this.actProgress) / total));
  }

  get stageConfig(): StageConfig {
    return this.config;
  }

  /** Debug snapshot for F9 / QA. */
  debugInfo(): { act: number; overtime: number; timeMs: number; phase: ActPhaseId; pending: number; entries: number } {
    return {
      act: this._actNumber,
      overtime: this._overtimeLevel,
      timeMs: this._actTimeMs,
      phase: this.phase,
      pending: this.pending.length,
      entries: this.entries.length,
    };
  }
}
