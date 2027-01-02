import Phaser from 'phaser';
import { BASE_HEIGHT, FONT, GAME_HEIGHT, GAME_WIDTH, MONO, applyTextResolution } from '../constants';
import { generateBasics, generateBosses, generateEnemies, generateShips } from '../core/Art';
import { generateMiniBossArt } from '../core/BossArt';
import { ensureStageTextures, ensureTitleTextures } from '../core/BackgroundArt';
import { ensureCoreNormalMaps, ensureStageNormalMaps } from '../core/NormalMapGen';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { quality } from '../core/Quality';
import { audio } from '../systems/AudioManager';
import { t } from '../i18n';

function loadingTips(): string[] {
  return [
    t('preload.tip1'),
    t('preload.tip2'),
    t('preload.tip3'),
    t('preload.tip4'),
  ];
}

export class PreloadScene extends Phaser.Scene {
  private fill!: Phaser.GameObjects.Rectangle;
  private pctText!: Phaser.GameObjects.Text;
  private stepText!: Phaser.GameObjects.Text;
  private tipText!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'PreloadScene' });
  }

  create(): void {
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;

    this.add.rectangle(0, 0, W, H, 0x03050f).setOrigin(0, 0);
    // decorative gradient bands
    const g = this.add.graphics();
    g.fillStyle(0x0d1c42, 0.7);
    g.fillRect(0, 250, W, 2);
    g.fillStyle(0x5fe8ff, 0.18);
    g.fillRect(0, 250, W, 1);
    g.fillStyle(0x3b1f6e, 0.28);
    g.fillRect(0, 520, W, 220);
    for (let i = 0; i < 40; i++) {
      const x = (i * 197 + 53) % W;
      const y = (i * 331 + 47) % 480;
      g.fillStyle(i % 3 === 0 ? 0x7ee8ff : 0xffffff, 0.18 + (i % 4) * 0.12);
      g.fillCircle(x, y, i % 5 === 0 ? 1.8 : 0.9);
    }
    g.lineStyle(1, 0x5fe8ff, 0.2);
    g.strokeCircle(270, 360, 120);
    g.lineStyle(1, 0xa78bfa, 0.25);
    g.strokeCircle(270, 360, 142);

    const tips = loadingTips();
    const brand = this.add.text(270, 292, 'KARMAN BREACH', {
      fontFamily: MONO, fontSize: '15px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5);
    brand.setLetterSpacing(6);
    this.add.text(270, 348, t('preload.title'), {
      fontFamily: FONT, fontSize: '58px', fontStyle: 'bold', color: '#f2fbff', stroke: '#071330', strokeThickness: 8,
    }).setOrigin(0.5);
    this.add.text(270, 398, t('preload.tagline'), {
      fontFamily: FONT, fontSize: '14px', color: '#90a9c7',
    }).setOrigin(0.5);

    // progress bar
    this.add.rectangle(270, 570, 364, 10, 0x0b1428, 0.95).setOrigin(0.5).setStrokeStyle(1, 0x2b4a72, 0.9);
    this.fill = this.add.rectangle(90, 570, 360, 6, 0x5fe8ff, 1).setOrigin(0, 0.5);
    this.fill.setScale(0.001, 1);
    this.pctText = this.add.text(270, 594, '0%', {
      fontFamily: MONO, fontSize: '14px', fontStyle: 'bold', color: '#ffd76a',
    }).setOrigin(0.5);
    this.stepText = this.add.text(270, 536, 'INITIALIZING', {
      fontFamily: MONO, fontSize: '10px', color: '#6f8db0',
    }).setOrigin(0.5);
    this.stepText.setLetterSpacing(3);
    this.tipText = this.add.text(270, 634, tips[0], {
      fontFamily: FONT, fontSize: '12px', color: '#8aa2bd',
    }).setOrigin(0.5);
    this.add.text(270, H - 60, t('preload.footer'), {
      fontFamily: FONT, fontSize: '10px', color: '#536b8c',
    }).setOrigin(0.5);

    // Task #2: crisp text on high-DPR screens.
    applyTextResolution(this);

    // prepare audio state without starting playback: the first user gesture on Title unlocks it
    void audio;

    // Quality tier (URL override -> localStorage -> device inference).
    quality.init();
    // HD manifest probe: empty manifest / missing files stay silent and the
    // procedural art + generated normal maps are used as-is.
    void HdAssetLoader.init(this).then(() => {
      HdAssetLoader.prefetchCore(this);
      HdAssetLoader.prefetchStage(this, 'stage1_desert');
    });

    const tasks: { label: string; tip: string; run: () => void }[] = [
      { label: 'CORE / PARTICLES & BULLETS', tip: tips[2], run: () => generateBasics(this) },
      { label: 'HANGAR / PLAYER FIGHTER', tip: tips[0], run: () => generateShips(this) },
      { label: 'FACTORY / ENEMY UNITS', tip: tips[0], run: () => generateEnemies(this) },
      { label: 'THREAT / 15 BOSSES', tip: tips[0], run: () => generateBosses(this) },
      { label: 'VANGUARDS / 15 MINI-BOSSES', tip: tips[0], run: () => generateMiniBossArt(this) },
      // Sobel luminance -> tangent-space normal maps for every core sprite.
      { label: 'RELIEF / NORMAL MAPS', tip: tips[0], run: () => ensureCoreNormalMaps(this) },
      { label: 'ORBIT / TITLE SCENE', tip: tips[1], run: () => ensureTitleTextures(this) },
      {
        label: 'DESERT / STAGE 01',
        tip: tips[1],
        run: () => {
          ensureStageTextures(this, 'stage1_desert');
          ensureStageNormalMaps(this, 'stage1_desert');
        },
      },
    ];

    let index = 0;
    const total = tasks.length + 1;
    const runNext = () => {
      if (index >= tasks.length) {
        this.fill.setScale(1, 1);
        this.pctText.setText('100%');
        this.stepText.setText('READY');
        this.tipText.setText(t('preload.ready'));
        this.time.delayedCall(260, () => {
          this.cameras.main.fadeOut(260, 3, 5, 15);
          this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            this.scene.start('TitleScene');
          });
        });
        return;
      }
      const task = tasks[index];
      this.stepText.setText(task.label);
      this.tipText.setText(task.tip);
      this.pctText.setText(`${Math.round((index / total) * 100)}%`);
      this.fill.setScale(Math.max(0.001, index / total), 1);
      this.time.delayedCall(40, () => {
        task.run();
        index += 1;
        runNext();
      });
    };
    this.time.delayedCall(120, runNext);
  }
}
