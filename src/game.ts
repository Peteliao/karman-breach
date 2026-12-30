import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from './constants';
import { syncPhysicsDebug } from './core/PhysicsLifecycle';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { TitleScene } from './scenes/TitleScene';
import { GameScene } from './scenes/GameScene';
import { HUDScene } from './scenes/HUDScene';

let game: Phaser.Game | null = null;
let suspended = false;
let pausedKeys: string[] = [];
let bootedAt = 0;
let monitorTimer: number | null = null;

/** Lazy-boot the Phaser game when the player enters from the landing page. */
export function bootGame(): Phaser.Game {
  if (game) {
    resumeGame();
    return game;
  }

  const params = new URLSearchParams(window.location.search);
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent: 'game-container',
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: '#050814',
    banner: false,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
    },
    render: {
      antialias: true,
      roundPixels: false,
    },
    fps: {
      target: 60,
      min: 30,
    },
    input: {
      activePointers: 4,
    },
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 0 },
        debug: false,
      },
    },
    scene: [BootScene, PreloadScene, TitleScene, GameScene, HUDScene],
  };

  game = new Phaser.Game(config);
  bootedAt = Date.now();

  // Expose the game instance only when ?debug is present, for automated QA and console inspection.
  if (params.has('debug')) {
    (window as unknown as { __karmanGame?: Phaser.Game }).__karmanGame = game;
  }

  // Disable browser context menu on the canvas so right-click never interrupts play,
  // and bind F9 to toggle the Arcade Physics debug overlay at runtime.
  game.events.once(Phaser.Core.Events.READY, () => {
    const g = game;
    if (!g) return;
    g.canvas?.addEventListener('contextmenu', (event) => event.preventDefault());

    let physicsDebugOn = false;
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'F9') return;
      event.preventDefault();
      physicsDebugOn = !physicsDebugOn;
      for (const scene of g.scene.getScenes()) {
        const world = (scene as Phaser.Scene & { physics?: Phaser.Physics.Arcade.ArcadePhysics }).physics?.world;
        if (!world) continue;
        if (physicsDebugOn && !world.debugGraphic) world.createDebugGraphic();
        world.drawDebug = physicsDebugOn;
        if (world.debugGraphic) world.debugGraphic.setVisible(physicsDebugOn);
        syncPhysicsDebug(world, physicsDebugOn);
      }
    });

    startBackButtonMonitor();
  });

  return game;
}

/** Freeze the game loop while the official website is displayed. */
export function suspendGame(): void {
  if (!game || suspended) return;
  suspended = true;
  pausedKeys = game.scene.getScenes(true).map((scene) => scene.sys.settings.key);
  for (const key of pausedKeys) game.scene.pause(key);
  try {
    game.loop.sleep();
  } catch {
    // ignore if loop is not yet ready
  }
}

/** Wake the game loop and restore scenes when returning to play. */
export function resumeGame(): void {
  if (!game || !suspended) return;
  suspended = false;
  try {
    game.loop.wake();
  } catch {
    // ignore
  }
  for (const key of pausedKeys) game.scene.resume(key);
  pausedKeys = [];
}

/**
 * Show the "back to site" pill only on the title screen, when paused,
 * or briefly after boot — never over active gameplay controls.
 */
function startBackButtonMonitor(): void {
  if (monitorTimer !== null) return;
  const button = document.getElementById('site-back');
  if (!button) return;
  monitorTimer = window.setInterval(() => {
    const g = game;
    if (!g) return;
    const show =
      !suspended &&
      (g.scene.isActive('TitleScene') ||
        g.scene.isPaused('GameScene') ||
        Date.now() - bootedAt < 2500);
    button.classList.toggle('is-visible', show);
  }, 300);
}
