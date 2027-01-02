import { STORAGE_KEY } from '../constants';

export type GameMode = 'campaign' | 'bossRush' | 'endless';

export interface SaveData {
  highScores: Record<GameMode, number>;
  /** Highest main-campaign stage index (0-14, 15 stages) selectable on the title screen. */
  unlockedStage: number;
  campaignCleared: boolean;
  bossRushCleared: boolean;
  exUnlocked: boolean;
  exCleared: boolean;
  bestCombo: number;
  totalRuns: number;
}

const DEFAULT_SAVE: SaveData = {
  highScores: { campaign: 0, bossRush: 0, endless: 0 },
  unlockedStage: 0,
  campaignCleared: false,
  bossRushCleared: false,
  exUnlocked: false,
  exCleared: false,
  bestCombo: 0,
  totalRuns: 0,
};

class StorageManager {
  data: SaveData = { ...DEFAULT_SAVE, highScores: { ...DEFAULT_SAVE.highScores } };

  constructor() {
    this.load();
  }

  load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      this.data = {
        ...DEFAULT_SAVE,
        ...parsed,
        highScores: { ...DEFAULT_SAVE.highScores, ...(parsed.highScores ?? {}) },
      };
      this.data.unlockedStage = Math.max(0, Math.min(14, Number(this.data.unlockedStage) || 0));
    } catch {
      this.data = { ...DEFAULT_SAVE, highScores: { ...DEFAULT_SAVE.highScores } };
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      /* storage may be unavailable in private mode */
    }
  }

  reset(): void {
    this.data = { ...DEFAULT_SAVE, highScores: { ...DEFAULT_SAVE.highScores } };
    this.save();
  }

  markSecretUnlocked(): void {
    if (!this.data.exUnlocked) {
      this.data.exUnlocked = true;
      this.save();
    }
  }

  unlockStage(index: number): void {
    const next = Math.max(this.data.unlockedStage, Math.min(14, index));
    if (next !== this.data.unlockedStage) {
      this.data.unlockedStage = next;
      this.save();
    }
  }

  markCleared(flag: 'campaignCleared' | 'bossRushCleared' | 'exCleared'): void {
    if (!this.data[flag]) {
      this.data[flag] = true;
      this.save();
    }
  }

  /** Returns true when the score beats the stored mode record. */
  recordScore(mode: GameMode, score: number, combo: number): boolean {
    const prev = this.data.highScores[mode] ?? 0;
    const isRecord = score > prev;
    if (isRecord) this.data.highScores[mode] = score;
    this.data.bestCombo = Math.max(this.data.bestCombo, combo);
    this.data.totalRuns += 1;
    this.save();
    return isRecord;
  }

  best(mode: GameMode): number {
    return this.data.highScores[mode] ?? 0;
  }
}

export const storage = new StorageManager();
