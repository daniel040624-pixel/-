// 한 프레임 합성: 영상(색보정·줌) → 인트로/아웃트로 카드 → 텍스트 → 자막 → 로고 → 진행바
// 모든 크기는 캔버스 크기에 비례하므로 미리보기(작게)와 내보내기(1080p)가 똑같이 보입니다.
import { itemAt, activeCaption } from './model.js';
import { drawTextBlock, fontStr } from './text.js';
import { clamp } from './util.js';

const easeOutBack = (x) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

export class Renderer {
  constructor() {
    this.small = document.createElement('canvas');
    this.logo = { src: '', img: null };
    this.onAsset = null; // 로고 로딩 끝나면 다시 그리기
  }

  ensureLogo(src) {
    if (src === this.logo.src) return;
    this.logo = { src, img: null };
    if (!src) return;
    const i = new Image();
    i.onload = () => {
      if (this.logo.src === src) {
        this.logo.img = i;
        this.onAsset?.();
      }
    };
    i.src = src;
  }

  draw(ctx, W, H, t, { project, brand, L, frameFor }) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = brand.canvas.background;
    ctx.fillRect(0, 0, W, H);
    this.ensureLogo(brand.logo.image);

    const u = Math.min(W, H) / 100;
    const total = L.length ? L[L.length - 1].t1 : 0;

    if (!L.length) {
      this.drawEmpty(ctx, W, H, u);
      ctx.restore();
      return;
    }

    const it = itemAt(L, t);
    const isCard = it && it.seg.type === 'card';
    if (it && it.seg.type === 'media') {
      const v = frameFor(it);
      if (v) this.drawVideo(ctx, W, H, v, it.seg, brand);
      this.drawGradeOverlays(ctx, W, H, brand);
    } else if (isCard) {
      this.drawCard(ctx, W, H, u, it.seg, brand, t - it.t0, project);
    }

    // 텍스트 오버레이 (후킹 타이틀 등)
    for (const o of project.overlays) {
      if (t >= o.start && t < o.end) this.drawOverlay(ctx, W, H, u, o, brand, t - o.start);
    }

    // 자막
    if (brand.captions.enabled && !isCard) {
      const ac = activeCaption(project, L, t);
      if (ac) this.drawCaption(ctx, W, H, u, ac.cap.text, brand, t - ac.t0);
    }

    // 로고 (카드에서 이미 크게 보여주면 생략)
    const cardShowsLogo = isCard && brand[it.seg.kind]?.showLogo;
    if (this.logo.img && !cardShowsLogo) this.drawLogo(ctx, W, H, brand);

