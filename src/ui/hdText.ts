import Phaser from 'phaser';

/**
 * Crisp DOM text mirror for Phaser canvas Text objects.
 *
 * The game canvas is authored at 540 logical px wide and CSS-upscaled on
 * DPR=2/3 phones, so even `resolution: 2~3` canvas Text gets softened by an
 * extra raster→upscale pass. This mirror keeps every Text object's real
 * Phaser state (value, color, visibility, tweens, hit zones) untouched, hides
 * only its WebGL draw call during PRE_RENDER..POST_RENDER, and paints the same
 * string as vector DOM text at the exact world transform × container scale.
 *
 * Result: title screen, HUD, banners and floating text stay razor-sharp on any
 * DPR while all gameplay input still goes through the canvas.
 */
interface MirrorEntry {
  node: HTMLSpanElement;
  sig: string;
}

const ROOT_ID = 'kb-hd-text';

function collectTexts(list: Phaser.GameObjects.GameObject[], out: Phaser.GameObjects.Text[]): void {
  for (const obj of list) {
    if (obj instanceof Phaser.GameObjects.Text) {
      out.push(obj);
    } else if (obj instanceof Phaser.GameObjects.Container) {
      collectTexts(obj.list, out);
    }
  }
}

function cssStroke(color: string, thickness: number): string {
  if (!color || thickness <= 0) return '';
  const parts: string[] = [];
  // Approximate Phaser's canvas outline with a compact 8-direction halo.
  const d = Math.max(0.6, Math.min(3, thickness * 0.7));
  const dirs = [[-d, 0], [d, 0], [0, -d], [0, d], [-d, -d], [d, -d], [-d, d], [d, d]];
  for (const [x, y] of dirs) parts.push(`${x.toFixed(1)}px ${y.toFixed(1)}px 0 ${color}`);
  return parts.join(', ');
}

function parseFontSize(v: string | number | undefined): number {
  if (typeof v === 'number') return v;
  return Number.parseFloat(v ?? '12') || 12;
}

export class HdTextMirror {
  private root: HTMLElement | null = null;
  private entries = new Map<Phaser.GameObjects.Text, MirrorEntry>();
  private restored = new Map<Phaser.GameObjects.Text, boolean>();
  private scene: Phaser.GameObjects.GameObject['scene'] | null = null;
  private scale = 1;
  private installed = false;
  private preHandler: (() => void) | null = null;
  private postHandler: (() => void) | null = null;
  /**
   * Canvas dialogs (opaque panel + dim backdrop drawn on the canvas) cannot
   * cover DOM-mirrored text, because the mirror layer always floats above the
   * canvas. While a dialog container is set here, ONLY texts inside it are
   * painted — everything behind the dialog is hidden, as the canvas dim/panel
   * intends.
   */
  private exclusiveRoot: Phaser.GameObjects.Container | null = null;

  /** Restricts mirrored text to `root` (or clears the restriction with null). */
  setExclusiveRoot(root: Phaser.GameObjects.Container | null): void {
    this.exclusiveRoot = root;
  }

