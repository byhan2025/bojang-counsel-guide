/* 보장분석 상담 가이드 — PDF 엔진 (v3)
   브라우저 Canvas에 A4(595×842pt) 레이아웃을 시스템 한글 폰트로 직접 그린 뒤,
   각 페이지를 JPEG로 만들어 순수 JS로 PDF 바이너리를 조립합니다.
   · 외부 라이브러리 0개 → 단일 HTML·PWA·오프라인에서 100% 동작
   · 한글은 브라우저가 그리므로 폰트 임베딩 없이도 깨지지 않습니다 */
(function (root) {
  'use strict';

  const W = 595.28, H = 841.89;          // A4 pt
  const DENS = 2.0833;                    // 150dpi
  const PXW = Math.round(W * DENS);       // 1240
  const PXH = Math.round(H * DENS);       // 1754
  const FONT = '"Apple SD Gothic Neo","Pretendard","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Segoe UI",sans-serif';

  /* 색 계산 — 테마 파생 팔레트(v5.5)를 만들 때 씁니다 */
  function hex2rgb(h) {
    const s = String(h == null ? '' : h).replace('#', '').trim();
    const n = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
    const v = parseInt(n, 16);
    if (!isFinite(v)) return [0, 0, 0];
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgb2hex(r, g, b) {
    return '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function mix(a, b, t) {
    const A = hex2rgb(a), B = hex2rgb(b), k = Math.max(0, Math.min(1, t == null ? 0.5 : t));
    return rgb2hex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
  }

  /* v5.2 중립 기본 — Classic Navy. 화이트라벨 테마에 맞춰 syncPalette()가 다시 맞춥니다.
     v5.5: 히어로(진한 블록)·틴트(옅은 배경)까지 테마 파생 토큰으로 통일했습니다. */
  const C = {
    navy: '#16293E', navy2: '#24476B', blue: '#3A6EA5', blue2: '#3A6EA5', sky: '#EAF1F8', sky2: '#F5F8FB',
    ink: '#15263C', ink2: '#3C536F', muted: '#74879F', line: '#E2E8F1', line2: '#EEF2F8',
    red: '#B3261E', redSoft: '#FDECEA', mint: '#0E9C86', mintSoft: '#E6F6F2',
    orange: '#C07A2C', orangeSoft: '#FDF2E3', gray: '#8B93A1', graySoft: '#F1F4F8',
    gold: '#B8912F', white: '#FFFFFF', rose: '#3A6EA5', roseDeep: '#2B5580', wine: '#16293E', blush: '#EAF1F8', cream: '#F5F8FB',
    hero: '#16293E', heroInk: '#9CC3E6', heroInk2: '#C4D8EA', heroTrack: '#24476B',
    heroOk: '#8FF0DC', heroGold: '#E8CE93', heroWarn: '#FFB4AC',
    tint: '#EAF1F8', tint2: '#F5F8FB', tintLine: '#D5E2EF',
    short: '#E05B52', mintInk: '#0B6B5D', mintLine: '#CFEBE3', orangeLine: '#F3E4C6'
  };

  /* 선택된 브랜드 테마의 색을 PDF 팔레트에 반영 — 기본은 네이비 */
  function syncPalette() {
    const B = (root.BojangBrand && root.BojangBrand.get) ? root.BojangBrand.get() : null;
    const T = (B && root.BojangBrand.themes) ? root.BojangBrand.themes[B.theme] : null;
    if (!T) return;
    C.navy = T.wine; C.navy2 = T.deep; C.blue = T.accent; C.blue2 = T.accent;
    C.rose = T.accent; C.roseDeep = T.deep; C.wine = T.wine; C.blush = T.blush;
    C.sky = T.blush; C.sky2 = T.bg; C.cream = T.bg;
    /* 진한 블록·옅은 배경·경계선까지 테마에서 파생 — PDF 전체 색감 통일 */
    C.hero = T.wine;
    C.heroInk = T.titleAccent || mix('#FFFFFF', T.accent, 0.45);
    C.heroInk2 = T.mark || mix('#FFFFFF', T.accent, 0.3);
    C.heroTrack = mix(T.wine, T.accent, 0.42);
    C.tint = T.blush;
    C.tint2 = T.bg;
    C.tintLine = mix(T.blush, T.accent, 0.26);
    C.heroOk = mix('#FFFFFF', C.mint, 0.52);
    C.heroGold = mix('#FFF6DE', C.gold, 0.52);
    C.mintLine = mix(C.mintSoft, C.mint, 0.3);
    C.mintInk = mix(C.mint, '#000000', 0.3);
    C.orangeLine = mix(C.orangeSoft, C.orange, 0.32);
    refreshTone();
  }

  /* 상태 배지 색 — 안내(info) 톤은 테마 포인트 색을 따릅니다 */
  function refreshTone() {
    TONE.info.fg = C.navy2;
    TONE.info.bg = C.tint;
    TONE.short.solid = C.short;
    TONE.none.solid = C.gray;
  }

  const TONE = {
    enough: { fg: '#0E7C69', bg: '#E6F6F2', label: '충분', solid: C.mint },
    check: { fg: '#B0690F', bg: '#FDF2E3', label: '점검', solid: C.orange },
    short: { fg: '#B3261E', bg: '#FDECEA', label: '보완 후보', solid: '#E05B52' },
    none: { fg: '#5B6B7E', bg: '#EFF2F6', label: '없음', solid: C.gray },
    ok: { fg: '#0E7C69', bg: '#E6F6F2', label: '적정', solid: C.mint },
    need: { fg: '#B0690F', bg: '#FDF2E3', label: '확인 권장', solid: C.orange },
    gap: { fg: '#B3261E', bg: '#FDECEA', label: '보완 후보', solid: C.red },
    info: { fg: '#24476B', bg: '#EAF1F8', label: '안내', solid: C.blue },
    warn: { fg: '#B0690F', bg: '#FDF2E3', label: '주의', solid: C.orange },
    danger: { fg: '#B3261E', bg: '#FDECEA', label: '위험', solid: C.red }
  };

  const won = (n) => Number(n || 0).toLocaleString('ko-KR');

  /* v6.2 — 1·10·30장 PDF 꼬리말 공통 면책 문구 (공식 심사·지급 판단을 대신하지 않음) */
  const AI_DISCLAIMER = '본 자료는 상담 이해를 돕기 위한 보조 자료이며, 보험회사의 공식 심사·보장 판단·보험금 지급 결정을 대신하지 않습니다.';

  /* =========================================================
     Sheet — 한 페이지를 그리는 캔버스 래퍼
     ========================================================= */
  class Sheet {
    constructor() {
      const cv = document.createElement('canvas');
      cv.width = PXW; cv.height = PXH;
      const ctx = cv.getContext('2d', { alpha: false });
      ctx.setTransform(DENS, 0, 0, DENS, 0, 0);
      ctx.textBaseline = 'top';
      this.cv = cv; this.ctx = ctx;
      /* v7.2 — PDF 텍스트 레이어용 기록.
         레이아웃은 지금처럼 Canvas 에 그대로 그리고, fillText 로 그려진 모든 문자열을
         위치·크기와 함께 모아 두었다가 PDF 본문에 '보이지 않는 텍스트(Tr 3)'로 얹습니다.
         → 화면 품질·레이아웃은 그대로, pymupdf 로 실제 한국어/숫자가 추출됩니다. */
      this.texts = [];
      try {
        const orig = ctx.fillText.bind(ctx);
        const self = this;
        ctx.fillText = function (str, x, y, maxWidth) {
          try {
            const txt = String(str == null ? '' : str);
            if (txt.trim()) {
              const m = /([\d.]+)px/.exec(String(ctx.font || ''));
              self.texts.push({ s: txt, x: Number(x) || 0, y: Number(y) || 0, size: m ? parseFloat(m[1]) : 9, align: ctx.textAlign || 'left' });
            }
          } catch (e) { /* 기록 실패는 그리기에 영향 없음 */ }
          return orig(str, x, y, maxWidth);
        };
      } catch (e) { /* noop */ }
      this.W = W; this.H = H;
      this.ML = 40; this.MR = 40; this.MT = 34; this.MB = 40;
      this.CW = W - this.ML - this.MR;
      this.limit = H - this.MB;
      this.overflow = 0;
      this.ctx.fillStyle = '#FFFFFF';
      this.ctx.fillRect(0, 0, W, H);
    }

    /* ---------- 기본 ---------- */
    font(size, weight) {
      this.ctx.font = `${weight || 400} ${size}px ${FONT}`;
      return this.ctx;
    }
    measure(str, size, weight) {
      this.font(size, weight);
      return this.ctx.measureText(String(str)).width;
    }
    guard(y) { if (y > this.limit + 0.5) this.overflow = Math.max(this.overflow, y); return y; }

    rect(x, y, w, h, o) {
      const c = this.ctx; o = o || {};
      this.maxY = Math.max(this.maxY || 0, y + h);
      c.save();
      if (o.r) { this.rrect(x, y, w, h, o.r); } else { c.beginPath(); c.rect(x, y, w, h); }
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      if (o.stroke) { c.strokeStyle = o.stroke; c.lineWidth = o.lw || 1; c.stroke(); }
      c.restore();
      return y + h;
    }
    rrect(x, y, w, h, r) {
      const c = this.ctx, rr = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + rr, y);
      c.arcTo(x + w, y, x + w, y + h, rr);
      c.arcTo(x + w, y + h, x, y + h, rr);
      c.arcTo(x, y + h, x, y, rr);
      c.arcTo(x, y, x + w, y, rr);
      c.closePath();
    }
    line(x1, y1, x2, y2, o) {
      const c = this.ctx; o = o || {};
      c.save();
      c.strokeStyle = o.color || C.line; c.lineWidth = o.w || 1;
      if (o.dash) c.setLineDash(o.dash);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.restore();
    }

    /* ---------- 텍스트 ---------- */
    text(str, x, y, o) {
      o = o || {};
      this.maxY = Math.max(this.maxY || 0, y + (o.size || 9) * 1.15);
      const c = this.font(o.size || 9, o.weight);
      c.fillStyle = o.color || C.ink;
      c.textAlign = o.align || 'left';
      c.fillText(String(str), x, y);
      c.textAlign = 'left';
      return y + (o.size || 9) * (o.lh || 1.3);
    }
    wrap(str, maxW, size, weight) {
      const c = this.font(size, weight);
      const out = [];
      String(str == null ? '' : str).split('\n').forEach((para) => {
        if (!para.trim()) { out.push(''); return; }
        let cur = '';
        para.split(/\s+/).forEach((word) => {
          const cand = cur ? cur + ' ' + word : word;
          if (c.measureText(cand).width <= maxW) { cur = cand; return; }
          if (cur) { out.push(cur); cur = ''; }
          if (c.measureText(word).width <= maxW) { cur = word; return; }
          let chunk = '';
          for (const ch of word) {
            if (c.measureText(chunk + ch).width > maxW && chunk) { out.push(chunk); chunk = ch; }
            else chunk += ch;
          }
          cur = chunk;
        });
        out.push(cur);
      });
      return out;
    }
    height(str, maxW, size, lh) {
      return this.wrap(str, maxW, size).length * size * (lh || 1.45);
    }
    para(str, x, y, maxW, o) {
      o = o || {};
      const size = o.size || 8.6, lh = o.lh || 1.45;
      const lines = this.wrap(str, maxW, size, o.weight);
      const c = this.font(size, o.weight);
      c.fillStyle = o.color || C.ink2;
      c.textAlign = o.align || 'left';
      const ax = o.align === 'center' ? x + maxW / 2 : o.align === 'right' ? x + maxW : x;
      lines.forEach((ln, i) => c.fillText(ln, ax, y + i * size * lh));
      c.textAlign = 'left';
      this.guard(y + lines.length * size * lh);
      return y + lines.length * size * lh + (o.after || 0);
    }

    /* ---------- 공용 조각 ---------- */
    badge(x, y, text, tone, o) {
      o = o || {};
      const t = TONE[tone] || TONE.info;
      const size = o.size || 6.6;
      const padX = o.padX || 5;
      const w = this.measure(text, size, 700) + padX * 2;
      const h = o.h || 12;
      this.rect(x, y, w, h, { fill: o.solid ? t.solid : t.bg, r: h / 2 });
      this.text(text, x + padX, y + (h - size * 1.18) / 2, { size, weight: 700, color: o.solid ? '#fff' : t.fg });
      return w;
    }
    pill(x, y, text, o) {
      o = o || {};
      const size = o.size || 6.8;
      const w = this.measure(text, size, 600) + 12;
      const h = o.h || 14;
      this.rect(x, y, w, h, { fill: o.fill || C.sky, r: h / 2, stroke: o.stroke || null });
      this.text(text, x + 6, y + (h - size * 1.2) / 2, { size, weight: 600, color: o.color || C.navy2 });
      return w;
    }
    chipRow(items, x, y, maxW, o) {
      o = o || {};
      let cx = x, cy = y;
      items.forEach((it) => {
        const size = o.size || 6.8;
        const w = this.measure(it, size, 600) + 14;
        if (cx + w > x + maxW) { cx = x; cy += (o.h || 15) + 4; }
        this.rect(cx, cy, w, o.h || 15, { fill: o.fill || C.sky2, r: 7.5, stroke: C.line });
        this.text(it, cx + 7, cy + ((o.h || 15) - size * 1.2) / 2, { size, weight: 600, color: o.color || C.ink2 });
        cx += w + 5;
      });
      return cy + (o.h || 15);
    }
    sectionHead(x, y, w, num, title, desc) {
      const c = this.ctx;
      c.fillStyle = C.blue; c.fillRect(x, y + 2, 3.4, 15);
      let tx = x + 10;
      if (num) {
        this.rect(tx, y, 15, 15, { fill: C.navy, r: 3 });
        this.text(num, tx + 7.5, y + 3, { size: 7.4, weight: 800, color: '#fff', align: 'center' });
        tx += 20;
      }
      this.text(title, tx, y + 1, { size: 11.4, weight: 800, color: C.navy });
      if (desc) this.text(desc, x + w, y + 4, { size: 7, weight: 500, color: C.muted, align: 'right' });
      return y + 26;
    }
    card(x, y, w, h, o) {
      o = o || {};
      this.rect(x, y, w, h, { fill: o.fill || '#FFFFFF', r: o.r || 6, stroke: o.stroke || C.line, lw: o.lw || 0.8 });
      return y;
    }

    /* ---------- 페이지 머리·꼬리 ---------- */
    brandMark(x, y, size, o) {
      o = o || {};
      const s = size || 10;
      /* 업로드한 로고 이미지가 있으면 벡터 하트 대신 그 픽셀을 그립니다 */
      const img = root.__brandLogoImg;
      if (img && img.complete && img.naturalWidth) {
        const ratio = img.naturalWidth / img.naturalHeight || 1;
        const h = s * 0.92, w = Math.min(s * 1.15, h * ratio);
        this.ctx.drawImage(img, x, y, w, h);
        return x + w + 5;
      }
      const c = this.ctx;
      const sc = (size || 10) / 100;
      c.save();
      c.translate(x, y);
      c.scale(sc, sc);
      c.strokeStyle = o.color || C.rose;
      c.lineWidth = (o.lw || 1) / sc;
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(60, 36);
      c.bezierCurveTo(60, 26, 68, 18, 79, 18);
      c.bezierCurveTo(90, 18, 98, 27, 98, 39);
      c.bezierCurveTo(98, 56, 79, 69, 60, 81);
      c.bezierCurveTo(41, 69, 22, 56, 22, 39);
      c.bezierCurveTo(22, 27, 31, 18, 42, 18);
      c.bezierCurveTo(53, 18, 60, 26, 60, 36);
      c.stroke();
      c.globalAlpha = o.ribbon === false ? 0 : 0.65;
      c.beginPath();
      c.moveTo(18, 78);
      c.bezierCurveTo(38, 90, 70, 90, 88, 76);
      c.bezierCurveTo(94, 71, 100, 69, 106, 69);
      c.stroke();
      c.restore();
      return x + size * 1.2;
    }
    /* 표지용 워드마크: 하트 + 상호(앞말 먹색·끝말 포인트) + 선택 슬로건 + 설계사 연락처
       v5.2: 화이트라벨 저장값(BojangBrand)을 읽어 상호·슬로건·로고·테마가 PDF 표지에 반영됩니다. */
    brandWordmark(x, y, o) {
      o = o || {};
      const B = (root.BojangBrand && root.BojangBrand.get) ? root.BojangBrand.get() : null;
      const T = (root.BojangBrand && root.BojangBrand.themes && B) ? (root.BojangBrand.themes[B.theme] || null) : null;
      const accent = o.accent || (T ? T.accent : C.rose);
      const size = o.size || 20;
      const rawName = B ? B.name : '보장분석 라이프 리포트';
      const parts = (root.BojangBrand && root.BojangBrand.parts) ? root.BojangBrand.parts(rawName) : { head: '보장분석 라이프 ', tail: '리포트' };
      const mx = this.brandMark(x, y - size * 0.12, size * 1.15, { lw: 1.05, color: o.markColor || accent });
      const tx = mx + 6;
      if (parts.head) this.text(parts.head, tx, y, { size, weight: 800, color: o.ink || C.ink });
      const w1 = parts.head ? this.measure(parts.head, size, 800) : 0;
      this.text(parts.tail, tx + w1, y, { size, weight: 800, color: accent });
      const slogan = o.slogan === true ? (B ? B.slogan : '') : (o.slogan || '');
      if (slogan) this.text(slogan, tx, y + size * 1.35, { size: Math.max(5.4, size * 0.32), weight: 500, color: C.ink2 });
      /* 설계사 이름·직함·연락처 — 표지 오른쪽 위 */
      const contact = (root.BojangBrand && root.BojangBrand.contactLine) ? root.BojangBrand.contactLine(B) : '';
      if (contact && o.contact !== false) {
        const cy = y + size * (slogan ? 2.0 : 1.35);
        this.text(contact, this.W - this.MR, cy, { size: 5.8, weight: 600, color: C.ink2, align: 'right' });
      }
      return y + size * (slogan ? 1.75 : 1.2);
    }
    header(o) {
      const y = this.MT;
      const B = (root.BojangBrand && root.BojangBrand.get) ? root.BojangBrand.get() : null;
      const T = (root.BojangBrand && root.BojangBrand.themes && B) ? (root.BojangBrand.themes[B.theme] || null) : null;
      this.brandMark(this.ML, y - 2.5, 11, { lw: 0.95, color: T ? T.accent : C.rose });
      this.text(o.kicker || 'LIFE REPORT', this.ML + 14, y, { size: 8, weight: 800, color: C.navy });
      if (o.no) {
        const label = o.total ? `${o.no} / ${o.total}` : String(o.no);
        this.text(label, this.W - this.MR, y - 0.5, { size: 8, weight: 700, color: C.blue, align: 'right' });
      }
      this.line(this.ML, y + 14, this.W - this.MR, y + 14, { color: C.line });
      this.line(this.ML, y + 14, this.ML + 46, y + 14, { color: T ? T.accent : C.blue, w: 2 });
      return y + 22;
    }
    footer(o) {
      o = o || {};
      this.contentBottom = this.maxY || 0;
      /* v6.2 — 꼬리말을 두 줄(정보 + AI 면책)로 쓰기 위해 기준선을 4pt 올리고,
         정보 줄과 면책 줄 사이에 최소 1.4pt 간격을 둡니다 (겹침 0) */
      const y = this.H - 32;
      const B = (root.BojangBrand && root.BojangBrand.get) ? root.BojangBrand.get() : null;
      const brandName = B ? B.name : '보장분석 라이프 리포트';
      const accent = B && root.BojangBrand.themes ? ((root.BojangBrand.themes[B.theme] || {}).deep || C.blue) : C.blue;
      this.line(this.ML, y, this.W - this.MR, y, { color: C.line });
      if (o.brandSlogan && B && B.slogan && !this.suppressBrandSlogan && (this.maxY || 0) < y - 12) {
        this.text(B.slogan, this.ML, y - 10, { size: 5.8, weight: 600, color: C.muted });
      }
      this.text(o.left || '상담 보조용 자료 · 실제 지급 여부와 금액은 가입 상품의 약관·증권이 기준입니다', this.ML, y + 4, { size: 6.0, weight: 500, color: C.muted });
      const right = o.right || brandName;
      this.text(right, this.W - this.MR, y + 4, { size: 6.0, weight: 700, color: accent, align: 'right' });
      /* 페이지 번호가 오는 꼬리말에도 브랜드 이름을 함께 남깁니다 */
      if (o.right && o.right !== brandName) {
        const w = this.measure(right, 6.0, 700);
        this.text(brandName, this.W - this.MR - w - 8, y + 4, { size: 6.0, weight: 600, color: C.muted, align: 'right' });
      }
      /* v5.9 — 유출 추적 워터마크(ID-XXXX). 꼬리말 왼쪽 문구 바로 뒤에 아주 작게 */
      const idMark = o.idMark || this.idMark;
      if (idMark) {
        const leftText = o.left || '상담 보조용 자료 · 실제 지급 여부와 금액은 가입 상품의 약관·증권이 기준입니다';
        const lw = this.measure(leftText, 6.0, 500);
        this.text(idMark, this.ML + lw + 8, y + 4.6, { size: 4.4, weight: 700, color: C.muted });
      }
      /* v6.2 — 모든 PDF(1·10·30장) 꼬리말 하단에 AI 보조자료 면책을 한 줄로 고정 표기 */
      const disc = o.disclaimer === false ? '' : (o.disclaimer || AI_DISCLAIMER);
      if (disc) this.text(disc, this.ML, y + 13.0, { size: 5.2, weight: 500, color: C.muted });
    }
    /* 무료 체험판·샘플 표식 워터마크 — 페이지 맨 아래 여백 띠
       4라운드 보완검증: 예전에는 띠가 H-44~H-28(797.9~813.9pt)에 걸려 꼬리말 구분선(809.9pt)과
       꼬리말 글자(813.9pt)를 덮었습니다(30장 p03에서 각주·꼬리말 겹침으로 지적).
       꼬리말 아래 실제로 비어 있는 여백(H-12~H-3)으로 옮겨 겹침을 없앱니다. */
    watermark(text) {
      if (!text) return;
      const y = this.H - 12;
      const prevMaxY = this.maxY;
      const c = this.ctx;
      c.save();
      c.globalAlpha = 0.9;
      c.fillStyle = C.tint;
      c.fillRect(0, y, W, 9);
      c.restore();
      this.text(text, W / 2, y + 3.2, { size: 5.4, weight: 800, color: C.navy2, align: 'center' });
      /* 이 띠는 꼬리말 아래 여백에 있으므로 본문 넘침(maxY) 계산에서 빼 둡니다 */
      this.maxY = prevMaxY || 0;
    }
    memoBand(labels, maxH) {
      const top = (this.contentBottom || 0) + 16;
      const bottom = this.H - 36;
      let avail = bottom - top;
      if (maxH && maxH !== Infinity) avail = Math.min(avail, maxH);
      if (avail < 70) return top;
      const rows = labels && labels.length ? labels : ['고객이 한 말', '내가 약속한 것', '다음 할 일'];
      const h = avail;
      this.rect(this.ML, top, this.CW, h, { fill: C.tint2, r: 5, stroke: C.line });
      this.text('MEMO', this.ML + 10, top + 8, { size: 6, weight: 800, color: C.muted });
      this.text('상담 메모', this.ML + 36, top + 8, { size: 6.2, weight: 700, color: C.muted });
      const groupH = (h - 26) / rows.length;
      rows.forEach((r, i) => {
        const gy = top + 24 + i * groupH;
        this.text(r, this.ML + 10, gy, { size: 6, weight: 700, color: C.muted });
        const lx = this.ML + 10 + Math.max(66, this.measure(r, 6, 700) + 8);
        for (let ly = gy + 11; ly < gy + groupH - 2; ly += 17) {
          this.line(lx, ly, this.ML + this.CW - 10, ly, { color: C.line2, dash: [1.5, 2.5] });
        }
        if (i) this.line(this.ML + 10, gy - 5, this.ML + this.CW - 10, gy - 5, { color: C.line2 });
      });
      return top + h;
    }
    pageTitle(kicker, title, sub, y) {
      y = y == null ? 66 : y;
      this.text(kicker, this.ML, y, { size: 7, weight: 800, color: C.blue });
      this.text(title, this.ML, y + 11, { size: 19, weight: 800, color: C.navy });
      if (sub) this.para(sub, this.ML, y + 36, this.CW, { size: 8.4, color: C.ink2, lh: 1.4 });
      return y + (sub ? 36 + this.height(sub, this.CW, 8.4, 1.4) + 8 : 36);
    }

    /* ---------- 차트 ---------- */
    donut(cx, cy, r, segs, o) {
      o = o || {};
      const c = this.ctx;
      const total = segs.reduce((a, s) => a + s.value, 0) || 1;
      let start = -Math.PI / 2;
      c.save();
      segs.forEach((s) => {
        if (s.value <= 0) return;
        const ang = (s.value / total) * Math.PI * 2;
        c.beginPath();
        c.moveTo(cx, cy);
        c.arc(cx, cy, r, start, start + ang);
        c.closePath();
        c.fillStyle = s.color;
        c.fill();
        start += ang;
      });
      const inner = o.inner || r * 0.62;
      c.beginPath(); c.arc(cx, cy, inner, 0, Math.PI * 2); c.fillStyle = o.innerFill || '#fff'; c.fill();
      if (o.centerValue != null) {
        this.text(String(o.centerValue), cx, cy - (o.centerSize || 17) * 0.62, { size: o.centerSize || 17, weight: 800, color: o.centerColor || C.navy, align: 'center' });
        if (o.centerLabel) this.text(o.centerLabel, cx, cy + (o.centerSize || 17) * 0.5, { size: 6.4, weight: 600, color: C.muted, align: 'center' });
      }
      c.restore();
    }
    ring(cx, cy, r, pct, o) {
      o = o || {};
      const c = this.ctx;
      c.save();
      c.lineWidth = o.w || 8;
      c.strokeStyle = o.track || C.line2;
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = o.color || C.mint;
      c.lineCap = 'round';
      c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, pct)); c.stroke();
      c.restore();
    }
    radar(cx, cy, r, axes, o) {
      o = o || {};
      const c = this.ctx, n = axes.length;
      const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const pt = (i, k) => [cx + Math.cos(ang(i)) * r * k, cy + Math.sin(ang(i)) * r * k];
      c.save();
      [0.25, 0.5, 0.75, 1].forEach((k) => {
        c.beginPath();
        axes.forEach((_, i) => { const p = pt(i, k); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); });
        c.closePath(); c.strokeStyle = k === 1 ? C.tintLine : C.line2; c.lineWidth = 0.8; c.stroke();
      });
      axes.forEach((_, i) => {
        const p = pt(i, 1);
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(p[0], p[1]); c.strokeStyle = C.line2; c.lineWidth = 0.7; c.stroke();
      });
      c.beginPath();
      axes.forEach((a, i) => { const p = pt(i, Math.max(0.03, Math.min(1, a.value))); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); });
      c.closePath();
      c.fillStyle = o.fill || 'rgba(200,90,96,0.16)'; c.fill();
      c.strokeStyle = o.color || C.blue; c.lineWidth = 1.6; c.stroke();
      axes.forEach((a, i) => {
        const p = pt(i, Math.max(0.03, Math.min(1, a.value)));
        c.beginPath(); c.arc(p[0], p[1], 2.2, 0, Math.PI * 2); c.fillStyle = o.color || C.blue; c.fill();
        const lp = pt(i, 1.16);
        const anchor = lp[0] < cx - 3 ? 'right' : lp[0] > cx + 3 ? 'left' : 'center';
        this.text(a.label, lp[0], lp[1] - 5.4, { size: o.labelSize || 6.4, weight: 700, color: C.ink2, align: anchor });
        if (o.showValue) this.text(`${Math.round(a.value * 100)}%`, lp[0], lp[1] + 1.6, { size: 6, weight: 600, color: C.muted, align: anchor });
      });
      c.restore();
      return cy + r * 1.16;
    }
    bars(x, y, w, rows, o) {
      o = o || {};
      const rowH = o.rowH || 16, labelW = o.labelW || 62, valW = o.valW || 52;
      let cy = y;
      rows.forEach((r) => {
        this.text(r.label, x, cy + 3, { size: o.size || 7, weight: 600, color: C.ink });
        const bx = x + labelW, bw = w - labelW - valW;
        this.rect(bx, cy + 4, bw, 6, { fill: o.track || C.line2, r: 3 });
        const pct = Math.max(0.015, Math.min(1, r.value));
        this.rect(bx, cy + 4, bw * pct, 6, { fill: r.color || C.blue, r: 3 });
        if (r.ref != null) {
          const rx = bx + bw * Math.min(1, r.ref);
          this.line(rx, cy + 1.5, rx, cy + 12.5, { color: o.refColor || C.navy, w: 1, dash: [2, 2] });
        }
        this.text(r.text || '', x + w, cy + 3, { size: o.size || 7, weight: 700, color: r.textColor || C.navy, align: 'right' });
        cy += rowH;
      });
      return cy;
    }
    stacked(x, y, w, h, segs, o) {
      o = o || {};
      const total = segs.reduce((a, s) => a + s.value, 0) || 1;
      let cx = x;
      this.ctx.save();
      segs.forEach((s, i) => {
        const sw = (s.value / total) * w;
        this.ctx.fillStyle = s.color;
        const r = o.r || 0;
        if (r) { this.ctx.beginPath(); this.ctx.rect(cx, y, sw + 0.3, h); this.ctx.fill(); }
        else { this.ctx.fillRect(cx, y, sw + 0.3, h); }
        if (o.showLabel && sw > 26) {
          const dark = i >= (o.lightFrom || 99);
          this.text(`${Math.round((s.value / total) * 100)}%`, cx + sw / 2, y + (h - 7.4) / 2, { size: 6.4, weight: 700, color: dark ? C.navy : '#fff', align: 'center' });
        }
        cx += sw;
      });
      this.ctx.restore();
      return y + h;
    }
    gauge(x, y, w, pct, o) {
      o = o || {};
      const h = o.h || 7;
      this.rect(x, y, w, h, { fill: o.track || C.line2, r: h / 2 });
      this.rect(x, y, Math.max(3, w * Math.min(1, pct)), h, { fill: o.color || C.blue, r: h / 2 });
      return y + h;
    }
    table(x, y, w, cols, rows, o) {
      o = o || {};
      const size = o.size || 6.9;
      const padX = o.padX || 5;
      const widths = o.widths || cols.map(() => w / cols.length);
      const headH = o.headH || 17;
      const rowH = o.rowH || 15;
      // 헤더
      this.rect(x, y, w, headH, { fill: o.headFill || C.navy, r: 0 });
      let cx = x;
      cols.forEach((c, i) => {
        this.text(c, cx + padX, y + (headH - size * 1.2) / 2, { size, weight: 700, color: '#fff', align: i === 0 ? 'left' : (o.align ? o.align[i] : 'center') });
        if (o.colors && o.colors[i]) { /* 헤더 글자색 */ }
        cx += widths[i];
      });
      let cy = y + headH;
      rows.forEach((row, ri) => {
        /* v7.5 — 셀 글자가 잘리지 않도록 행 높이를 내용에 맞춰 늘립니다(최소 rowH).
           설계사용 30장에서만 기본 적용하고(페이지가 넘치지 않는 범위), 1장·10장은 종전 동작을 유지합니다. */
        let fit = 0;
        if (o.autoRow == null ? this.autoRowDefault : o.autoRow) row.forEach((cell, ci) => {
          const cellObj = (cell && typeof cell === 'object') ? cell : { text: cell };
          if (cellObj.badge || cellObj.fill) return;
          const cw0 = widths[ci];
          const lines = cellObj.text != null && String(cellObj.text).length > 0 ? this.wrap(cellObj.text, cw0 - padX * 2 - 2, size, cellObj.weight) : [];
          fit = Math.max(fit, lines.length * size * 1.28 + 3);
        });
        const rh = Math.max(o.rowHeight ? o.rowHeight(row) : rowH, fit);
        if (o.zebra !== false) this.rect(x, cy, w, rh, { fill: ri % 2 ? (o.zebraFill || C.sky2) : '#fff' });
        else this.rect(x, cy, w, rh, { fill: '#fff' });
        this.line(x, cy + rh, x + w, cy + rh, { color: C.line2 });
        let rx = x;
        row.forEach((cell, ci) => {
          const cw = widths[ci];
          const cellObj = (cell && typeof cell === 'object') ? cell : { text: cell };
          const align = cellObj.align || (o.align ? o.align[ci] : (ci === 0 ? 'left' : 'center'));
          if (cellObj.badge) {
            const bw = this.measure(cellObj.text, size, 700) + 9;
            const bxx = align === 'left' ? rx + padX : rx + (cw - bw) / 2;
            this.badge(bxx, cy + (rh - 11) / 2, cellObj.text, cellObj.badge, { size: 6, h: 11, padX: 4.5 });
          } else if (cellObj.fill) {
            this.rect(rx, cy, cw, rh, { fill: cellObj.fill });
            this.text(cellObj.text, align === 'left' ? rx + padX : rx + cw / 2, cy + (rh - size * 1.2) / 2, { size, weight: cellObj.weight || 600, color: cellObj.color || C.ink, align });
          } else {
            const lines = cellObj.text != null && String(cellObj.text).length > 0 ? this.wrap(cellObj.text, cw - padX * 2 - 2, size, cellObj.weight) : [''];
            lines.slice(0, Math.floor((rh - 3) / (size * 1.3))).forEach((ln, li) => {
              this.text(ln, align === 'left' ? rx + padX : rx + cw / 2, cy + 3 + li * size * 1.3, { size, weight: cellObj.weight || 500, color: cellObj.color || C.ink, align });
            });
          }
          rx += cw;
        });
        cy += rh;
      });
      this.guard(cy);
      return cy;
    }
    bullets(x, y, w, items, o) {
      o = o || {};
      const size = o.size || 8;
      const gap = o.gap || 3.5;
      let cy = y;
      items.forEach((it) => {
        const isObj = it && typeof it === 'object';
        const text = isObj ? it.text : it;
        const dotColor = isObj && it.tone ? (TONE[it.tone] || TONE.info).solid : (o.dot || C.blue);
        const lines = this.wrap(text, w - 10, size, o.weight);
        if (o.box) {
          const bh = lines.length * size * 1.42 + 6;
          this.rect(x, cy - 2, w, bh, { fill: o.boxFill || C.sky2, r: 3 });
        }
        this.ctx.save();
        this.ctx.fillStyle = dotColor;
        this.ctx.beginPath(); this.ctx.arc(x + 3, cy + size * 0.62, isObj && it.square ? 1.7 : 1.6, 0, Math.PI * 2); this.ctx.fill();
        this.ctx.restore();
        let ty = cy;
        lines.forEach((ln, i) => {
          this.text(ln, x + 10, ty, { size, weight: o.weight || 500, color: o.color || C.ink2 });
          ty += size * 1.42;
        });
        cy = ty + gap;
      });
      this.guard(cy);
      return cy;
    }
    checks(x, y, w, items, o) {
      o = o || {};
      const size = o.size || 7.6, rowH = o.rowH || 14.5;
      let cy = y;
      items.forEach((it) => {
        const r = 3.1;
        this.rect(x, cy + 2.2, r * 2, r * 2, { fill: '#fff', stroke: C.blue, r: 1.2, lw: 0.9 });
        this.line(x + r * 0.55, cy + 2.2 + r, x + r * 0.95, cy + 2.2 + r * 1.55, { color: C.blue, w: 0.9 });
        this.line(x + r * 0.95, cy + 2.2 + r * 1.55, x + r * 1.5, cy + 2.2 + r * 0.55, { color: C.blue, w: 0.9 });
        this.text(it, x + 13, cy, { size, weight: 500, color: C.ink2 });
        cy += rowH;
      });
      return cy;
    }
    /* 스크립트 박스: 실제 상담 대사. 높이 자동 계산 */
    script(x, y, w, o) {
      o = o || {};
      const size = o.size || 8.6, lh = 1.52, padX = 10, padY = 8;
      const quoteW = w - padX * 2 - (o.tagW || 0);
      const lines = this.wrap(o.text, quoteW, size);
      const h = padY * 2 + (o.title ? 13 : 0) + lines.length * size * lh + (o.note ? this.height(o.note, quoteW, 6.8, 1.4) + 5 : 0);
      this.rect(x, y, w, h, { fill: o.fill || C.tint2, r: 5, stroke: o.stroke || C.line });
      this.rect(x, y, 2.6, h, { fill: o.accent || C.blue, r: 1.3 });
      let cy = y + padY;
      if (o.title) {
        this.text(o.title, x + padX, cy, { size: 6.6, weight: 800, color: o.accent || C.blue });
        cy += 13;
      }
      const c = this.font(size, o.weight || 500);
      c.fillStyle = o.color || C.ink;
      lines.forEach((ln) => { c.fillText(ln, x + padX, cy); cy += size * lh; });
      if (o.note) {
        cy += 2;
        this.para(o.note, x + padX, cy, quoteW, { size: 6.8, color: C.muted, lh: 1.4 });
      }
      this.guard(y + h);
      return y + h;
    }
    kv(x, y, w, rows, o) {
      o = o || {};
      const rowH = o.rowH || 15;
      let cy = y;
      rows.forEach((r) => {
        this.text(r[0], x, cy + 2, { size: o.size || 7.2, weight: 500, color: C.muted });
        this.text(r[1], x + w, cy + 2, { size: o.size || 7.2, weight: 700, color: r[2] || C.navy, align: 'right' });
        cy += rowH;
        this.line(x, cy - 4, x + w, cy - 4, { color: C.line2 });
      });
      return cy;
    }
    iconCircle(cx, cy, r, o) {
      o = o || {};
      this.ctx.save();
      this.ctx.beginPath(); this.ctx.arc(cx, cy, r, 0, Math.PI * 2);
      this.ctx.fillStyle = o.fill || C.sky; this.ctx.fill();
      this.ctx.restore();
      if (o.num) this.text(String(o.num), cx, cy - (o.size || 9) * 0.6, { size: o.size || 9, weight: 800, color: o.color || C.blue, align: 'center' });
    }
    /* 표지 밴드 — v5.5: 테마 팔레트에서 그립니다(예전 로즈 고정 색 제거) */
    photoBand(y, h, o) {
      o = o || {};
      const c = this.ctx;
      const deep = o.to || mix(C.tint, C.blue, 0.18);
      c.save();
      c.beginPath(); c.rect(0, y, W, h); c.clip();
      const g = c.createLinearGradient(0, y, W, y + h);
      g.addColorStop(0, o.from || mix('#FFFFFF', C.tint, 0.55));
      g.addColorStop(0.55, o.mid || mix('#FFFFFF', C.tint, 0.22));
      g.addColorStop(1, deep);
      c.fillStyle = g; c.fillRect(0, y, W, h);
      // 장식 도형
      c.globalAlpha = 0.38;
      c.fillStyle = mix(C.tint, C.blue, 0.3);
      c.beginPath(); c.moveTo(W * 0.62, y); c.lineTo(W, y); c.lineTo(W, y + h); c.lineTo(W * 0.78, y + h); c.closePath(); c.fill();
      c.globalAlpha = 0.22; c.fillStyle = mix(C.tint, C.blue, 0.5);
      c.beginPath(); c.moveTo(W * 0.74, y); c.lineTo(W * 0.9, y); c.lineTo(W * 0.72, y + h); c.lineTo(W * 0.6, y + h); c.closePath(); c.fill();
      c.globalAlpha = 1;
      // 미니 차트 모티프
      const bx = W * 0.64, by = y + h * 0.48, bw = W * 0.26, bh = h * 0.34;
      c.fillStyle = 'rgba(255,255,255,0.66)';
      c.fillRect(bx, by, bw, bh);
      const vals = [0.42, 0.66, 0.52, 0.78, 0.6];
      vals.forEach((v, i) => {
        c.fillStyle = i === 3 ? C.blue : mix('#FFFFFF', C.blue, 0.38);
        c.fillRect(bx + 8 + i * (bw - 16) / 5, by + bh - 6 - (bh - 14) * v, (bw - 16) / 5 - 4, (bh - 14) * v);
      });
      c.restore();
      return y + h;
    }
  }

  /* =========================================================
     PDF 조립 (JPEG 페이지 → PDF 1.4)
     ========================================================= */
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- PDF 텍스트 레이어 (v7.2) ----------
     한글을 폰트 임베드 없이 추출되게 하는 방법:
       Type0 / Identity-H 폰트 + ToUnicode CMap.
     글리프는 그리지 않고(Tr 3 = 보이지 않음) 코드→유니코드 매핑만 넣어,
     화면 품질은 Canvas JPEG 그대로 두고 검색·복사·추출만 가능하게 합니다. */
  function hex4(n) { return ('0000' + (n & 0xFFFF).toString(16).toUpperCase()).slice(-4); }
  function pdfTextString(str) { return String(str == null ? '' : str).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' '); }

  function textLayerContent(texts) {
    const lines = texts || [];
    const chars = [];
    const map = new Map();
    lines.forEach((t) => {
      for (const ch of pdfTextString(t.s)) {
        if (ch === '\n' || ch === '\r') continue;
        if (!map.has(ch)) { map.set(ch, chars.length + 1); chars.push(ch); }
      }
    });
    if (!chars.length) return { content: '', cmap: '', chars };
    const body = [];
    body.push('BT');
    body.push('3 Tr');                      /* invisible text render mode */
    lines.forEach((t) => {
      const txt = pdfTextString(t.s);
      if (!txt.trim()) return;
      const size = Math.max(1, Math.min(60, Number(t.size) || 9));
      const x = Number(t.x) || 0;
      const y = H - ((Number(t.y) || 0) + size);
      let hex = '';
      for (const ch of txt) {
        const code = map.get(ch);
        if (code) hex += hex4(code);
        else hex += hex4(32);
      }
      if (!hex) return;
      body.push('/F1 ' + size.toFixed(2) + ' Tf');
      body.push('1 0 0 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm');
      body.push('<' + hex + '> Tj');
    });
    body.push('ET');
    /* ToUnicode CMap — 100개 단위로 bfchar 블록을 나눕니다 */
    const entries = '';
    const blocks = [];
    for (let i = 0; i < chars.length; i += 100) {
      const chunk = chars.slice(i, i + 100).map((ch, j) => '<' + hex4(i + j + 1) + '> <' + hex4(ch.codePointAt(0)) + '>');
      blocks.push(chunk.length + ' beginbfchar\n' + chunk.join('\n') + '\nendbfchar');
    }
    const cmap = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
      blocks.join('\n'),
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end'
    ].join('\n') + entries;
    return { content: body.join('\n'), cmap, chars };
  }

  function assemble(pages, meta) {
    meta = meta || {};
    const enc = new TextEncoder();
    const chunks = [];
    let len = 0;
    const offsets = {};
    const push = (u8) => { chunks.push(u8); len += u8.length; };
    const put = (s) => push(enc.encode(s));

    const n = pages.length;
    /* 페이지마다 7개 객체: Page · Contents · Image · Font · DescendantFont · Descriptor · ToUnicode */
    const perPage = 7;
    const firstPageObj = 4;
    const pageObj = (i) => firstPageObj + i * perPage;
    const total = 3 + n * perPage;

    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    const obj = (num, dict, stream) => {
      offsets[num] = len;
      put(`${num} 0 obj\n${dict}\n`);
      if (stream) {
        put('stream\n');
        push(stream);
        put('\nendstream\n');
      }
      put('endobj\n');
    };

    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const kids = [];
    for (let i = 0; i < n; i++) kids.push(`${pageObj(i)} 0 R`);
    obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`);
    /* v7.2 — 제목은 UTF-16BE(BOM) 16진 문자열로 넣어 한글 고객명도 그대로 보존/제외됩니다.
       (PDFDocEncoding 으로는 한글을 담을 수 없어 이름이 잘리던 문제를 없앴습니다.) */
    const title = String(meta.title || '보장분석 리포트');
    const appVer = (root.BojangVersion && root.BojangVersion.value) ? root.BojangVersion.value : 'v7.2';
    function utf16hex(str) {
      let out = 'FEFF';
      for (const ch of String(str)) {
        const cp = ch.codePointAt(0);
        if (cp > 0xFFFF) {
          const v = cp - 0x10000;
          out += hex4(0xD800 + (v >> 10)) + hex4(0xDC00 + (v & 0x3FF));
        } else out += hex4(cp);
      }
      return out;
    }
    obj(3, `<< /Title <${utf16hex(title)}> /Producer (Bojang Guide ${appVer}) /Creator (Bojang Guide) >>`);

    pages.forEach((pg, i) => {
      const pn = pageObj(i);
      const cn = pn + 1, imn = pn + 2, fn = pn + 3, dn = pn + 4, dsc = pn + 5, un = pn + 6;
      const layer = textLayerContent(pg.texts || []);
      obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /XObject << /Im0 ${imn} 0 R >> /Font << /F1 ${fn} 0 R >> /ProcSet [/PDF /ImageC /Text] >> /Contents ${cn} 0 R >>`);
      const image = `q ${W.toFixed(2)} 0 0 ${H.toFixed(2)} 0 0 cm /Im0 Do Q`;
      const content = image + (layer.content ? '\n' + layer.content : '');
      obj(cn, `<< /Length ${enc.encode(content).length} >>`, enc.encode(content));
      const bytes = pg.bytes;
      offsets[imn] = len;
      put(`${imn} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
      push(bytes);
      put('\nendstream\nendobj\n');
      /* 보이지 않는 텍스트용 Type0 폰트 (임베드 없음 · ToUnicode 로 추출) */
      obj(fn, `<< /Type /Font /Subtype /Type0 /BaseFont /BojangText /Encoding /Identity-H /DescendantFonts [${dn} 0 R] /ToUnicode ${un} 0 R >>`);
      obj(dn, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /BojangText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${dsc} 0 R /DW 1000 /CIDToGIDMap /Identity >>`);
      obj(dsc, '<< /Type /FontDescriptor /FontName /BojangText /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>');
      obj(un, `<< /Length ${enc.encode(layer.cmap || '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\nendcmap\nend\nend').length} >>`, enc.encode(layer.cmap || '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\nendcmap\nend\nend'));
    });

    const xrefOff = len;
    put(`xref\n0 ${total + 1}\n`);
    put('0000000000 65535 f \n');
    for (let i = 1; i <= total; i++) {
      const off = offsets[i] || 0;
      put(String(off).padStart(10, '0') + ' 00000 n \n');
    }
    put(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`);

    const all = new Uint8Array(len);
    let p = 0;
    chunks.forEach((c) => { all.set(c, p); p += c.length; });
    return new Blob([all], { type: 'application/pdf' });
  }

  /* =========================================================
     페이지 렌더러
     ========================================================= */
  /* v7.5.3 — 페이지 그림을 JPEG로 만들 때 선택적으로 줄여 굽습니다(imgScale).
     150dpi 그대로면 30장이 5.8MB라, 화면·인쇄에서 읽히는 선에서 해상도·품질을 낮춥니다.
     글자 레이어(texts)는 좌표 단위(pt)라 줄이는 영향이 없습니다. */
  function encodePage(cv, quality, scale) {
    if (!scale || scale >= 0.999) return cv.toDataURL('image/jpeg', quality);
    const w = Math.max(1, Math.round(cv.width * scale));
    const h = Math.max(1, Math.round(cv.height * scale));
    const t = document.createElement('canvas');
    t.width = w; t.height = h;
    const tc = t.getContext('2d');
    tc.imageSmoothingEnabled = true;
    tc.imageSmoothingQuality = 'high';
    tc.fillStyle = '#FFFFFF'; tc.fillRect(0, 0, w, h);
    tc.drawImage(cv, 0, 0, w, h);
    const url = t.toDataURL('image/jpeg', quality);
    t.width = 1; t.height = 1;
    return url;
  }
  async function renderPages(drawers, opts) {
    opts = opts || {};
    syncPalette();
    const quality = opts.quality || 0.9;
    const sheet = new Sheet();
    const pages = [];
    for (let i = 0; i < drawers.length; i++) {
      const s = new Sheet();
      s.overflow = 0;
      s.idMark = opts.idMark || '';
      s.suppressBrandSlogan = !!opts.watermark;
      try { drawers[i](s, i); } catch (e) { console.error('page ' + (i + 1) + ' draw error', e); throw e; }
      if (opts.collect) opts.collect.push({ page: i + 1, contentBottom: Math.round(s.contentBottom || 0), limit: Math.round(s.limit) });
      if (opts.memo !== false && !s.noMemo && i > 0 && s.contentBottom && s.contentBottom < s.H - 130) {
        try { s.memoBand(opts.memoLabels, opts.memoMax); } catch (e) { console.warn('memo', e); }
      }
      if (opts.watermark) {
        try { s.watermark(opts.watermark); } catch (e) { console.warn('watermark', e); }
      }
      if (s.overflow) {
        const msg = `[PDF] 레이아웃 넘침 page ${i + 1} (y=${s.overflow.toFixed(1)} > ${s.limit})`;
        console.warn(msg);
        (opts.overflow || []).push({ page: i + 1, y: s.overflow });
      }
      const url = encodePage(s.cv, quality, opts.imgScale || 1);
      const b64 = url.slice(url.indexOf(',') + 1);
      pages.push({ bytes: b64ToBytes(b64), w: Math.round(PXW * (opts.imgScale || 1)), h: Math.round(PXH * (opts.imgScale || 1)), texts: s.texts.slice(0, 4000) });
      s.cv.width = 1; s.cv.height = 1; // 메모리 해제
      if (opts.onProgress) opts.onProgress(i + 1, drawers.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    return assemble(pages, opts.meta);
  }

  /* 파일 저장·공유 */
  function fileName(kind, name, dateLabel) {
    const d = (dateLabel || '').replace(/[^\d]/g, '').slice(0, 8) || (() => {
      const t = new Date();
      return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`;
    })();
    /* v6.1.1 — 가림 모드의 별표 마스크는 파일명에서 O 로 살려 "김*수" → "김O수"
       v7.2 — 이름이 없거나 '고객'이면 파일명에서 빼고 `보장분석_1장요약_날짜.pdf` 로 저장합니다
       (고객 실명은 기본 제외 — #pdf-include-name 을 켤 때만 들어갑니다). */
    const raw = String(name == null ? '' : name).trim();
    const who = (raw && raw !== '고객') ? raw.replace(/\*/g, 'O').replace(/[\\/:*?"<>|\s]/g, '') : '';
    const label = kind === 'summary' ? '보장분석_1장요약' : kind === 'detail' ? '보장분석_10장상세' : '상담플랜_30장가이드';
    return `${who ? who + '_' : ''}${label}_${d}.pdf`;
  }

  async function saveBlob(blob, filename, o) {
    o = o || {};
    const nav = navigator;
    // 1) 모바일 공유 시트 (아이폰: 파일 앱 저장 / 문자·카톡 전송)
    try {
      if (nav.canShare && o.share !== false) {
        const file = new File([blob], filename, { type: 'application/pdf' });
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: o.title || filename, text: o.text || '' });
          return 'share';
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';
      /* 공유 실패 → 다운로드로 폴백 */
    }
    // 2) PC 저장 위치 선택 (지원 브라우저)
    try {
      if (window.showSaveFilePicker && o.picker && !/Mobi|Android|iPhone|iPad/i.test(nav.userAgent)) {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
        });
        const w = await handle.createWritable();
        await w.write(blob); await w.close();
        return 'saved';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';
    }
    // 3) 일반 다운로드 (PC 바탕화면/다운로드 폴더, 모바일 파일 앱)
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 4000);
    return 'download';
  }

  refreshTone();

  root.PDFKit = { Sheet, renderPages, saveBlob, fileName, textLayerContent, C, TONE, W, H, PXW, PXH, FONT, won, syncPalette, mix, hex2rgb, refreshTone };
})(typeof window !== 'undefined' ? window : globalThis);
