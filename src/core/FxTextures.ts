import Phaser from 'phaser';
import { tex, type Ctx } from './Art';
import { seeded } from './SurfaceFinish';

const TAU = Math.PI * 2;

/**
 * Six procedural war-VFX textures. No external assets.
 * Material roles are deliberately separated:
 *   ADD    → fx_spark, fx_ring, fx_muzzle (and tinted fx_smoke as fireball core)
 *   NORMAL → fx_smoke (black smoke), fx_debris (metal shards), fx_scorch (ground crater)
 */
export function ensureFxTextures(scene: Phaser.Scene): void {
  /* 1. fx_spark — sharp needle streak for directional hit spray & explosion streaks */
  tex(scene, 'fx_spark', 56, 10, (c) => {
    const g = c.createLinearGradient(2, 0, 54, 0);
    g.addColorStop(0, 'rgba(255,110,36,0)');
    g.addColorStop(0.28, 'rgba(255,140,42,0.55)');
    g.addColorStop(0.68, 'rgba(255,232,140,0.95)');
    g.addColorStop(0.92, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(2, 5);
    c.lineTo(22, 3.1);
    c.lineTo(46, 2.1);
    c.lineTo(54, 5);
    c.lineTo(46, 7.9);
    c.lineTo(22, 6.9);
    c.closePath();
    c.fill();
    // razor white core
    c.fillStyle = 'rgba(255,255,255,0.96)';
    c.beginPath();
    c.moveTo(20, 5);
    c.lineTo(49, 4.15);
    c.lineTo(53, 5);
    c.lineTo(49, 5.85);
    c.closePath();
    c.fill();
  });

  /* 2. fx_smoke — irregular multi-lobe rolling cloud (grayscale so tint works for both smoke and fireball) */
  tex(scene, 'fx_smoke', 84, 84, (c) => {
    const r = seeded(4401);
    const lobes: [number, number, number, number][] = [
      [42, 42, 24, 0.92],
      [28, 34, 17, 0.8],
      [55, 32, 16, 0.78],
      [32, 55, 18, 0.82],
      [56, 54, 17, 0.76],
      [42, 24, 13, 0.7],
      [21, 46, 12, 0.68],
      [64, 44, 12, 0.66],
      [46, 63, 12, 0.64],
    ];
    for (const [x, y, rad, a] of lobes) {
      const g = c.createRadialGradient(x - rad * 0.2, y - rad * 0.2, rad * 0.08, x, y, rad);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.46, `rgba(232,232,232,${a * 0.78})`);
      g.addColorStop(0.78, `rgba(176,176,176,${a * 0.4})`);
      g.addColorStop(1, 'rgba(120,120,120,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, rad, 0, TAU);
      c.fill();
    }
    // turbulent dark voids break up the silhouette and add heavy rolling depth
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 6; i++) {
      const x = 24 + r() * 36;
      const y = 24 + r() * 36;
      const rad = 4 + r() * 7;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(0,0,0,0.34)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, rad, 0, TAU);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  });

  /* 3. fx_ring — crisp expanding shockwave ring with sharp leading edge */
  tex(scene, 'fx_ring', 128, 128, (c) => {
    const cx = 64;
    const cy = 64;
    c.save();
    c.strokeStyle = 'rgba(255,210,130,0.22)';
    c.lineWidth = 9;
    c.beginPath();
    c.arc(cx, cy, 46, 0, TAU);
    c.stroke();
    c.strokeStyle = 'rgba(255,246,220,0.96)';
    c.lineWidth = 2.6;
    c.beginPath();
    c.arc(cx, cy, 46, 0, TAU);
    c.stroke();
    c.strokeStyle = 'rgba(255,170,80,0.7)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(cx, cy, 41, 0, TAU);
    c.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.18;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46);
      c.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
      c.strokeStyle = 'rgba(255,240,200,0.75)';
      c.lineWidth = 1.8;
      c.stroke();
    }
    c.restore();
  });

  /* 4. fx_debris — sharp angular metallic armor shard (NORMAL blend) */
  tex(scene, 'fx_debris', 26, 26, (c) => {
    const g = c.createLinearGradient(3, 3, 23, 23);
    g.addColorStop(0, '#dfe7f0');
    g.addColorStop(0.4, '#8b98ac');
    g.addColorStop(0.78, '#465267');
    g.addColorStop(1, '#202838');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(3, 11);
    c.lineTo(12, 2);
    c.lineTo(23, 7);
    c.lineTo(19, 20);
    c.lineTo(8, 23);
    c.closePath();
    c.fill();
    // beveled light edge and rivet notch
    c.strokeStyle = 'rgba(255,255,255,0.62)';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(3, 11);
    c.lineTo(12, 2);
    c.lineTo(23, 7);
    c.stroke();
    c.fillStyle = 'rgba(8,12,22,0.65)';
    c.beginPath();
    c.arc(12, 12, 2, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 0.8;
    c.beginPath();
    c.moveTo(6, 14);
    c.lineTo(18, 9);
    c.stroke();
  });

  /* 5. fx_muzzle — sharp cross star + forward cone flare (ADD blend) */
  tex(scene, 'fx_muzzle', 72, 72, (c) => {
    const cx = 36;
    const cy = 36;
    // forward cone needle (points up / -Y)
    const cone = c.createLinearGradient(cx, 3, cx, cy + 12);
    cone.addColorStop(0, 'rgba(255,150,40,0)');
    cone.addColorStop(0.35, 'rgba(255,196,80,0.8)');
    cone.addColorStop(0.8, 'rgba(255,255,235,0.98)');
    cone.addColorStop(1, 'rgba(255,255,255,0.6)');
    c.fillStyle = cone;
    c.beginPath();
    c.moveTo(cx, 3);
    c.lineTo(cx + 9, cy - 4);
    c.lineTo(cx + 4, cy + 10);
    c.lineTo(cx - 4, cy + 10);
    c.lineTo(cx - 9, cy - 4);
    c.closePath();
    c.fill();
    // sharp cross spikes
    c.fillStyle = 'rgba(255,236,170,0.9)';
    c.beginPath();
    c.moveTo(cx, 10);
    c.lineTo(cx + 3, cy - 2);
    c.lineTo(cx + 30, cy);
    c.lineTo(cx + 3, cy + 2);
    c.lineTo(cx, cy + 18);
    c.lineTo(cx - 3, cy + 2);
    c.lineTo(cx - 30, cy);
    c.lineTo(cx - 3, cy - 2);
    c.closePath();
    c.fill();
    // diagonal needles
    c.strokeStyle = 'rgba(255,190,90,0.72)';
    c.lineWidth = 1.8;
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as [number, number][]) {
      c.beginPath();
      c.moveTo(cx + dx * 4, cy + dy * 4);
      c.lineTo(cx + dx * 17, cy + dy * 17);
      c.stroke();
    }
    // white hot center
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(cx, cy - 11);
    c.lineTo(cx + 6, cy);
    c.lineTo(cx, cy + 11);
    c.lineTo(cx - 6, cy);
    c.closePath();
    c.fill();
  });

  /* 6. fx_scorch — charred center + radial soot cracks (NORMAL blend, ground decal) */
  tex(scene, 'fx_scorch', 112, 112, (c) => {
    const cx = 56;
    const cy = 56;
    const r = seeded(4406);
    const core = c.createRadialGradient(cx, cy, 2, cx, cy, 52);
    core.addColorStop(0, 'rgba(3,2,3,0.94)');
    core.addColorStop(0.24, 'rgba(11,7,7,0.84)');
    core.addColorStop(0.52, 'rgba(24,15,12,0.46)');
    core.addColorStop(0.8, 'rgba(34,24,20,0.16)');
    core.addColorStop(1, 'rgba(34,24,20,0)');
    c.fillStyle = core;
    c.beginPath();
    c.arc(cx, cy, 52, 0, TAU);
    c.fill();
    // irregular soot blotches
    for (let i = 0; i < 14; i++) {
      const a = r() * TAU;
      const d = 10 + r() * 34;
      const rad = 4 + r() * 9;
      c.fillStyle = `rgba(8,5,5,${0.12 + r() * 0.26})`;
      c.beginPath();
      c.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.78, rad, rad * 0.7, a, 0, TAU);
      c.fill();
    }
    // radial charred cracks
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + (r() - 0.5) * 0.28;
      let x = cx + Math.cos(a) * 6;
      let y = cy + Math.sin(a) * 6;
      c.strokeStyle = 'rgba(2,1,2,0.8)';
      c.lineWidth = 2.2 - r() * 0.9;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        const ang = a + (r() - 0.5) * 0.45;
        const len = 9 + r() * 10;
        x += Math.cos(ang) * len;
        y += Math.sin(ang) * len;
        c.lineTo(x, y);
      }
      c.stroke();
      // hairline ash highlight beside crack
      c.strokeStyle = 'rgba(210,160,110,0.18)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * 9 + 1, cy + Math.sin(a) * 9 + 1);
      c.lineTo(x + 1, y + 1);
      c.stroke();
    }
    // scorched rim ring
    c.strokeStyle = 'rgba(20,12,10,0.34)';
    c.lineWidth = 2.4;
    c.beginPath();
    c.ellipse(cx, cy, 34, 27, 0.1, 0, TAU);
    c.stroke();
  });

  /* 7. fx_tier_v — wing-hugging luminous V chevron for T2 / T3 / EVO hulls.
   *    Pure white alpha (tinted at runtime by the stage accent); no ring, no frame. */
  tex(scene, 'fx_tier_v', 72, 26, (c) => {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // soft halo pass
    c.strokeStyle = 'rgba(255,255,255,0.26)';
    c.lineWidth = 5.2;
    c.beginPath();
    c.moveTo(5, 5);
    c.lineTo(36, 20);
    c.lineTo(67, 5);
    c.stroke();
    // crisp core chevron
    c.strokeStyle = 'rgba(255,255,255,0.96)';
    c.lineWidth = 1.9;
    c.beginPath();
    c.moveTo(5, 5);
    c.lineTo(36, 20);
    c.lineTo(67, 5);
    c.stroke();
    // inner echo (lighter)
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(21, 7.5);
    c.lineTo(36, 15.5);
    c.lineTo(51, 7.5);
    c.stroke();
    // wingtip beads + apex core
    c.fillStyle = 'rgba(255,255,255,0.95)';
    for (const [x, y, r] of [[5, 5, 1.6], [67, 5, 1.6], [36, 20, 1.9]] as [number, number, number][]) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
  });

  /* 8. fx_entry_arc — hair-thin nose bow-shock crescent for the arena-entry
   *    armour state (soft translucent flow film, never a box). */
  tex(scene, 'fx_entry_arc', 52, 22, (c) => {
    const grad = c.createLinearGradient(2, 0, 50, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.26, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(0.74, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    c.strokeStyle = grad;
    c.lineCap = 'round';
    // halo
    c.globalAlpha = 0.3;
    c.lineWidth = 4.4;
    c.beginPath();
    c.arc(26, 62, 50, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    c.stroke();
    // crisp film
    c.globalAlpha = 0.95;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(26, 62, 50, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    c.stroke();
    c.globalAlpha = 1;
  });

  /* 9. fx_entry_veil — soft additive fade-in veil behind a hull entering the
   *    arena (radial only; transparent at the bounding box corners). */
  tex(scene, 'fx_entry_veil', 72, 72, (c) => {
    const g = c.createRadialGradient(36, 36, 4, 36, 36, 35);
    g.addColorStop(0, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(36, 36, 35, 0, TAU);
    c.fill();
  });
}