    // 진행바
    if (brand.progress.enabled && total > 0) {
      const ph = Math.max(2, brand.progress.height * u);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      const y = brand.progress.position === 'top' ? 0 : H - ph;
      ctx.fillRect(0, y, W, ph);
      ctx.fillStyle = brand.progress.color;
      ctx.fillRect(0, y, W * clamp(t / total, 0, 1), ph);
    }
    ctx.restore();
  }

  drawEmpty(ctx, W, H, u) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = fontStr(700, 4.2 * u, 'Pretendard');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('영상을 넣으면', W / 2, H / 2 - 3 * u);
    ctx.fillText('브랜드 스타일로 자동 편집됩니다', W / 2, H / 2 + 3 * u);
  }

  coverRect(vw, vh, W, H, mode, zoom, panX, panY) {
    const base = mode === 'cover' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
    const s = base * (zoom || 1);
    const dw = vw * s;
    const dh = vh * s;
    return [
      (W - dw) / 2 - (panX || 0) * Math.max(0, dw - W) / 2,
      (H - dh) / 2 - (panY || 0) * Math.max(0, dh - H) / 2,
      dw,
      dh,
    ];
  }

  drawVideo(ctx, W, H, v, seg, brand) {
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh) return;
    const g = brand.grade;
    const filter = `brightness(${g.brightness}) contrast(${g.contrast}) saturate(${g.saturation})`;
    const fit = brand.canvas.fit;
    if (fit === 'blur') {
      // 작은 캔버스로 축소 후 확대 = 가벼운 블러 배경
      const sw = 36;
      const sh = Math.max(1, Math.round((sw * H) / W));
      this.small.width = sw;
      this.small.height = sh;
      const sc = this.small.getContext('2d');
      sc.drawImage(v, ...this.coverRect(vw, vh, sw, sh, 'cover', 1, 0, 0));
      ctx.filter = `${filter} brightness(0.55)`;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.small, 0, 0, W, H);
    }
    ctx.filter = filter;
    const mode = fit === 'cover' ? 'cover' : 'contain';
    ctx.drawImage(v, ...this.coverRect(vw, vh, W, H, mode, seg.zoom, seg.panX, seg.panY));
    ctx.filter = 'none';
  }

  drawGradeOverlays(ctx, W, H, brand) {
    const g = brand.grade;
    if (g.warmth) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.min(1, Math.abs(g.warmth));
      ctx.fillStyle = g.warmth > 0 ? '#ff9a3c' : '#3c8cff';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (g.vignette > 0) {
      const r = Math.hypot(W, H) / 2;
      const grad = ctx.createRadialGradient(W / 2, H / 2, r * 0.45, W / 2, H / 2, r);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${g.vignette})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
  }

  drawCard(ctx, W, H, u, seg, brand, local, project) {
    const cfg = brand[seg.kind] || brand.outro;
    ctx.fillStyle = cfg.bg;
    ctx.fillRect(0, 0, W, H);
    const a = easeOut(clamp(local / 0.35, 0, 1));
    const text = seg.text || cfg.text || (seg.kind === 'intro' ? project.hookText : '') || '';
    const hasLogo = cfg.showLogo && this.logo.img;
    ctx.save();
    ctx.globalAlpha = a;
    if (hasLogo) {
      const img = this.logo.img;
      const lw = Math.min(W * 0.36, H * 0.25 * (img.width / img.height));
      const lh = lw * (img.height / img.width);
      ctx.drawImage(img, (W - lw) / 2, H * (text ? 0.4 : 0.5) - lh / 2 + (1 - a) * 4 * u, lw, lh);
    }
    if (text) {
      ctx.translate(W / 2, H * (hasLogo ? 0.6 : 0.5) + (1 - a) * 3 * u);
      drawTextBlock(ctx, text, {
        family: brand.hook.font,
        weight: brand.hook.weight,
        px: brand.hook.size * u * 1.15,
        color: cfg.color,
        hl: brand.captions.highlight,
        strokeW: 0,
        maxW: W * 0.8,
      });
    }
    ctx.restore();
  }

  drawOverlay(ctx, W, H, u, o, brand, local) {
    ctx.save();
    if (o.kind === 'hook') {
      const hk = brand.hook;
      let dy = 0;
      let s = 1;
      if (hk.animation === 'slide') dy = (1 - easeOut(clamp(local / 0.35, 0, 1))) * -8 * u;
      if (hk.animation === 'pop') s = local < 0.18 ? 0.7 + 0.3 * easeOutBack(local / 0.18) : 1;
      ctx.globalAlpha = clamp(local / 0.2, 0, 1);
      ctx.translate(W / 2, ((o.y ?? hk.y) / 100) * H + dy);
      ctx.scale(s, s);
      drawTextBlock(ctx, o.text, {
        family: hk.font,
        weight: hk.weight,
        px: hk.size * u,
        color: hk.color,
        hl: hk.highlight,
        strokeW: 0,
        box: true,
        boxColor: hk.bg,
        boxAlpha: 1,
        maxW: W * 0.82,
        lineGap: 1.4,
      });
    } else {
      const c = brand.captions;
      ctx.globalAlpha = clamp(local / 0.2, 0, 1);
      ctx.translate(W / 2, ((o.y ?? 40) / 100) * H);
      drawTextBlock(ctx, o.text, this.captionStyle(c, u, W, o.size));
    }
    ctx.restore();
  }

  captionStyle(c, u, W, sizeOverride) {
    const px = (sizeOverride || c.size) * u;
    ctx2.font = fontStr(c.weight, px, c.font);
    const charW = ctx2.measureText('가').width || px;
    return {
      family: c.font,
      weight: c.weight,
      px,
      color: c.color,
      hl: c.highlight,
      strokeColor: c.strokeColor,
      strokeW: (px * c.strokeWidth) / 100,
      shadow: c.shadow,
      box: c.box,
      boxColor: c.boxColor,
      boxAlpha: c.boxOpacity,
      maxW: Math.min(W * 0.88, charW * (c.maxChars + 0.5)),
      maxLines: Math.max(c.maxLines, 1) + 1,
      keywords: String(c.keywords || '').split(',').map((s) => s.trim()).filter(Boolean),
    };
  }

  drawCaption(ctx, W, H, u, text, brand, age) {
    const c = brand.captions;
    ctx.save();
    let s = 1;
    let dy = 0;
    if (c.animation === 'pop') s = age < 0.14 ? 0.78 + 0.22 * easeOutBack(clamp(age / 0.14, 0, 1)) : 1;
    if (c.animation === 'fade') ctx.globalAlpha = clamp(age / 0.18, 0, 1);
    if (c.animation === 'rise') {
      const k = easeOut(clamp(age / 0.2, 0, 1));
      dy = (1 - k) * 3 * u;
      ctx.globalAlpha = k;
    }
    ctx.translate(W / 2, (c.y / 100) * H + dy);
    ctx.scale(s, s);
    drawTextBlock(ctx, text, this.captionStyle(c, u, W));
    ctx.restore();
  }

  drawLogo(ctx, W, H, brand) {
    const l = brand.logo;
    const img = this.logo.img;
    const lw = (W * l.size) / 100;
    const lh = lw * (img.height / img.width);
    const m = (Math.min(W, H) * l.margin) / 100;
    const progressPad = brand.progress.enabled ? (brand.progress.height * Math.min(W, H)) / 100 : 0;
    const x = l.position.includes('left') ? m : W - lw - m;
    const y = l.position.includes('top') ? m + (brand.progress.position === 'top' ? progressPad : 0) : H - lh - m - (brand.progress.position === 'bottom' ? progressPad : 0);
    ctx.globalAlpha = l.opacity;
    ctx.drawImage(img, x, y, lw, lh);
    ctx.globalAlpha = 1;
  }
}

// 글자 폭 측정용 보조 캔버스
const ctx2 = document.createElement('canvas').getContext('2d');