  mount(scene: Phaser.Scene): void {
    const host = document.getElementById('game-container');
    if (!host) return;
    this.destroy();
    this.exclusiveRoot = null;
    this.scene = scene;
    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-hidden', 'true');
    host.appendChild(root);
    this.root = root;
    this.updateScale();

    const pre = () => {
      this.updateScale();
      // Capture the intended visibility before suppressing the canvas draw.
      const texts: Phaser.GameObjects.Text[] = [];
      collectTexts(scene.children.list, texts);
      for (const t of texts) {
        this.restored.set(t, t.visible);
        if (t.visible) t.visible = false;
      }
      this.sync(texts);
    };
    const post = () => {
      for (const [t, visible] of this.restored) {
        if (t.scene) t.visible = visible;
      }
      this.restored.clear();
    };
    this.preHandler = pre;
    this.postHandler = post;
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, pre, this);
    scene.events.on(Phaser.Scenes.Events.RENDER, post, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy(), this);
    this.installed = true;
  }

  /** Keep the DOM scale in sync with the CSS-scaled canvas width. */
  updateScale(): void {
    const host = document.getElementById('game-container');
    if (!host || !this.root) return;
    const rect = host.getBoundingClientRect();
    this.scale = rect.width > 0 ? rect.width / 540 : 1;
    this.root.style.setProperty('--hd-scale', String(this.scale));
  }

  private sync(texts: Phaser.GameObjects.Text[]): void {
    if (!this.root) return;
    const seen = new Set<Phaser.GameObjects.Text>();
    const parentHidden = (t: Phaser.GameObjects.Text): boolean => {
      let p = t.parentContainer;
      while (p) {
        if (!p.visible || !p.active) return true;
        p = p.parentContainer;
      }
      return false;
    };

    const exclusive = this.exclusiveRoot && this.exclusiveRoot.scene ? this.exclusiveRoot : null;
    const insideExclusive = (t: Phaser.GameObjects.Text): boolean => {
      if (!exclusive) return true;
      let p: Phaser.GameObjects.Container | null | undefined = t.parentContainer;
      while (p) {
        if (p === exclusive) return true;
        p = p.parentContainer;
      }
      return false;
    };

    for (const t of texts) {
      seen.add(t);
      const wantVisible = (this.restored.get(t) ?? t.visible) && t.alpha > 0.008 && !parentHidden(t) && insideExclusive(t);
      const style = t.style;
      const m = t.getWorldTransformMatrix();
      const size = parseFontSize(style.fontSize);
      const color = typeof style.color === 'string' ? style.color : '#ffffff';
      const strokeColor = typeof style.stroke === 'string' ? style.stroke : '';
      const stroke = cssStroke(strokeColor, style.strokeThickness || 0);
      const textShadow = stroke;
      const letterSpacing = Number(t.letterSpacing) || 0;
      const lineSpacing = Number(t.lineSpacing) || 0;
      const sig = [
        t.text, color, wantVisible ? 1 : 0, Math.round(t.alpha * 50),
        size, style.fontFamily, style.fontStyle, letterSpacing, lineSpacing,
        textShadow, style.align, m.tx.toFixed(1), m.ty.toFixed(1),
        m.scaleX.toFixed(3), m.scaleY.toFixed(3), m.rotation.toFixed(3),
        t.originX, t.originY,
      ].join('|');

      let entry = this.entries.get(t);
      if (!entry) {
        const node = document.createElement('span');
        node.className = 'kb-hd-text';
        this.root.appendChild(node);
        entry = { node, sig: '' };
        this.entries.set(t, entry);
      }
      if (entry.sig === sig) continue;
      entry.sig = sig;
      const node = entry.node;
      if (!wantVisible) {
        node.style.display = 'none';
        continue;
      }
      node.style.display = 'block';
      node.textContent = t.text;
      node.style.left = `${(m.tx * this.scale).toFixed(2)}px`;
      node.style.top = `${(m.ty * this.scale).toFixed(2)}px`;
      node.style.fontSize = `${(size * this.scale).toFixed(2)}px`;
      node.style.fontFamily = style.fontFamily || 'sans-serif';
      node.style.fontWeight = /bold/i.test(style.fontStyle || '') ? '700' : '400';
      node.style.fontStyle = /italic/i.test(style.fontStyle || '') ? 'italic' : 'normal';
      node.style.color = color;
      node.style.opacity = String(Math.min(1, Math.max(0, t.alpha)));
      node.style.letterSpacing = `${(letterSpacing * this.scale).toFixed(2)}px`;
      node.style.lineHeight = lineSpacing ? `calc(1.25 + ${(lineSpacing * this.scale).toFixed(2)}px)` : '1.25';
      node.style.textAlign = style.align || 'left';
      node.style.textShadow = textShadow;
      node.style.transform = `translate(${(-t.originX * 100).toFixed(2)}%, ${(-t.originY * 100).toFixed(2)}%) rotate(${m.rotation.toFixed(4)}rad) scale(${m.scaleX.toFixed(4)}, ${m.scaleY.toFixed(4)})`;
    }

    // Remove DOM nodes for destroyed Text objects.
    for (const [t, entry] of this.entries) {
      if (!seen.has(t)) {
        entry.node.remove();
        this.entries.delete(t);
      }
    }
  }

  destroy(): void {
    if (this.scene && this.installed) {
      if (this.preHandler) this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this.preHandler, this);
      if (this.postHandler) this.scene.events.off(Phaser.Scenes.Events.RENDER, this.postHandler, this);
    }
    this.installed = false;
    this.scene = null;
    this.exclusiveRoot = null;
    this.preHandler = null;
    this.postHandler = null;
    this.restored.clear();
    for (const entry of this.entries.values()) entry.node.remove();
    this.entries.clear();
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
  }
}

/** Shared mirror instance (one canvas-backed scene visible at a time). */
export const hdTextMirror = new HdTextMirror();
