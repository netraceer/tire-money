import { MAP, RB, YARD } from '../world/layout.js';
import { U } from '../gfx/globals.js';
import { clamp, damp, lerp, smooth, TAU } from '../util.js';

const BAKE = 512;
const COMBO_COL = m => m >= 8 ? '#ef4458' : m >= 6 ? '#e0418f' : m >= 4 ? '#a24bd8' : '#1b8bff';

export class Minimap {
  constructor(parent, world) {
    this.open = false;
    this.t = 0;
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'map';
    this.el.setAttribute('aria-label', 'Expand minimap');
    this.el.setAttribute('aria-expanded', 'false');
    this.cv = document.createElement('canvas');
    this.ctx = this.cv.getContext('2d');
    const ico = document.createElement('span');
    ico.className = 'map-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = '<svg class="exp" viewBox="0 0 16 16"><path d="M10 2h4v4M14 2L9.5 6.5M6 14H2v-4M2 14l4.5-4.5"/></svg><svg class="col" viewBox="0 0 16 16"><path d="M14 6h-4V2M10 6l4.5-4.5M2 10h4v4M6 10l-4.5 4.5"/></svg>';
    this.el.append(this.cv, ico);
    parent.append(this.el);

    this.el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.toggle();
      this.el.blur();
    });
    this.el.addEventListener('click', e => e.stopPropagation());

    this.baked = this.bake(world);
  }

  toggle(force) {
    this.open = force !== undefined ? !!force : !this.open;
    this.el.classList.toggle('open', this.open);
    if (this.el.parentElement) this.el.parentElement.classList.toggle('map-open', this.open);
    this.el.setAttribute('aria-expanded', String(this.open));
    this.el.setAttribute('aria-label', this.open ? 'Collapse minimap' : 'Expand minimap');
  }

  bake(world) {
    const F = world.F, S = BAKE, st = MAP.n / S;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S), d = img.data;

    for (let py = 0; py < S; py++) {
      const row = (py * st | 0) * MAP.n;
      for (let px = 0; px < S; px++) {
        const q = row + (px * st | 0), r = F.road[q], l = F.land[q], o = (px + py * S) * 4;
        if (l > 2.4) continue;
        if (l > 0) { // shoreline foam
          d[o] = 246; d[o + 1] = 238; d[o + 2] = 222; d[o + 3] = Math.round((1 - l / 2.4) * 180);
          continue;
        }
        if (l > -1.3) { // coastline ink
          d[o] = 23; d[o + 1] = 19; d[o + 2] = 31; d[o + 3] = 255;
        } else if (r < -0.95) { // drivable asphalt
          d[o] = 70; d[o + 1] = 66; d[o + 2] = 84; d[o + 3] = 255;
        } else if (r < 0.75) { // kerb ink
          d[o] = 23; d[o + 1] = 19; d[o + 2] = 31; d[o + 3] = 255;
        } else if (r < 5.0) { // raised pavement
          d[o] = 207; d[o + 1] = 199; d[o + 2] = 188; d[o + 3] = 255;
        } else { // grass
          d[o] = 143; d[o + 1] = 174; d[o + 2] = 82; d[o + 3] = 255;
        }
      }
    }
    g.putImageData(img, 0, 0);

    const ws = S / MAP.s;
    const wx = x => (x - MAP.x) * ws;
    const wz = z => (z - MAP.z) * ws;

    // Buildings, landmarks, and yard containers
    g.strokeStyle = 'rgba(23,19,31,.75)';
    g.lineWidth = 1.1;
    for (const b of world.boxes || []) {
      if (b.h < 2.5 || b.hw < 1.1 || b.hd < 1.1) continue;
      const box = Math.min(b.hw, b.hd) < 2;
      g.fillStyle = box ? '#c96d4b' : '#e7dfd3';
      g.save();
      g.translate(wx(b.x), wz(b.z));
      g.transform(b.c, -b.s, b.s, b.c, 0, 0);
      const w = b.hw * 2 * ws, h = b.hd * 2 * ws;
      g.fillRect(-w / 2, -h / 2, w, h);
      g.strokeRect(-w / 2, -h / 2, w, h);
      g.restore();
    }

    // Roundabout island accents matching each landmark
    const rbCols = [['#b4567a', '#dcd4ca'], ['#f29ab6', '#f7b8cb'], ['#d98b3f', '#8fae52']];
    RB.forEach((c, i) => {
      const cx = wx(c.x), cz = wz(c.z);
      g.beginPath();
      g.arc(cx, cz, Math.max(2, (c.ri - .6) * ws), 0, TAU);
      g.fillStyle = rbCols[i][0];
      g.fill();
      g.strokeStyle = '#17131f';
      g.lineWidth = 1.4;
      g.stroke();
      g.beginPath();
      g.arc(cx, cz, Math.max(1.5, (c.ri - 3.4) * ws), 0, TAU);
      g.fillStyle = rbCols[i][1];
      g.fill();
    });

    // Skid pad rings in the container yard
    g.strokeStyle = 'rgba(243,237,225,.42)';
    g.lineWidth = 1.4;
    for (const rad of [17, 9]) {
      g.beginPath();
      g.arc(wx(YARD.x - 2), wz(YARD.z + 6), rad * ws, 0, TAU);
      g.stroke();
    }

    return cv;
  }

  update(dt, phys, camYaw, score) {
    const css = this.el.clientWidth;
    if (css < 4) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const size = Math.max(2, Math.round(css * dpr));
    if (this.cv.width !== size || this.cv.height !== size) {
      this.cv.width = this.cv.height = size;
    }

    this.t = damp(this.t, this.open ? 1 : 0, 10, dt);
    const t = this.t, g = this.ctx, half = size * .5;

    // Live water colour from the active mood
    const w = U.uWaterA.value;
    const wr = Math.round(clamp(w.x) * 255), wg = Math.round(clamp(w.y) * 255), wb = Math.round(clamp(w.z) * 255);

    g.save();
    g.beginPath();
    g.arc(half, half, half, 0, TAU);
    g.clip();

    g.fillStyle = `rgb(${wr},${wg},${wb})`;
    g.fillRect(0, 0, size, size);

    // Zoom smoothly between local radar (165 m across) and full island (345 m across)
    const cx = lerp(phys.x, 0, t);
    const cz = lerp(phys.z, 0, t);
    const span = lerp(165, 345, t);
    const pxPerM = size / span;

    g.save();
    g.translate(half, half);
    g.rotate(camYaw);
    g.scale(pxPerM, pxPerM);
    g.translate(-cx, -cz);
    g.drawImage(this.baked, MAP.x, MAP.z, MAP.s, MAP.s);
    g.restore();

    // Gentle tint at dusk/night so the map matches the sky mood
    const night = U.uNight.value;
    if (night > .02) {
      g.fillStyle = `rgba(16,22,56,${(night * .32).toFixed(3)})`;
      g.fillRect(0, 0, size, size);
    }

    const sc = Math.cos(camYaw), ss = Math.sin(camYaw);

    // Subtle landmark label when expanded
    if (t > .35) {
      const a = smooth(.35, .9, t);
      const ydx = YARD.x - 2 - cx, ydz = YARD.z + 6 - cz;
      const yx = half + (ydx * sc - ydz * ss) * pxPerM;
      const yy = half + (ydx * ss + ydz * sc) * pxPerM;
      g.save();
      g.globalAlpha = a * .92;
      g.font = `italic 800 ${Math.round(10 * dpr)}px "Archivo Variable","Helvetica Neue",Arial,sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3 * dpr;
      g.strokeStyle = '#17131f';
      g.fillStyle = '#fffdf8';
      g.strokeText('YARD', yx, yy);
      g.fillText('YARD', yx, yy);
      g.restore();
    }

    // Car marker (matches screen-aligned heading, tints with drift combo)
    const dx = phys.x - cx, dz = phys.z - cz;
    const mx = half + (dx * sc - dz * ss) * pxPerM;
    const my = half + (dx * ss + dz * sc) * pxPerM;
    const r = clamp(size * .058, 6 * dpr, 10.5 * dpr);

    g.save();
    g.translate(mx, my);
    g.rotate(Math.PI - (phys.yaw - camYaw));
    g.beginPath();
    g.moveTo(0, -r * 1.15);
    g.lineTo(r * .82, r * .85);
    g.lineTo(0, r * .42);
    g.lineTo(-r * .82, r * .85);
    g.closePath();
    g.lineJoin = 'round';
    g.strokeStyle = '#17131f';
    g.lineWidth = 3.2 * dpr;
    g.stroke();
    g.strokeStyle = '#fffdf8';
    g.lineWidth = 1.6 * dpr;
    g.stroke();
    g.fillStyle = score && score.on ? COMBO_COL(score.mult) : '#ef4458';
    g.fill();
    g.restore();

    // Rim compass "N" pip so orbiting the camera stays legible (fades near bottom expand icon)
    const nr = half - 10 * dpr;
    const nx = half + ss * nr, ny = half - sc * nr;
    const icoDist = Math.hypot(nx - half, ny - (size - 16 * dpr));
    const nAlpha = smooth(10 * dpr, 22 * dpr, icoDist);
    if (nAlpha > .05) {
      g.save();
      g.globalAlpha = nAlpha;
      g.font = `800 ${Math.round(9 * dpr)}px -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 2.6 * dpr;
      g.strokeStyle = '#17131f';
      g.fillStyle = '#fffdf8';
      g.strokeText('N', nx, ny);
      g.fillText('N', nx, ny);
      g.restore();
    }

    // Subtle inner rim vignette
    const grad = g.createRadialGradient(half, half, half * .72, half, half, half);
    grad.addColorStop(0, 'rgba(23,19,31,0)');
    grad.addColorStop(1, 'rgba(23,19,31,.28)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);

    g.restore();
  }
}
