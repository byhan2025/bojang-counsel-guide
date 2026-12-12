/* 보장분석 상담 가이드 v4 — 고객 화면 30장 프레젠테이션 엔진
   · 입력 폼·내부 대본 없이, 고객과 함께 넘기는 시각화 슬라이드 30장(01/30~30/30)
   · 앱 안에서는 캔버스 없이 HTML/SVG로 즉시 렌더 (PDF는 버튼을 눌렀을 때만 생성)
   · 좌우 스와이프 · 영역 점프 칩 · '보완 후보만 보기' 필터 · 상담자 복귀 잠금 */
(function (root) {
  'use strict';

  const $ = (sel, r) => (r || document).querySelector(sel);
  const $$ = (sel, r) => Array.from((r || document).querySelectorAll(sel));
  const won = (n) => Number(n || 0).toLocaleString('ko-KR');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  /* v7.5.1 — 가림 모드에서는 상령일·D-day를 화면에도 표시하지 않습니다(이름과 같은 기준) */
  const ageMasked = (m) => !!(m && m.client && (m.client.ageMask || (m.client.ageDay && m.client.ageDay.masked)));
  const ageLabel = (m) => {
    const a = m && m.client && m.client.ageDay;
    if (!a) return '미입력';
    return ageMasked(m) ? '가림' : a.label;
  };
  const ageD = (m) => {
    const a = m && m.client && m.client.ageDay;
    if (!a) return '';
    return ageMasked(m) ? 'D-가림' : `D-${a.days}`;
  };
  /* v7.5.2 — 가림 모드에서는 '가림 모드' 한 번만 표기(괄호 중첩 제거) */
  const ageText = (m) => (ageMasked(m) ? '가림 모드' : `${ageLabel(m)} (${ageD(m)})`);
  /* v7.5.2 — 담당자 표기: 값이 '담당 컨설턴트'여도 '담당 담당 컨설턴트'가 되지 않게 접두어를 뗍니다. */
  const consultantText = (m) => String((m && m.client && m.client.consultant) || '').replace(/^담당\s*/, '') || '컨설턴트';
  const TONE = { ok: '#0e9c86', need: '#d9821b', gap: '#d9382f', warn: '#d9821b', info: '#1264b0' };
  const LEVEL = { enough: '충분', check: '점검', short: '보완 후보', none: '미가입' };
  /* 4라운드 보완검증 — "보완 후보"의 범위 병기 (report.js의 같은 이름 헬퍼와 같은 문구를 씁니다).
     한 담보 축에도 첫 공백(1차)과 축 전체 합이 다릅니다 — 1차 보완 X만원(축 전체 Y만원). */
  const gapScope = (entry) => {
    const gs = ((entry && entry.gaps) || []);
    const f = gs.length ? Number(gs[0].need || 0) : 0;
    const t = gs.reduce((a, g) => a + Number((g && g.need) || 0), 0);
    if (!f && !t) return '';
    if (f === t) return `보완 후보 ${won(f)}만원`;
    return `1차 보완 ${won(f)}만원(축 전체 ${won(t)}만원)`;
  };
  /* v6.1 — 직접 기재 담보를 포함한 실포값. 모델과 같은 정의를 씁니다. */
  const effOf = (s) => Number(s && (s.eff != null ? s.eff : s.val)) || 0;
  const effSumOf = (p) => (p && p.subs && p.subs.length) ? p.subs.reduce((a, s) => a + effOf(s), 0) : Number((p && p.val) || 0) || 0;
  const effCntOf = (p) => (p && p.subs && p.subs.length) ? p.subs.filter((s) => effOf(s) > 0).length : (Number(p && p.val) > 0 ? 1 : 0);

  const GROUPS = [
    { key: 'all', label: '전체', from: 1 },
    { key: 'summary', label: '요약', from: 1, to: 6 },
    { key: 'cancer', label: '암', from: 7, to: 11 },
    { key: 'brain', label: '뇌', from: 12, to: 15 },
    { key: 'heart', label: '심장', from: 16, to: 19 },
    { key: 'surgery', label: '수술', from: 20, to: 22 },
    { key: 'care', label: '간병', from: 23, to: 25 },
    { key: 'steady', label: '실손·노후', from: 26, to: 27 },
    { key: 'road', label: '로드맵', from: 28, to: 30 }
  ];

  let S = null, H = null, slides = [], cur = 0, needOnly = false, built = false, lastSig = '';

  /* v5.7 — 시니어 큰 글씨 모드 (localStorage에 유지) */
  const SENIOR_KEY = 'bojang.senior.v1';
  let seniorOn = false;
  function lsBool(key) { try { return localStorage.getItem(key) === '1'; } catch (e) { return false; } }
  function lsSave(key, v) { try { localStorage.setItem(key, v ? '1' : '0'); } catch (e) { /* private mode */ } }

  /* 4라운드 보완검증 — 고객 화면(덱) 첫 진입에만 "가림 모드 제안"을 한 줄 띄웁니다.
     가림 모드 기본값은 OFF 그대로입니다. 닫으면 그 기기에서는 다시 뜨지 않습니다(1회 닫기). */
  const PRIVACY_HINT_KEY = 'bojang.privacyHint.v1';
  function privacyOn() {
    try { return !!(root.BojangSmartKey && root.BojangSmartKey.privacy && root.BojangSmartKey.privacy.enabled()); } catch (e) { return false; }
  }
  function privacyHint(el, force) {
    if (!el) return false;
    if (privacyOn() || (force !== true && lsBool(PRIVACY_HINT_KEY))) { el.hidden = true; return false; }
    el.hidden = false;
    return true;
  }
  function applySenior(on) {
    seniorOn = !!on;
    const deck = $('#deck');
    if (deck) deck.classList.toggle('senior', seniorOn);
    const btn = $('#deck-senior');
    if (btn) {
      btn.classList.toggle('is-on', seniorOn);
      btn.setAttribute('aria-pressed', String(seniorOn));
    }
    return seniorOn;
  }

  /* v5.2 — 베타 기간에는 30장 전체가 잠금 없이 열립니다 (unlocked()가 잠금을 판정) */
  function unlocked() { return !!(root.BojangPlan && root.BojangPlan.unlocked && root.BojangPlan.unlocked()); }
  function isPro() { return unlocked(); }
  function freeLimit() { return (root.BojangPlan && root.BojangPlan.FREE_SLIDES) || 6; }
  function locked(no) { return !unlocked() && Number(no) > freeLimit(); }
  function askUpgrade() {
    root.__deckLockNo = cur;
    if (root.BojangPlan) root.BojangPlan.openPaywall('deck');
    else if (H && H.upgrade) H.upgrade('deck');
  }

  /* =========================================================
     작은 SVG 부품
     ========================================================= */
  function ringSVG(score, letter, size) {
    const s = size || 132, R = s / 2 - 11, C = 2 * Math.PI * R;
    const dash = C * (1 - clamp(score, 0, 100) / 100);
    return `<svg viewBox="0 0 ${s} ${s}" class="sl-ring" role="img" aria-label="종합 점수 ${score}점">
      <defs><linearGradient id="rg4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8ff0dc"/><stop offset="100%" stop-color="#0fb093"/></linearGradient></defs>
      <circle cx="${s / 2}" cy="${s / 2}" r="${R}" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="9"/>
      <circle cx="${s / 2}" cy="${s / 2}" r="${R}" fill="none" stroke="url(#rg4)" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${dash.toFixed(1)}" transform="rotate(-90 ${s / 2} ${s / 2})"/>
      <text x="${s / 2}" y="${s / 2 - 2}" text-anchor="middle" class="sl-ring-num">${score}</text>
      <text x="${s / 2}" y="${s / 2 + 16}" text-anchor="middle" class="sl-ring-sub">${esc(letter)}</text>
    </svg>`;
  }

  function donutSVG(segs, center, label) {
    const total = segs.reduce((a, s) => a + s.value, 0) || 1;
    const R = 52, C = 2 * Math.PI * R;
    let off = 0;
    const arcs = segs.map((sg) => {
      const len = (sg.value / total) * C;
      const a = `<circle cx="64" cy="64" r="${R}" fill="none" stroke="${sg.color}" stroke-width="16"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 64 64)"/>`;
      off += len;
      return sg.value > 0 ? a : '';
    }).join('');
    return `<svg viewBox="0 0 128 128" class="sl-donut" role="img" aria-label="보장 항목 분포">
      <circle cx="64" cy="64" r="${R}" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="16"/>
      ${arcs}
      <text x="64" y="60" text-anchor="middle" class="sl-donut-num">${center}</text>
      <text x="64" y="78" text-anchor="middle" class="sl-donut-sub">${esc(label)}</text>
    </svg>`;
  }

  function radarSVG(axes, o) {
    o = o || {};
    /* v4.2: viewBox 좌우·상하 여백을 넉넉히 잡아 축 라벨이 잘리지 않게 합니다.
       라벨은 어두운 배경 위에서도 읽히도록 흰색(#FFFFFF) 계열로 그립니다. */
    const W = o.w || 340, H = o.h || 300;
    const cx = W / 2, cy = H / 2 - 10, R = Math.min(W, H) * 0.30;
    const n = axes.length;
    const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, k) => [cx + Math.cos(ang(i)) * R * k, cy + Math.sin(ang(i)) * R * k];
    const ring = (k) => axes.map((_, i) => pt(i, k).map((v) => v.toFixed(1)).join(',')).join(' ');
    let out = `<svg viewBox="0 0 ${W} ${H}" class="sl-radar" role="img" aria-label="보장 밸런스 레이더">`;
    [0.25, 0.5, 0.75, 1].forEach((k) => { out += `<polygon points="${ring(k)}" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="1"/>`; });
    axes.forEach((_, i) => {
      const p = pt(i, 1);
      out += `<line x1="${cx}" y1="${cy}" x2="${p[0].toFixed(1)}" y2="${p[1].toFixed(1)}" stroke="rgba(255,255,255,.12)" stroke-width="1"/>`;
    });
    const dp = axes.map((a, i) => pt(i, clamp(a.value, 0.04, 1)));
    out += `<polygon points="${dp.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="rgba(143,240,220,.22)" stroke="#8ff0dc" stroke-width="2" stroke-linejoin="round"/>`;
    dp.forEach((p) => { out += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.4" fill="#8ff0dc"/>`; });
    axes.forEach((a, i) => {
      const p = pt(i, 1.22);
      const anchor = p[0] < cx - 4 ? 'end' : p[0] > cx + 4 ? 'start' : 'middle';
      out += `<text x="${p[0].toFixed(1)}" y="${(p[1] + 3).toFixed(1)}" text-anchor="${anchor}" class="sl-radar-label">${esc(a.label)}</text>`;
      out += `<text x="${p[0].toFixed(1)}" y="${(p[1] + 17).toFixed(1)}" text-anchor="${anchor}" class="sl-radar-value">${Math.round(a.value * 100)}%</text>`;
    });
    out += `</svg>`;
    return out;
  }

  function bar(value, tone, label) {
    const pct = Math.round(clamp(value, 0, 1) * 100);
    return `<div class="sl-bar${tone ? ' tone-' + tone : ''}"><i style="width:${pct === 0 ? 0 : Math.max(2, pct)}%"></i></div>`;
  }

  function statTile(label, value, sub, tone) {
    return `<div class="sl-tile${tone ? ' tone-' + tone : ''}">
      <span class="st-label">${esc(label)}</span>
      <b class="st-value">${value}</b>
      ${sub ? `<span class="st-sub">${esc(sub)}</span>` : ''}
    </div>`;
  }

  function noteBox(text, tone) {
    return `<div class="sl-note${tone ? ' tone-' + tone : ''}">${text}</div>`;
  }

  /* =========================================================
     v5.7 — 불완전판매 방지 경고 배지 (고객 화면)
     SALE_WARNINGS의 문장을 고객이 읽는 그대로 보여줍니다.
     ========================================================= */
  function warnCard(key) {
    const W = (typeof SALE_WARNINGS !== 'undefined') ? SALE_WARNINGS[key] : null;
    if (!W) return '';
    return `<div class="sl-warn" role="note" aria-label="불완전판매 방지 안내 — ${esc(W.label)}">
      <div class="sw-head"><b>⚠ 불완전판매 방지 · ${esc(W.label)}</b><span>${esc(W.title || '상담 시 구두 설명 필수')}</span></div>
      <ul>${W.items.map((it) => `<li>${esc(it)}</li>`).join('')}</ul>
    </div>`;
  }

  /* =========================================================
     v5.7 — 갱신형 vs 비갱신형 20년 보험료 추이 차트 (SVG)
     ========================================================= */
  function renewChartSVG(tr) {
    const W = 360, H = 188;
    const l = 36, r = 10, t = 34, b = 30;
    const pw = W - l - r, ph = H - t - b;
    const maxY = Math.max(1, tr.max * 1.12);
    const X = (yr) => l + (yr / 20) * pw;
    const Y = (v) => t + ph - (v / maxY) * ph;
    const pts = (arr) => arr.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    const grid = [0, 0.5, 1].map((k) => `<line x1="${l}" y1="${(t + ph - k * ph).toFixed(1)}" x2="${l + pw}" y2="${(t + ph - k * ph).toFixed(1)}" class="rc-grid"/>`).join('');
    const ylab = [0, 0.5, 1].map((k) => `<text x="${l - 5}" y="${(t + ph - k * ph + 3).toFixed(1)}" class="rc-axis" text-anchor="end">${won(Math.round(maxY * k))}</text>`).join('');
    const xlab = tr.ticks.map((yr) => `<line x1="${X(yr).toFixed(1)}" y1="${t}" x2="${X(yr).toFixed(1)}" y2="${t + ph}" class="rc-grid"/>` +
      `<text x="${X(yr).toFixed(1)}" y="${t + ph + 13}" class="rc-axis rc-strong" text-anchor="${yr === 0 ? 'start' : yr === 20 ? 'end' : 'middle'}">${yr === 0 ? '현재' : '+' + yr + '년'}</text>` +
      `<text x="${X(yr).toFixed(1)}" y="${t + ph + 23}" class="rc-axis" text-anchor="${yr === 0 ? 'start' : yr === 20 ? 'end' : 'middle'}">${tr.startAge + yr}세</text>`).join('');
    const area = `M ${X(0).toFixed(1)},${(t + ph).toFixed(1)} L ` + tr.years.map((yr, i) => `${X(yr).toFixed(1)},${Y(tr.renew[i]).toFixed(1)}`).join(' L ') + ` L ${X(20).toFixed(1)},${(t + ph).toFixed(1)} Z`;
    const cross = tr.crossYear == null ? '' : (() => {
      const cx = X(tr.crossYear), cy = Y(tr.level[Math.min(20, Math.round(tr.crossYear))]);
      const label = tr.crossYear === 0 ? '이미 역전' : `${tr.crossYear}년 뒤 역전`;
      const bw = 46;
      const bx = Math.min(l + pw - bw, Math.max(l, cx - bw / 2));
      return `<line x1="${cx.toFixed(1)}" y1="${t}" x2="${cx.toFixed(1)}" y2="${(t + ph).toFixed(1)}" class="rc-cross"/>` +
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.4" class="rc-dot"/>` +
        `<rect x="${bx.toFixed(1)}" y="${(t - 15).toFixed(1)}" width="${bw}" height="13" rx="6.5" class="rc-pill"/>` +
        `<text x="${(bx + bw / 2).toFixed(1)}" y="${(t - 5.6).toFixed(1)}" class="rc-pill-t" text-anchor="middle">${label}</text>`;
    })();
    return `<figure class="sl-chart">
      <div class="rc-head"><b>20년 예상 보험료 추이</b><span>월 ${won(tr.base)}만원 기준 · 세로축 만원</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="갱신형과 비갱신형 20년 보험료 추이 차트">
        ${grid}${ylab}${xlab}
        <path d="${area}" class="rc-area"/>
        <polyline points="${pts(tr.level)}" class="rc-line rc-level"/>
        <polyline points="${pts(tr.renew)}" class="rc-line rc-renew"/>
        ${cross}
        <text x="${(X(20) - 2).toFixed(1)}" y="${(Y(tr.at20.renew) - 6).toFixed(1)}" class="rc-end rc-renew-t" text-anchor="end">${won(tr.at20.renew)}</text>
        <text x="${(X(20) - 2).toFixed(1)}" y="${(Y(tr.at20.level) + 11).toFixed(1)}" class="rc-end rc-level-t" text-anchor="end">${won(tr.at20.level)}</text>
        <g class="rc-legend">
          <line x1="${l}" y1="14" x2="${l + 14}" y2="14" class="rc-line rc-renew"/><text x="${l + 19}" y="17" class="rc-axis rc-strong">갱신형</text>
          <line x1="${l + 66}" y1="14" x2="${l + 80}" y2="14" class="rc-line rc-level"/><text x="${l + 85}" y="17" class="rc-axis rc-strong">비갱신형</text>
        </g>
      </svg>
      <figcaption>예시 시뮬레이션입니다. 갱신 5년 주기·연 나이 인상을 가정한 값이며, 실제 갱신 보험료는 증권의 갱신 보험료 표로 확인합니다.</figcaption>
    </figure>`;
  }

  function src(text) { return `<p class="sl-src">출처 · ${esc(text)}</p>`; }

  /* v6.1 — 5세대 vs 1~4세대 실손 시뮬레이터 결과 카드 */
  function silSimHTML(c) {
    return `<div class="ss-total"><span>연간 비급여 사용액</span><b>${won(c.cost.total)}<em>만원</em></b></div>
      <div class="ss-cols">
        <div class="ss-col"><span>1~4세대 자기부담</span><b>${won(c.old.self)}만원</b><em>보장 ${won(c.old.paid)}만원</em></div>
        <div class="ss-col is-five"><span>5세대 자기부담</span><b>${won(c.five.self)}만원</b><em>보장 ${won(c.five.paid)}만원</em></div>
      </div>
      <p class="ss-gap">5세대에서 새로 비는 금액 <b>${won(c.gap)}만원</b> — 도수·주사 ${won(c.five.excluded)}만원은 <b>보장 0원</b>입니다.</p>`;
  }

  /* =========================================================
     슬라이드 정의
     ========================================================= */
  function buildSlides(m) {
    const out = [];
    const P = PRIORITY;
    const add = (no, group, priority, inner, opts) => {
      const extra = opts || {};
      out.push(Object.assign({ no, group, priority, inner }, extra));
    };
    const needOf = (key) => {
      const row = m.rows.find((r) => r.item.key === key);
      return row ? row.level !== 'ok' : false;
    };
    const rowOf = (key) => m.rows.find((r) => r.item.key === key);
    /* v7.5.3 — 슬라이드 머리말의 순위는 우선순위 엔진 값으로 씁니다(고정 '1순위·암' 금지).
       HOLD(충족도 90% 이상)는 순위 대신 HOLD로 적습니다. */
    const rk = (key) => {
      const r = (m.rowsPri || m.rows).find((x) => x.item.key === key);
      if (!r) return '확인';
      if (r.pri && r.pri.hold) return '유지';
      return `${r.priRank || r.item.rank}순위`;
    };
    /* v4.2: 세부 항목은 위치가 아니라 키로 찾습니다 (수술·간병 축이 늘어나 위치가 바뀜) */
    const PK = (row, key) => (row && row.r.parts.find((p) => p.key === key)) || { val: 0, rec: 0, fill: 0, subs: [], pct: 0, option: null };
    const subN = (p) => (p.subs || []).filter((s) => effOf(s) > 0).length;
    const tierBox = (tiers, now, label) => tiers ? `
      <div class="tier-mini">
        <div class="tm-head"><span>${label}</span><b>${now != null ? won(now) + '만원' : ''}</b></div>
        <div class="tm-track" aria-hidden="true">
          <i style="left:0;width:${Math.max(2, Math.min(100, Math.round((Number(now || 0) / tiers.enough) * 100)))}%"></i>
          <span class="tm-mark" style="left:${Math.round((tiers.min / tiers.enough) * 100)}%"><em>최소 ${won(tiers.min)}</em></span>
          <span class="tm-mark" style="left:${Math.round((tiers.rec / tiers.enough) * 100)}%"><em>권장 ${won(tiers.rec)}</em></span>
          <span class="tm-mark end" style="left:100%"><em>충분 ${won(tiers.enough)}</em></span>
        </div>
        <p class="tm-note">${label} 기준선 — 최소 ${won(tiers.min)} · 권장 ${won(tiers.rec)} · 충분 ${won(tiers.enough)}만원</p>
      </div>` : '';

    /* ---------- 01 표지 ---------- */
    add(1, 'summary', null, `
      <div class="cover">
        <div class="cover-brand">
          <span class="cb-heart" aria-hidden="true">${root.BojangBrand && root.BojangBrand.get().logo
            ? `<img class="brand-logo" src="${root.BojangBrand.get().logo}" alt="">`
            : `<svg viewBox="0 0 120 100" fill="none">
              <path d="M60 36c0-10 8-18 19-18s19 9 19 21c0 17-19 30-38 42C41 69 22 56 22 39 22 27 31 18 42 18s18 8 18 18z" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M18 78c20 12 52 12 70-2 6-5 12-7 18-7" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" opacity=".6"/>
            </svg>`}
          </span>
          <span class="cb-name">${root.BojangBrand ? root.BojangBrand.nameHTML(root.BojangBrand.get().name) : '보험에 <em>반하다</em>'}</span>
        </div>
        <div class="cover-eyebrow">LIFE REPORT · BOJANG ANALYSIS</div>
        <h1 class="cover-title">${esc(m.client.name)}님의 <br>보장분석 리포트</h1>
        <p class="cover-lead">과도한 보장은 줄이고, 보완 후보는 채우는 <br>5대 담보 · 30장 시각화 리포트</p>
        <div class="cover-grade">
          <span class="cg-label">종합 보장등급</span>
          <b class="cg-letter">${m.letter}</b>
          <span class="cg-score">${m.score}점 / 100 · ${esc(m.grade.label)}</span>
        </div>
        <dl class="cover-meta">
          <div><dt>고객</dt><dd>${esc(m.client.name)}${m.client.insuranceAge != null ? ` · 보험나이 ${m.client.insuranceAge}세` : ` · ${esc(m.state.age)}대`}</dd></div>
          <div><dt>상령일</dt><dd>${m.client.ageDay ? ageText(m) : '생년월일 미입력'}</dd></div>
          <div><dt>상담일</dt><dd>${esc(m.dateLabel || '-')}</dd></div>
          <div><dt>담당</dt><dd>${esc(consultantText(m))}</dd></div>
        </dl>
        ${root.BojangBrand && root.BojangBrand.contactLine(root.BojangBrand.get()) ? `<p class="cover-contact">${esc(root.BojangBrand.contactLine(root.BojangBrand.get()))}</p>` : ''}
        <div class="cover-values">
          <span>보장분석</span><i></i><span>맞춤설계</span><i></i><span>가족보장</span><i></i><span>든든한미래</span>
        </div>
        <div class="cover-foot">이 리포트는 상담 참고용이며, 실제 지급 여부와 금액은 가입한 상품의 약관과 증권이 기준입니다.</div>
        ${m.state && m.state.sample ? '<div class="cover-sample" role="note">샘플 데이터 · 실제 고객 증권 값이 아닙니다</div>' : ''}
      </div>`, {});

    /* ---------- 02 종합 등급 ---------- */
    const dn = m.counts;
    add(2, 'summary', null, `
      <div class="sl-head"><span class="k">01 · 종합</span><h2>보장 등급과 항목 분포</h2>
        <p>세부 표보다 먼저, 지금 보장이 어느 정도 채워져 있는지 한 장으로 봅니다.</p></div>
      <div class="score-hero">
        ${ringSVG(m.score, m.letter)}
        <div class="score-copy">
          <span class="grade-pill tone-${m.grade.tone}">${esc(m.grade.label)} · ${m.letter}</span>
          <h3>${esc(m.grade.line)}</h3>
          <p>${esc(BojangModel.oneLine(m.state, m))}</p>
        </div>
      </div>
      <div class="dist-row">
        ${donutSVG([
          { value: dn.enough, color: '#0e9c86' },
          { value: dn.check, color: '#d9821b' },
          { value: dn.short, color: '#d9382f' },
          { value: dn.none, color: '#93a2b4' }
        ], dn.total, '개 항목')}
        <ul class="dist-legend">
          <li><i style="background:#0e9c86"></i>충분<b>${dn.enough}</b></li>
          <li><i style="background:#d9821b"></i>점검<b>${dn.check}</b></li>
          <li><i style="background:#d9382f"></i>보완 후보<b>${dn.short}</b></li>
          <li><i style="background:#93a2b4"></i>없음<b>${dn.none}</b></li>
        </ul>
      </div>
      <div class="tile-grid three">
        ${statTile('진단비·치료비·수술비 합계', `${won(m.totalSum)}<em>만원</em>`)}
        ${statTile('월 보험료', `${won(m.premium)}<em>만원</em>`, `연 ${won(m.annual)}만원`)}
        ${statTile('연 보험료 대비', m.ratio ? `${m.ratio.toFixed(1)}<em>배</em>` : '—', '12배 이상이면 균형(자체 기준)', m.ratio && m.ratio < 12 ? 'warn' : 'ok')}
      </div>`, {});

    /* ---------- 03 5대 우선순위 ---------- */
    add(3, 'summary', null, `
      <div class="sl-head"><span class="k">02 · 우선순위</span><h2>5대 담보, 어디부터 채울까</h2>
        <p>점수가 낮은 순서가 아니라, 실제 지출과 위험이 큰 순서로 봅니다.</p></div>
      <div class="pri-list">
        ${(m.rowsPri || m.rows).map((r) => `
          <div class="pri-row tone-${r.level}">
            <span class="pri-rank">${r.priRank || r.item.rank}</span>
            <div class="pri-body">
              <div class="pri-top"><strong>${esc(r.item.name)}</strong><span class="pri-sub">${esc(r.item.sub)}</span>
                <span class="pri-pct">${r.pct}%</span></div>
              ${bar(r.r.fill, r.level)}
              <div class="pri-sum">${esc(r.summary)}</div>
            </div>
            <span class="pri-badge tone-${r.level}">${esc(r.label)}</span>
          </div>`).join('')}
      </div>
      ${m.first
        ? `<div class="first-call"><span>1순위 보강</span><b>1순위 ${esc(m.first.item.name)}</b>
           <em>${m.first.pct}% · ${esc(m.first.label)}${m.first.gaps.length ? ` · ${gapScope(m.first)}` : ''}</em></div>
           ${m.thinnest && m.thinnest.item.key !== m.first.item.key ? `<p class="sl-src thin-line">충족도만 보면 <b>${esc(m.thinnest.item.name)} ${m.thinnest.pct}%</b>가 가장 낮습니다. 이 장의 1순위는 충족도에 상담가중·시급·실효·난이도를 더한 <b>우선순위 엔진</b> 기준입니다.</p>` : ''}`
        : noteBox('5대 담보가 기준선을 넘었습니다. 이제는 금액 조정과 갱신 대비가 남은 과제입니다.', 'ok')}
      <p class="sl-src">이 장의 순서와 1순위는 앱의 <b>우선순위 엔진</b>(BojangPriority — 충족도·상담가중·시급·실효·난이도) 하나로 계산합니다. 1장·10장 PDF와 설계사용 30장 플랜북도 같은 값을 씁니다.</p>`, {});

    /* ---------- 04 보유 계약 ---------- */
    const cs = m.contractStats;
    add(4, 'summary', null, `
      <div class="sl-head"><span class="k">03 · 포트폴리오</span><h2>보유 계약 ${cs.count ? `${cs.count}건` : ''}</h2>
        <p>월 보험료가 어느 계약에서 나가는지, 납입은 끝났는지, 만기는 언제인지 확인합니다.</p></div>
      ${cs.count ? `
        <div class="dk-ct-list">
          ${m.contracts.slice(0, 7).map((c) => `
            <div class="dk-ct-row">
              <div class="dk-ct-main">
                <div class="dk-ct-top"><strong>${esc(c.insurer || '보험사 미입력')}</strong>
                  <span class="dk-ct-renew ${c.renew ? 'is-renew' : ''}">${c.renew ? '갱신형' : '비갱신'}</span></div>
                <div class="dk-ct-prod">${esc(c.product || '상품명 미입력')}</div>
                <div class="dk-ct-meta"><span class="dk-ct-pay ${c.pay === '납입완료' ? 'is-done' : ''}">${esc(c.pay || '납입중')}</span>
                  <span>만기 ${esc(c.maturity || '미입력')}</span></div>
              </div>
              <b class="dk-ct-prem">${won(c.premium)}<em>만원</em></b>
            </div>`).join('')}
          ${cs.count > 7 ? `<p class="sl-src">외 ${cs.count - 7}건은 상담자 화면과 10장 상세 리포트에 있습니다.</p>` : ''}
        </div>
        <div class="tile-grid three">
          ${statTile('월 보험료 합계', `${won(cs.total)}<em>만원</em>`, `계약 ${cs.count}건`)}
          ${statTile('납입중', `${won(cs.activePremium)}<em>만원</em>`, `${cs.activeCount}건`)}
          ${statTile('납입완료', `${cs.paidUpCount}<em>건</em>`, cs.paidUpCount ? '보장만 유지 중' : '없음', 'ok')}
        </div>
        <div class="mini-note">
          <span>갱신형 비중 <b>${cs.renewShare}%</b></span>
          ${bar(cs.renewShare / 100, cs.renewShare >= 60 ? 'need' : 'ok')}
          ${cs.shortMaturityCount ? `<span class="warn-text">만기 80·90세 계약 ${cs.shortMaturityCount}건 — 노후에 보장이 먼저 끊깁니다</span>` : '<span class="ok-text">만기 100세·종신 중심이면 노후 유지에 유리합니다</span>'}
        </div>`
        : noteBox('계약을 입력하면 이 장이 포트폴리오 표로 채워집니다. 증권의 보험사·상품명·월 보험료·납입상태·만기를 함께 적습니다.', 'info')}`, {});

    /* ---------- 05 월 보험료 배분 ---------- */
    /* v6.1 — 고객 데이터와 무관한 고정값을 '고객의 배분'으로 오인하지 않도록 제목·라벨·근거를 명시합니다.
       (계약별 담보 구분 입력이 없어 실제 배분 비중을 계산할 수 없습니다.) */
    const alloc = [
      { label: '진단비', v: 45, color: '#0b2545' },
      { label: '치료·수술', v: 20, color: '#1264b0' },
      { label: '실손', v: 25, color: '#3b8fd4' },
      { label: '간병·기타', v: 10, color: '#0fb093' }
    ];
    add(5, 'summary', null, `
      <div class="sl-head"><span class="k">04 · 배분</span><h2>업계 통상 권장 배분 (예시)</h2>
        <p><b>이 고객의 현재 배분이 아닙니다.</b> 증권 항목을 진단비·치료·실손·간병으로 나누어 본 통상 비율입니다.</p></div>
      <div class="alloc-wrap">
        <div class="alloc-bar">
          ${alloc.map((a) => `<i style="width:${a.v}%;background:${a.color}">${a.v}%</i>`).join('')}
        </div>
        <ul class="alloc-legend">
          ${alloc.map((a) => `<li><i style="background:${a.color}"></i>${a.label}<b>${a.v}%</b></li>`).join('')}
        </ul>
      </div>
      <div class="tile-grid two">
        ${statTile('현재 월 보험료', `${won(m.premium)}<em>만원</em>`, `연 ${won(m.annual)}만원`)}
        ${statTile('계약 합계', cs.count ? `${won(cs.total)}<em>만원</em>` : '—', cs.count ? `계약 ${cs.count}건` : '계약 미입력')}
      </div>
      ${noteBox('위 배분은 상품·연령에 따라 달라지는 <b>권장 예시</b>입니다(진단비 중심 설계 관행). 실제 이 고객의 배분은 계약별 담보 구분을 입력해야 계산됩니다. 배분을 바꾸는 방법은 해지가 아니라 특약 정리(배서)이고, 아낀 보험료는 가장 비어 있는 칸으로 옮깁니다.', 'info')}`, {});

    /* ---------- 06 4축 레이더 ---------- */
    const axis = (key) => {
      const r = rowOf(key);
      return r ? r.r.fill : 0;
    };
    const axes4 = [
      { label: '진단비', value: (PK(rowOf('cancer'), 'general').fill + PK(rowOf('brain'), 'dx').fill + PK(rowOf('heart'), 'dx').fill) / 3 },
      { label: '치료·수술', value: (PK(rowOf('cancer'), 'treatment').fill + PK(rowOf('brain'), 'treat').fill + PK(rowOf('heart'), 'treat').fill + rowOf('surgery').r.fill) / 4 },
      { label: '실손', value: m.state.silson === 'none' ? 0 : 1 },
      { label: '간병·요양', value: (PK(rowOf('care'), 'daily').fill + PK(rowOf('care'), 'ltc').fill + PK(rowOf('care'), 'nursing').fill) / 3 }
    ];
    add(6, 'summary', null, `
      <div class="sl-head"><span class="k">05 · 밸런스</span><h2>4축 보장 밸런스</h2>
        <p>한쪽만 두꺼우면 실제 지출 앞에서 빈틈이 생깁니다. 네 축을 함께 봅니다.</p></div>
      <div class="radar-wrap">${radarSVG(axes4)}</div>
      <ul class="axis-list">
        ${axes4.map((a) => `<li><span>${a.label}</span>${bar(a.value, a.value >= 0.9 ? 'ok' : a.value >= 0.5 ? 'need' : 'gap')}<b>${Math.round(a.value * 100)}%</b></li>`).join('')}
      </ul>
      ${noteBox(`${axes4.slice().sort((a, b) => a.value - b.value)[0].label} 축이 가장 얇습니다. 이 축부터 한 칸 채우면 전체 균형이 가장 빠르게 좋아집니다.`, 'info')}`, {});

    /* ---------- 07 암 현재 vs 권장 ---------- */
    const cr = rowOf('cancer');
    const treat = PK(cr, 'treatment');
    const tsubs = treat.subs || [];
    const treatHave = tsubs.filter((s) => effOf(s) > 0).length;
    const treatEff = effSumOf(treat);
    const treatCustom = tsubs.reduce((a, s) => a + Number(s.custom || 0) + Number(s.cross || 0), 0);
    add(7, 'cancer', 'cancer', `
      <div class="sl-head"><span class="k">${rk('cancer')} · 암</span><h2>암 보장, 지금 vs 권장</h2>
        <p>진단비(목돈)와 치료비(장기)를 나눠서 봅니다. 치료비는 5종으로 쪼개서 빈 칸을 찾습니다.</p></div>
      ${tierBox(m.tiers.cancer, PK(cr, 'general').val, '일반암 진단비')}
      <div class="cmp-grid">
        ${[
          { label: '일반암 진단비', p: PK(cr, 'general') },
          { label: '유사암 진단비', p: PK(cr, 'similar') }
        ].map((c) => `
          <div class="cmp-card">
            <span class="cc-label">${c.label}</span>
            <div class="cc-values"><b${Number(c.p.val) > 0 ? '' : ' class="bool off"'}>${Number(c.p.val) > 0 ? `${won(c.p.val)}<em>만원</em>` : '없음'}</b><span>권장 ${won(c.p.rec)}만원</span></div>
            ${bar(c.p.fill, c.p.fill >= 0.99 ? 'ok' : c.p.fill > 0 ? 'need' : 'gap')}
            <span class="cc-pct">충족 ${Math.round(c.p.fill * 100)}%</span>
          </div>`).join('')}
        <div class="cmp-card" style="grid-column:1 / -1;">
          <span class="cc-label">재진단·전이 보장</span>
          <div class="cc-values"><b class="bool ${PK(cr, 'recur').val ? 'on' : 'off'}">${PK(cr, 'recur').val ? '보유' : '없음'}</b><span>두 번째 진단 대비</span></div>
          ${bar(PK(cr, 'recur').val ? 1 : 0, PK(cr, 'recur').val ? 'ok' : 'gap')}
          <span class="cc-pct">${PK(cr, 'recur').val ? '준비됨' : '1회한이면 재발 시 지급 없음'}</span>
        </div>
      </div>
      <div class="t5">
        <div class="t5-head"><b>암 주요치료비 5종</b><span>합계 ${won(treatEff)}만원 / 권장 ${won(treat.rec)}만원 · ${treatHave}/5종 보유${treatCustom > 0 ? ` · 직접 기재 ${won(treatCustom)} 포함` : ''}</span></div>
        <div class="t5-rows">
          ${tsubs.map((s) => `
            <div class="t5-row${effOf(s) > 0 ? '' : ' is-off'}">
              <span class="t5-l">${esc(s.label)}${Number(s.custom || 0) + Number(s.cross || 0) > 0 ? '<em class="t5-tag">직접 기재</em>' : ''}</span>
              <span class="t5-v">${effOf(s) > 0 ? `${won(effOf(s))}만원` : '없음'}</span>
              <div class="t5-bar"><i style="width:${Math.max(2, Math.min(100, s.pct))}%;background:${s.pct >= 100 ? '#12A594' : s.pct > 0 ? '#E8952E' : '#E05B52'}"></i></div>
              <b class="t5-p" style="color:${s.pct >= 100 ? '#0a6b57' : s.pct > 0 ? '#a5620f' : '#b3261e'}">${s.pct}%</b>
            </div>`).join('')}
        </div>
      </div>
      ${cr.gaps.length ? noteBox(`보완 후보 — ${cr.gaps.map((g) => `${g.label} ${won(g.need)}만원`).join(' · ')}`, 'warn') : noteBox('주요 금액은 기준선을 넘었습니다. 다음은 재진단·지급 횟수 점검입니다.', 'ok')}`, { need: needOf('cancer') });

    /* ---------- 08 암 보장 구조 ---------- */
    add(8, 'cancer', 'cancer', `
      <div class="sl-head"><span class="k">${rk('cancer')} · 암</span><h2>일반암 · 유사암 · 치료비 구조</h2>
        <p>같은 "암"이라도 담보가 다릅니다. 어디에 들어가는 암인지에 따라 지급액이 달라집니다.</p></div>
      <div class="struct">
        <div class="struct-box">
          <div class="sb-head"><b>일반암</b><span>C00~C97</span></div>
          <p>악성신생물 분류표 전체에서 유사암을 뺀 범위. 진단비 100% 기준입니다.</p>
          <div class="sb-inner">
            <div class="sb-inner-head">유사암 4종 · 별도 담보</div>
            <div class="code-chips">
              <span>C73 갑상선</span><span>C44 기타피부</span><span>D00~D09 제자리</span><span>D37~D48 경계성</span>
            </div>
            <p class="sb-note">일반암보다 낮은 금액. 담보가 없으면 지급액이 0원일 수 있습니다.</p>
          </div>
        </div>
        <div class="struct-side">
          <div class="side-card"><span>진단비</span><b>진단 순간 목돈</b><p>치료로 일을 쉬는 동안의 생활비·소득 공백을 메웁니다.</p></div>
          <div class="side-card"><span>주요치료비 5종</span><b>치료 기간의 비용</b><p>암수술 · 항암약물 · 항암방사선 · 중환자실 · 비급여. 진단비와 별도 축입니다.</p></div>
          <div class="side-card"><span>재진단</span><b>두 번째 진단</b><p>1회한 담보는 한 번 지급되면 끝입니다. 재발·전이는 별도 담보가 필요합니다.</p></div>
        </div>
      </div>
      ${warnCard('cancer')}`, { need: needOf('cancer') });

    /* ---------- 09 국가암등록통계 ---------- */
    add(9, 'cancer', 'cancer', `
      <div class="sl-head"><span class="k">${rk('cancer')} · 암</span><h2>숫자로 보는 암</h2>
        <p>암은 "짧게 끝나는 병"이 아니라 진단 후 오래 관리하는 병입니다.</p></div>
      <div class="big-stat">
        <span class="bs-label">5년 상대생존율</span>
        <b class="bs-value">73.7<em>%</em></b>
        <p class="bs-desc">같은 나이·성별 일반인과 비교해 5년 생존 확률이 약 73.7% 수준이라는 뜻입니다(상대생존율). 그래서 치료비와 소득 공백이 오래 이어집니다.</p>
      </div>
      <div class="tile-grid two">
        ${statTile('사망원인 1위', '24.8<em>%</em>', '암 — 통계청 2024')}
        ${statTile('3대 중증질환 합산', '41.1<em>%</em>', '암·심장·뇌혈관')}
      </div>
      <div class="pct-rows">
        <div class="pct-row"><span>남자 평생 발생 확률</span><div class="pr-track"><i style="width:44.6%"></i></div><b>44.6%</b></div>
        <div class="pct-row"><span>여자 평생 발생 확률</span><div class="pr-track"><i style="width:38.2%"></i></div><b>38.2%</b></div>
      </div>
      ${src('보건복지부·중앙암등록본부 2023 국가암등록통계 · 통계청 2024 사망원인통계')}`, { need: needOf('cancer') });

    /* ---------- 10 암 치료비·소득 공백 ---------- */
    add(10, 'cancer', 'cancer', `
      <div class="sl-head"><span class="k">${rk('cancer')} · 암</span><h2>치료비와 소득 공백</h2>
        <p>병원비는 실손이 일부 막아줍니다. 하지만 일을 못 해서 생기는 돈은 실손이 메우지 못합니다.</p></div>
      <ol class="flow">
        <li><span>진단</span><b>치료 일정이 시작</b><p>수술·항암·방사선 일정이 잡히고, 그 기간 일을 쉬게 됩니다.</p></li>
        <li><span>치료</span><b>비급여가 커지는 구간</b><p>표적·면역항암, 비급여 주사·검사는 실손 한도와 자기부담이 따로 붙습니다.</p></li>
        <li><span>회복</span><b>5년 정기검진</b><p>치료가 끝나도 검진과 관리가 이어집니다. 소득은 천천히 돌아옵니다.</p></li>
      </ol>
      <div class="two-col">
        <div class="col-card ok"><b>실손이 메우는 것</b><p>입원·통원 의료비 중 급여와 한도 내 비급여. 쓴 만큼 돌려받는 구조입니다.</p></div>
        <div class="col-card gap"><b>실손이 못 메우는 것</b><p>일을 못 해 생기는 소득 공백, 한도 밖 비급여, 간병·생활비. 그래서 진단비가 필요합니다.</p></div>
      </div>
      ${noteBox('5세대 실손은 비중증 비급여가 연 1,000만원·자기부담 50%입니다. 치료가 길어지면 이 한도가 먼저 걸립니다.', 'info')}`, { need: needOf('cancer') });

    /* ---------- 11 암 보완 방향 ---------- */
    add(11, 'cancer', 'cancer', `
      <div class="sl-head"><span class="k">${rk('cancer')} · 암</span><h2>암 보완 방향</h2>
        <p>한 번에 다 채우지 않습니다. 지금 비어 있는 칸부터 순서대로.</p></div>
      <ol class="steps-list">
        <li><b>① 유사암 칸</b><p>갑상선·제자리·경계성은 일반암에서 빠집니다. 별도 담보가 없으면 0원입니다.</p><em>${PK(cr, 'similar').val ? `현재 ${won(PK(cr, 'similar').val)}만원` : '현재 없음'} → 권장 ${won(PK(cr, 'similar').rec)}만원</em></li>
        <li><b>② 치료비 5종</b><p>표적·면역항암 시대에는 진단비만으로는 확인이 어렵습니다. 암수술·항암약물·항암방사선·중환자실·비급여를 따로 봅니다.</p><em>5종 중 ${treatHave}종 · ${won(treatEff)}만원 → 권장 ${won(treat.rec)}만원</em></li>
        <li><b>③ 재진단 칸</b><p>1회한 담보는 재발·전이 때 다시 나오지 않습니다. 두 번째 진단을 따로 준비합니다.</p><em>${PK(cr, 'recur').val ? '보유' : '없음'} → 보유 권장</em></li>
      </ol>
      ${treatHave < 5 ? noteBox(`비어 있는 치료비 — ${tsubs.filter((s) => !(effOf(s) > 0)).map((s) => s.label).join(' · ')}`, 'warn') : noteBox('치료비 5종이 모두 채워졌습니다. 이제는 지급 횟수(1회한·재진단)와 가입 시점을 확인합니다.', 'ok')}
      ${(() => {
        const tl = BojangModel.oneTimeTimeline(m.state);
        return `<div class="t5 one-time">
          <div class="t5-head"><b>1회한 vs 연 1회한 — 10년 누적</b><span>${won(tl.amount)}만원 기준${tl.assumed ? ' (예시)' : ''}</span></div>
          <div class="ot-strip">
            <span>1회한 <b>${won(tl.totals.once)}</b></span>
            <span>연 1회한(최대 10년) <b class="ot-hot">${won(tl.totals.annual)}</b></span>
            <span>재진단 3년 주기 <b>${won(tl.totals.rejoin)}</b></span>
          </div>
          <p class="ot-note">10년 누적은 연 1회한이 ${tl.ratio}배 · 재진단이 ${tl.rejoinRatio}배입니다. 내 담보가 1회한인지 증권에서 먼저 확인하세요.</p>
        </div>`;
      })()}
      ${noteBox('가입 직후 90일은 보장이 시작되지 않고, 1년 안에 진단되면 절반만 지급되는 상품이 많습니다. 시작 시점을 함께 확인합니다.', 'warn')}
      ${src('권장 금액은 상담 보조용 예시이며, 실제 인수 조건과 보험료는 상품별로 다릅니다.')}`, { need: needOf('cancer') });

    /* ---------- 12 뇌 현재 vs 권장 ---------- */
    const br = rowOf('brain');
    const bDxP = PK(br, 'dx');
    const bDx = bDxP.dx || { subs: [], core: null, scenarios: [] };
    const bDxCore = bDx.core || { val: 0, rec: 2000, label: '뇌혈관질환 진단비' };
    const bDxSubs = bDxP.subs || [];
    const bT = PK(br, 'treat');
    const bTs = bT.subs || [];
    const dxRow = (s2) => `
      <div class="t5-row${s2.val > 0 ? '' : ' is-off'}">
        <span class="t5-l">${esc(s2.label.replace(/\s*진단비$/, ''))}</span>
        <span class="t5-v">${s2.val > 0 ? `${won(s2.val)}만원` : '0원'}</span>
        <div class="t5-bar"><i style="width:${Math.max(2, Math.min(100, s2.pct))}%;background:${s2.pct >= 100 ? '#12A594' : s2.pct > 0 ? '#E8952E' : '#E05B52'}"></i></div>
        <b class="t5-p" style="color:${s2.pct >= 100 ? '#0a6b57' : s2.pct > 0 ? '#a5620f' : '#b3261e'}">${s2.pct}%</b>
      </div>`;
    add(12, 'brain', 'brain', `
      <div class="sl-head"><span class="k">${rk('brain')} · 뇌</span><h2>뇌 보장, 어디까지 담았나</h2>
        <p>이름이 비슷한 세 담보가 있습니다. 뒤로 갈수록 보장 범위가 넓습니다.</p></div>
      <div class="concentric-wrap">
        <svg viewBox="0 0 300 260" class="sl-concentric" role="img" aria-label="뇌혈관질환·뇌졸중·뇌출혈 포함관계">
          <circle cx="150" cy="130" r="118" fill="#3A2628"/>
          <circle cx="150" cy="130" r="86" fill="#7A3F45"/>
          <circle cx="150" cy="130" r="54" fill="#C06A6A"/>
          <text x="150" y="42" text-anchor="middle" class="cg-t">뇌혈관질환</text>
          <text x="150" y="56" text-anchor="middle" class="cg-s">I60~I69 · 후유증 포함</text>
          <text x="150" y="86" text-anchor="middle" class="cg-t">뇌졸중</text>
          <text x="150" y="99" text-anchor="middle" class="cg-s">I60~I63·I65~I66</text>
          <text x="150" y="126" text-anchor="middle" class="cg-t">뇌출혈</text>
          <text x="150" y="139" text-anchor="middle" class="cg-s">I60~I62</text>
          <text x="150" y="168" text-anchor="middle" class="cg-s2">뇌경색 I63은 뇌졸중·뇌혈관에만</text>
          <text x="150" y="181" text-anchor="middle" class="cg-s2">대뇌동맥 협착 I65(경색 없음)·I66(경색 있음)은 상품별</text>
        </svg>
        <div class="conc-side">
          <div class="side-card"><span>핵심 범위 뇌혈관질환</span><b>${won(bDxCore.val)}만원</b><p>권장 2,000만원 · 뇌졸중 ${won((bDxSubs[1] || {}).val || 0)} · 뇌출혈 ${won((bDxSubs[2] || {}).val || 0)}만원</p></div>
          <div class="side-card"><span>권장 범위</span><b>뇌혈관질환 I60~I69</b><p>가장 흔한 뇌경색과 후유증까지 담는 범위입니다.</p></div>

        </div>
      </div>
      <div class="t5">
        <div class="t5-head"><b>뇌 진단비 3단계</b><span>핵심 뇌혈관 ${won(bDxCore.val)} / 권장 2,000만원</span></div>
        <div class="t5-rows">${bDxSubs.map(dxRow).join('')}</div>
        <div class="dx-scen-inline">${(bDx.scenarios || []).map((sc) => `<span><em>${esc(sc.label)}</em>${won(sc.sum)}만원</span>`).join('')}</div>
      </div>
      <div class="sl-treatline">
        <b>뇌 주요치료비 3종</b>
        <span>${subN(bT)}/3종 · ${won(effSumOf(bT))}만원 <em>/ 권장 ${won(bT.rec)}만원</em>${Number(bT.customVal || 0) + Number(bT.crossVal || 0) > 0 ? ` · 직접 기재 ${won(Number(bT.customVal || 0) + Number(bT.crossVal || 0))} 포함` : ''}</span>
        <i>${bTs.filter((s) => !(effOf(s) > 0)).map((s) => esc(s.label)).join(' · ') || '3종 모두 보유'}</i>
      </div>
      ${BojangModel.mainOf(m.state, 'brain') > 0 ? `<div class="sl-treatline main"><b>뇌·순환계 주요치료비</b><span>${won(m.state.cov.brain.main)}만원 <em>/ 통합형${BojangModel.mainSharedOf(m.state, 'brain') ? ' · 뇌·심장 공통' : ''}</em></span><i>혈전용해·수술 등을 한 담보로 묶은 통합형 — 단독 치료비 3종과 중복 지급 여부는 약관 확인</i></div>` : ''}
      ${bDx.gapWarn ? noteBox(`⚠ 범위 공백 — 뇌혈관질환 진단비가 0원입니다. 뇌경색(I63)은 뇌졸중 금액만 받고, 뇌혈관 후유증(I69)은 지급되지 않습니다.`, 'warn') : noteBox('진단 금액은 범위별 합산 — 뇌경색(I63)은 뇌혈관+뇌졸중, 뇌출혈(I61)은 세 담보. 혈전용해제(tPA)·기계적 혈전제거술은 별도 담보입니다.', 'info')}`, { need: needOf('brain') });

    /* ---------- 13 뇌 코드 비교 ---------- */
    add(13, 'brain', 'brain', `
      <div class="sl-head"><span class="k">${rk('brain')} · 뇌</span><h2>질병코드로 비교하기</h2>
        <p>증권의 담보명 뒤에 붙은 코드를 보면 실제 지급 범위가 보입니다.</p></div>
      <div class="code-table">
        <div class="ct-head"><span>담보</span><span>코드</span><span>지급 대상</span></div>
        ${[
          { n: '뇌혈관질환', c: 'I60~I69', d: '뇌출혈·뇌경색·협착·후유증(I69)까지' },
          { n: '뇌졸중', c: 'I60~I63·I65~I66', d: '뇌출혈 + 뇌경색(I63) 포함' },
          { n: '뇌출혈', c: 'I60~I62', d: '거미막하·뇌내·기타 두개내 출혈' },
          { n: '뇌경색', c: 'I63', d: '뇌졸중·뇌혈관 담보에만 포함' }
        ].map((r) => `<div class="ct-line"><b>${r.n}</b><code>${r.c}</code><span>${r.d}</span></div>`).join('')}
      </div>
      ${noteBox(`핵심 범위 금액은 <b>뇌혈관질환 ${won(bDxCore.val)}만원</b>입니다. ${bDxCore.val >= 2000 ? '기준선(2,000만원)을 넘었습니다. 유지가 원칙입니다.' : '뇌경색(I63)과 후유증(I69)이 빠지지 않았는지 확인이 필요합니다.'}`, bDxCore.val >= 2000 ? 'ok' : 'warn')}
      ${warnCard('brain')}
      ${src('KCD 한국표준질병·사인분류 기준 · 상품별 담보명과 지급 조건은 약관 확인')}`, { need: needOf('brain') });

    /* ---------- 14 심뇌 통계 ---------- */
    add(14, 'brain', 'brain', `
      <div class="sl-head"><span class="k">${rk('brain')} · 뇌</span><h2>막히는 쪽이 더 많습니다</h2>
        <p>가장 흔한 뇌혈관 사고는 출혈이 아니라 혈관이 막히는 뇌경색입니다.</p></div>
      <div class="ratio-hero">
        <div class="ratio-bars">
          <div class="rb"><span>뇌경색 I63</span><div class="rb-track"><i style="width:100%"></i></div><b>528,440명</b></div>
          <div class="rb"><span>뇌내출혈 I60~I62</span><div class="rb-track"><i style="width:19.6%;background:#d9821b"></i></div><b>103,375명</b></div>
        </div>
        <b class="ratio-big">약 5.1배</b>
      </div>
      <div class="tile-grid three">
        ${statTile('뇌경색 평균 입원', '62.7<em>일</em>')}
        ${statTile('1인당 진료비', '2,562<em>만원</em>')}
        ${statTile('뇌혈관 사망원인', '4위', '6.9% · 통계청 2024')}
      </div>
      ${noteBox('입원이 길고 후유증이 남는 병입니다. 진단비 하나로는 회복 기간의 생활비를 감당하기 어렵습니다.', 'info')}
      ${src('중앙심뇌혈관질환센터·건강보험통계 2023')}`, { need: needOf('brain') });

    /* ---------- 15 뇌 보완 방향 ---------- */
    add(15, 'brain', 'brain', `
      <div class="sl-head"><span class="k">${rk('brain')} · 뇌</span><h2>뇌 보완 방향</h2>
        <p>금액보다 범위가 먼저입니다. 좁은 담보를 넓히는 것이 출발점입니다.</p></div>
      <ol class="steps-list">
        <li><b>① 범위 정렬</b><p>뇌출혈 → 뇌졸중 → 뇌혈관질환 순으로 넓힙니다. 같은 보험료에서 범위를 바꾸는 방법이 있습니다.</p><em>뇌혈관 ${won(bDxCore.val)}만원 → 권장 뇌혈관질환 2,000만원 (I60~I69)</em></li>
        <li><b>② 치료비 축</b><p>혈전용해술·스텐트는 약관상 "수술"이 아니어서 수술비가 안 나올 수 있습니다. 혈전용해제·수술·중환자실 3종을 따로 봅니다.</p><em>3종 중 ${subN(bT)}종 · ${won(effSumOf(bT))}만원 → 권장 ${won(bT.rec)}만원</em></li>
        <li><b>③ 회복 구간</b><p>살아남아도 장해가 남으면 후유장해 담보로 지급률을 평가합니다. 재활·간병은 5순위와 연결됩니다.</p><em>후유장해·간병 담보 함께 확인</em></li>
      </ol>
      ${m.family.indexOf('brain') >= 0 ? noteBox('가족력에 뇌혈관이 있습니다. 생활 요인(혈압·혈당)과 함께 범위를 넓게 잡는 편이 안전합니다.', 'warn') : noteBox('가족력이 없어도 고혈압·당뇨·흡연으로 발생합니다. 지금 건강할 때 범위를 정리하는 것이 순서입니다.', 'info')}`, { need: needOf('brain') });

    /* ---------- 16 심장 현재 vs 권장 ---------- */
    const hr = rowOf('heart');
    const hDxP = PK(hr, 'dx');
    const hDx = hDxP.dx || { subs: [], core: null, scenarios: [] };
    const hDxCore = hDx.core || { val: 0, rec: 2000, label: '허혈성심장질환 진단비' };
    const hDxSubs = hDxP.subs || [];
    const hT = PK(hr, 'treat');
    const hTs = hT.subs || [];
    add(16, 'heart', 'heart', `
      <div class="sl-head"><span class="k">${rk('heart')} · 심장</span><h2>심장은 "막힌 혈관"이 기준</h2>
        <p>협심증과 급성심근경색은 같은 심장 질환이지만 보험에서는 다른 담보입니다.</p></div>
      <div class="concentric-wrap">
        <svg viewBox="0 0 300 260" class="sl-concentric" role="img" aria-label="심장질환·허혈성심장질환·급성심근경색 포함관계">
          <circle cx="150" cy="130" r="118" fill="#3A2628"/>
          <circle cx="150" cy="130" r="86" fill="#8C3A40"/>
          <circle cx="150" cy="130" r="54" fill="#E08A80"/>
          <text x="150" y="42" text-anchor="middle" class="cg-t">심장질환</text>
          <text x="150" y="56" text-anchor="middle" class="cg-s">부정맥·판막·심부전</text>
          <text x="150" y="86" text-anchor="middle" class="cg-t">허혈성심장</text>
          <text x="150" y="99" text-anchor="middle" class="cg-s">I20~I25</text>
          <text x="150" y="126" text-anchor="middle" class="cg-t">급성심근경색</text>
          <text x="150" y="139" text-anchor="middle" class="cg-s">I21~I23</text>
          <text x="150" y="168" text-anchor="middle" class="cg-s2">협심증 I20은 허혈성 담보에만</text>
        </svg>
        <div class="conc-side">
          <div class="side-card"><span>핵심 범위 허혈성심장</span><b>${won(hDxCore.val)}만원</b><p>권장 2,000만원 · 급성심근경색 ${won((hDxSubs[1] || {}).val || 0)}만원</p></div>
          <div class="side-card"><span>권장 범위</span><b>허혈성심장질환 I20~I25</b><p>스텐트 시술이 이뤄지는 협심증 단계까지 담습니다.</p></div>

        </div>
      </div>
      <div class="t5">
        <div class="t5-head"><b>심장 진단비 2단계</b><span>핵심 허혈성심장 ${won(hDxCore.val)} / 권장 2,000만원</span></div>
        <div class="t5-rows">${hDxSubs.map(dxRow).join('')}</div>
        <div class="dx-scen-inline">${(hDx.scenarios || []).map((sc) => `<span><em>${esc(sc.label)}</em>${won(sc.sum)}만원</span>`).join('')}</div>
      </div>
      <div class="t5">
        <div class="t5-head"><b>심장 주요치료비 3종</b><span>합계 ${won(effSumOf(hT))}만원 / 권장 ${won(hT.rec)}만원 · ${subN(hT)}/3종${Number(hT.customVal || 0) + Number(hT.crossVal || 0) > 0 ? ` · 직접 기재 ${won(Number(hT.customVal || 0) + Number(hT.crossVal || 0))} 포함` : ''}</span></div>
        <div class="t5-rows">
          ${hTs.map((s) => `
            <div class="t5-row${effOf(s) > 0 ? '' : ' is-off'}">
              <span class="t5-l">${esc(s.label)}${Number(s.custom || 0) + Number(s.cross || 0) > 0 ? '<em class="t5-tag">직접 기재</em>' : ''}</span>
              <span class="t5-v">${effOf(s) > 0 ? `${won(effOf(s))}만원` : '없음'}</span>
              <div class="t5-bar"><i style="width:${Math.max(2, Math.min(100, s.pct))}%;background:${s.pct >= 100 ? '#12A594' : s.pct > 0 ? '#E8952E' : '#E05B52'}"></i></div>
              <b class="t5-p" style="color:${s.pct >= 100 ? '#0a6b57' : s.pct > 0 ? '#a5620f' : '#b3261e'}">${s.pct}%</b>
            </div>`).join('')}
        </div>
      </div>
      ${BojangModel.mainOf(m.state, 'heart') > 0 ? `<div class="sl-treatline main"><b>심장·순환계 주요치료비</b><span>${won(m.state.cov.heart.main)}만원 <em>/ 통합형${BojangModel.mainSharedOf(m.state, 'heart') ? ' · 뇌·심장 공통' : ''}</em></span><i>스텐트·우회로 등 여러 치료를 한 담보로 묶은 통합형</i></div>` : ''}
      ${hDx.gapWarn ? noteBox(`⚠ 범위 공백 — 허혈성심장질환 진단비가 0원입니다. 협심증(I20)과 스텐트 시술 구간이 지급되지 않고, 급성심근경색만 이 담보에서 나옵니다.`, 'warn') : noteBox('협심증(I20)은 허혈성심장에서만, 급성심근경색(I21)은 두 담보가 합산됩니다. 스텐트·우회로는 수술비 담보와 1년 미만 50% 감액을 함께 확인하세요.', 'warn')}`, { need: needOf('heart') });

    /* ---------- 17 심장 위험요인 ---------- */
    add(17, 'heart', 'heart', `
      <div class="sl-head"><span class="k">${rk('heart')} · 심장</span><h2>심장 위험요인</h2>
        <p>심장질환은 사망원인 2위(9.4%)입니다. 위험요인은 대부분 관리 가능한 것들입니다.</p></div>
      <div class="risk-grid">
        ${['고혈압', '당뇨', '이상지질혈증', '흡연', '가족력', '스트레스·수면'].map((r, i) => `
          <div class="risk-card${m.family.indexOf('heart') >= 0 && r === '가족력' ? ' is-on' : ''}">
            <span class="rk-no">${i + 1}</span><b>${r}</b>
          </div>`).join('')}
      </div>
      <div class="callout-line">
        <b>스텐트 시술은 대부분 협심증 단계에서 이뤄집니다.</b>
        <p>급성심근경색 담보만 있으면 그 시술이 보장 밖입니다. 그래서 범위를 허혈성심장질환까지 넓히는 것입니다.</p>
      </div>
      ${src('통계청 2024 사망원인통계 · KCD 질병분류')}`, { need: needOf('heart') });

    /* ---------- 18 심장 보완 방향 ---------- */
    add(18, 'heart', 'heart', `
      <div class="sl-head"><span class="k">${rk('heart')} · 심장</span><h2>심장 보완 방향</h2>
        <p>범위를 넓히는 것이 먼저, 금액은 그다음입니다.</p></div>
      <ol class="steps-list">
        <li><b>① 범위</b><p>급성심근경색 → 허혈성심장질환(I20~I25)으로 넓힙니다. 같은 보험료 안에서 조정되는 경우가 많습니다.</p><em>허혈성 ${won(hDxCore.val)}만원 → 권장 허혈성 I20~I25 2,000만원</em></li>
        <li><b>② 수술비</b><p>스텐트·관상동맥우회술이 수술비 지급 대상인지 약관의 수술 분류표로 확인합니다.</p><em>3종 중 ${subN(hT)}종 · ${won(effSumOf(hT))}만원 → 권장 ${won(hT.rec)}만원</em></li>
        <li><b>③ 약값·관리</b><p>한 번 막히면 항혈전제를 오래 복용합니다. 진단비·수술비·약값을 함께 봅니다.</p><em>부정맥·판막·심부전 담보도 확인</em></li>
      </ol>
      ${m.family.indexOf('heart') >= 0 ? noteBox('가족력에 심장 질환이 있습니다. 스텐트 시술 구간이 담보에 들어 있는지가 핵심입니다.', 'warn') : noteBox('지금은 괜찮더라도, 괜찮을 때 넣어야 조건이 좋습니다. 범위만 넓히고 금액은 낮게 시작할 수 있습니다.', 'info')}
      ${warnCard('heart')}`, { need: needOf('heart') });

    /* ---------- 19 3대질병 종합 비교 ---------- */
    add(19, 'heart', 'heart', `
      <div class="sl-head"><span class="k">${rk('heart')} · 심장</span><h2>3대 질병 종합 비교</h2>
        <p>암·뇌·심장을 같은 기준으로 놓고, 지금 어디가 비었는지 봅니다.</p></div>
      <div class="cmp-table">
        <div class="ct-head"><span>구분</span><span>사망원인</span><span>핵심 범위</span><span>지금</span></div>
        ${[
          { n: '암', d: '24.8% · 1위', s: 'C00~C97 + 유사암', r: rowOf('cancer'), amt: PK(rowOf('cancer'), 'general').val },
          { n: '뇌', d: '6.9% · 4위', s: '뇌혈관 I60~I69', r: rowOf('brain'), amt: ((PK(rowOf('brain'), 'dx').dx || {}).core || {}).val || 0 },
          { n: '심장', d: '9.4% · 2위', s: '허혈성 I20~I25', r: rowOf('heart'), amt: ((PK(rowOf('heart'), 'dx').dx || {}).core || {}).val || 0 }
        ].map((r) => `<div class="ct-line"><b>${r.n}</b><span>${r.d}</span><span>${r.s} · ${won(r.amt)}만원</span><em class="tone-${r.r.level}">${r.r.pct}%</em></div>`).join('')}
      </div>
      <div class="big-stat slim">
        <span class="bs-label">3대 중증질환 합산 사망원인 비중</span>
        <b class="bs-value">41.1<em>%</em></b>
        <p class="bs-desc">10명 중 4명 이상이 암·심장·뇌혈관으로 사망합니다. 이 세 축이 보장의 중심인 이유입니다.</p>
      </div>
      ${src('통계청 2024 사망원인통계')}`, { need: needOf('heart') });

    /* ---------- 20 수술비 현재 vs 권장 ---------- */
    const sr = rowOf('surgery');
    add(20, 'surgery', 'surgery', `
      <div class="sl-head"><span class="k">${rk('surgery')} · 수술비</span><h2>수술비, 여섯 칸으로 본다</h2>
        <p>질병 4축(일반·1~5종·N대·비급여)과 상해 2축(일반·1~5종)을 각각 봅니다. 서로 다른 계약입니다.</p></div>
      <div class="venn-wrap">
        <div class="venn">
          <div class="v-circle left"><b>1~5종</b><span>침습도 분류</span><em>1종 소액 ~ 5종 고액</em></div>
          <div class="v-circle right"><b>N대</b><span>질환별 한도</span><em>21·22·30대 등</em></div>
          <div class="v-overlap">중복 <br>청구</div>
        </div>
        <p class="venn-note">같은 수술에 두 담보가 각각 반응합니다. 한쪽만 있으면 큰 수술에서 금액이 얇아집니다.</p>
      </div>
      <div class="tile-grid three">
        ${statTile('질병수술비(일반)', `${won(m.state.cov.surgery.disease)}<em>만원</em>`, `권장 ${won(PK(sr, 'disease').rec)}만원`)}
        ${statTile('질병 1~5종', `${won(m.state.cov.surgery.disease15)}<em>만원</em>`, `1종 기준 · ${BojangModel.tier5Range(m.state, 'disease15') || '종별 미입력'}`)}
        ${statTile('질병 N대', m.state.cov.surgery.diseaseNdae ? `${won(m.state.cov.surgery.diseaseNdae)}<em>만원</em>` : '없음', '질환 묶음별 한도')}
        ${statTile('비급여 질병 수술', m.state.cov.surgery.diseaseNonPay ? `${won(m.state.cov.surgery.diseaseNonPay)}<em>만원</em>` : '없음', '5세대 실손 보완')}
        ${statTile('일반 상해수술', `${won(m.state.cov.surgery.injury)}<em>만원</em>`, `권장 ${won(PK(sr, 'injury').rec)}만원`)}
        ${statTile('상해 1~5종', `${won(m.state.cov.surgery.injury15)}<em>만원</em>`, `1종 기준 · ${BojangModel.tier5Range(m.state, 'injury15') || '종별 미입력'}`)}
      </div>
      ${noteBox(`1~5종 세부 — 질병 ${BojangModel.tier5Detail(m.state, 'disease15')} / 상해 ${BojangModel.tier5Detail(m.state, 'injury15')} (만원). 같은 수술도 보험사 분류표에 따라 종수가 달라집니다.`, 'info')}
      ${noteBox('5세대 실손은 비중증 비급여 한도가 연 1,000만원·자기부담 50%입니다. 비급여 수술은 실손으로 다 메워지지 않아 정액 비급여 수술비가 보완합니다. 수술비 담보는 1년 미만이면 50%만 지급되는 상품이 흔합니다.', 'info')}`, { need: needOf('surgery') });

    /* ---------- 21 수술 사례 ---------- */
    add(21, 'surgery', 'surgery', `
      <div class="sl-head"><span class="k">${rk('surgery')} · 수술비</span><h2>현장에서 자주 보는 수술</h2>
        <p>금액은 상품마다 다르므로 유형만 봅니다. 어떤 이름으로 청구되는지가 핵심입니다.</p></div>
      <div class="claim-list">
        ${CLAIM_TYPES.map((c, i) => `<div class="claim-card"><span class="cl-no">${i + 1}</span><div><b>${esc(c.t)}</b><p>${esc(c.d)}</p></div></div>`).join('')}
      </div>
      ${noteBox('수술확인서의 수술명이 약관 분류표와 일치해야 인정됩니다. 병원에 수술명을 정확히 적어달라고 요청하는 것이 첫 단계입니다.', 'info')}`, { need: needOf('surgery') });

    /* ---------- 22 수술비 보완 방향 ---------- */
    add(22, 'surgery', 'surgery', `
      <div class="sl-head"><span class="k">${rk('surgery')} · 수술비</span><h2>수술비 보완 방향</h2>
        <p>수술비는 보조입니다. 큰 그림은 진단비·치료비로 잡고, 수술비는 빈틈을 막습니다.</p></div>
      <ol class="steps-list">
        <li><b>① 빈 칸 찾기</b><p>질병 4축(일반·1~5종·N대·비급여) 중 빈 칸을 채우고, 상해는 일반·1~5종을 따로 봅니다. 회사별 질환 묶음(용종·체외추파 등)도 확인합니다.</p><em>${sr.gaps.length ? sr.gaps.map((g) => g.label + ' ' + won(g.need) + '만원 보완 후보').join(' · ') : '모든 항목이 기준선을 넘었습니다'}</em></li>
        <li><b>② 상해 축</b><p>질병 수술비만 있으면 사고로 다쳐 수술해도 지급되지 않습니다. 일반 상해수술비와 상해 1~5종을 함께 봅니다.</p><em>상해 ${['injury', 'injury15'].filter((k) => Number(PK(sr, k).val) > 0).length}/2축</em></li>
        <li><b>③ 청구 동행</b><p>수술 후 수술확인서·진단서를 받아 분류표와 맞는지 먼저 확인합니다.</p><em>청구 소멸시효 3년(상법 제662조)</em></li>
      </ol>
      ${noteBox('비급여 수술은 5세대 실손의 비중증 한도(연 1,000만원·자기부담 50%)에 먼저 걸립니다. 정액 비급여 수술비를 따로 두면 그 구간을 메웁니다.', 'info')}
      ${noteBox('수술비 담보는 계약일부터 1년 미만이면 50%만 지급되는 경우가 많습니다. 시작 시점을 함께 확인하세요.', 'warn')}`, { need: needOf('surgery') });

    /* ---------- 23 간병 3갈래 ---------- */
    const car = rowOf('care');
    add(23, 'care', 'care', `
      <div class="sl-head"><span class="k">${rk('care')} · 간병</span><h2>간병비, 매일 나가는 여섯 칸</h2>
        <p>진단비는 한 번 나오는 돈, 간병비는 매일 나가는 돈입니다. 일반병원·요양병원과 지급 요건을 나눠 봅니다.</p></div>
      <div class="care-grid">
        ${[
          { t: '일반병원 간병일당', when: '입원 중', v: `${won(m.state.cov.care.daily)}만원`, note: '요양병원 제외 · 5~20만원', fill: PK(car, 'daily').fill },
          { t: '요양병원 간병일당', when: '요양 입원', v: m.state.cov.care.nDaily > 0 ? `${won(m.state.cov.care.nDaily)}만원` : '없음', note: '통상 5~6만원대 · 별도 담보', fill: PK(car, 'nDaily').fill },
          { t: '간호·간병통합서비스', when: '입원 중', v: m.state.cov.care.nursing ? '보유' : '없음', note: '보호자 없는 병동 · 별도 특약', fill: PK(car, 'nursing').fill },
          { t: '지급 기준', when: '약관', v: { time: '시간 기준', money: '금액 기준', unknown: '미확인' }[m.state.cov.care.basis], note: '일 8시간 / 7~8만원', fill: PK(car, 'basis').fill },
          { t: '가족 간병', when: '청구', v: { yes: '인정', conditional: '조건부', no: '불인정' }[m.state.cov.care.family], note: '업체등록·결제 필요', fill: PK(car, 'family').fill },
          { t: '장기요양등급', when: '퇴원 후·노후', v: m.state.cov.care.ltc ? '보유' : '없음', note: '1~5등급 · 인지지원', fill: PK(car, 'ltc').fill }
        ].map((c) => `<div class="care-card${c.v === '없음' || c.v === '미확인' ? ' is-empty' : ''}">
            <span class="cc-when">${c.when}</span><b>${c.t}</b>
            <strong>${c.v}</strong><span class="cc-note">${c.note}</span>
            ${bar(c.fill, c.fill >= 0.99 ? 'ok' : c.fill > 0 ? 'need' : 'gap')}
          </div>`).join('')}
      </div>
      <div class="cheung">
        <b>2026년 7월 — 금액 기준 → 시간 기준 전환</b>
        <p><span>시간 기준</span> 하루 8시간 이상 간병인을 써야 전액 지급 · 신규 상품 다수</p>
        <p><span>금액 기준</span> 하루 7~8만원 이상 사용 시 지급 · 8만원 미만은 50% 감액</p>
        <p><span>체증형</span> 입원일수가 길어질수록 일당이 올라가는 구조 · 장기 입원 위험에 대비</p>
      </div>
      ${warnCard('care')}`, { need: needOf('care') });

    /* ---------- 24 건보공단 통계 ---------- */
    add(24, 'care', 'care', `
      <div class="sl-head"><span class="k">${rk('care')} · 간병</span><h2>장기요양 등급 분포</h2>
        <p>1~2등급만 준비하면 대부분의 구간이 비어 있습니다.</p></div>
      <div class="big-stat">
        <span class="bs-label">3~5등급 + 인지지원 합계</span>
        <b class="bs-value">87.4<em>%</em></b>
        <p class="bs-desc">장기요양 인정자의 대부분이 3~5등급·인지지원 구간입니다. 이 구간을 담아야 실제로 쓰입니다.</p>
      </div>
      <div class="stk-bar">
        ${STATS.find((s) => s.id === 'ltc').stacked.map((s, i) => `<i style="width:${s.value}%;background:${['#0b2545', '#1b4a78', '#2f6fa3', '#4e90c0', '#8fbada', '#c9ddec'][i]}"><b>${s.value >= 8 ? s.value + '%' : ''}</b></i>`).join('')}
      </div>
      <ul class="stk-legend">
        ${STATS.find((s) => s.id === 'ltc').stacked.map((s, i) => `<li><i style="background:${['#0b2545', '#1b4a78', '#2f6fa3', '#4e90c0', '#8fbada', '#c9ddec'][i]}"></i>${s.label} ${s.value}%</li>`).join('')}
      </ul>
      <div class="tile-grid two">
        ${statTile('인정자 수', '123만 5,045<em>명</em>')}
        ${statTile('월평균 급여비', '154<em>만원</em>')}
      </div>
      ${src('건강보험공단 2025 노인장기요양보험 통계연보')}`, { need: needOf('care') });

    /* ---------- 25 치매·간병 보완 ---------- */
    add(25, 'care', 'care', `
      <div class="sl-head"><span class="k">${rk('care')} · 간병</span><h2>치매·간병 보완 방향</h2>
        <p>노후에 가장 오래 나가는 돈은 치료비가 아니라 돌봄 비용입니다.</p></div>
      <ol class="steps-list">
        <li><b>① 장기요양 등급</b><p>3~5등급·인지지원까지 담는지 확인합니다. 1~2등급만 담으면 87.4% 구간이 비어 있습니다.</p><em>${m.state.cov.care.ltc ? '보유 — 등급 범위 확인' : '없음 → 보유 권장'}</em></li>
        <li><b>② 간병 일당</b><p>하반신 마비 등 장기 입원이 예상되면 체증형이 유리하고, 요양병원 일당은 별도 담보입니다. 실제 고용 증빙이 필요합니다.</p><em>일반병원 ${won(m.state.cov.care.daily)}만원 · 요양병원 ${m.state.cov.care.nDaily ? won(m.state.cov.care.nDaily) + '만원' : '없음'} → 권장 ${won(PK(car, 'daily').rec)}만원</em></li>
        <li><b>③ 지급 요건</b><p>2026년 7월부터 주요 손보사가 하루 8시간 기준으로 바꿨습니다. 가족 간병은 업체 등록·결제 증빙이 맞아야 인정됩니다.</p><em>${m.state.cov.care.basis === 'unknown' ? '지급 기준 미확인 → 증권 확인' : { time: '시간 기준', money: '금액 기준' }[m.state.cov.care.basis]} · 가족간병 ${ { yes: '인정', conditional: '조건부', no: '불인정' }[m.state.cov.care.family] }</em></li>
        <li><b>④ 신청 시점</b><p>65세 미만도 노인성 질병이면 장기요양 신청이 가능합니다. 등급 판정이 전제입니다.</p><em>65세 전후로 미리 확인</em></li>
      </ol>
      ${m.family.indexOf('dementia') >= 0 ? noteBox('가족력에 치매가 있습니다. 장기요양과 간병 일당을 가장 우선해서 준비하는 편이 좋습니다.', 'warn') : noteBox('가입 연령 제한과 인수 조건이 있습니다. 나이가 들수록 선택지가 줄어듭니다.', 'info')}`, { need: needOf('care') });

    /* ---------- 26 실손 세대 ---------- */
    const sil = m.state.silson;
    const sil2 = m.state.silson2 || 'unknown';
    const FIN = (typeof SILSON_FIVE !== 'undefined') ? SILSON_FIVE : { fiveExcluded: [], fourGenRejoin: null, withdraw: [] };
    add(26, 'steady', null, `
      <div class="sl-head"><span class="k">실손·노후</span><h2>실손 1~5세대 비교</h2>
        <p>실손은 쓴 만큼 돌려받는 기본 의료비 축입니다. 세대에 따라 보장 폭과 보험료가 다릅니다.</p></div>
      <div class="sil-now">
        <span>이 고객의 실손</span>
        <b>${sil === 'none' ? '없음' : `${sil}세대`}</b>
        <p>${sil === 'none' ? '입원·통원 기본부터 막혀 있습니다. 진단비보다 실손이 먼저입니다.' : sil === '1' ? '2026.11 선택형 할인(40%대) 또는 5세대 전환(3년 50%·6개월 한시). 2026.7부터 도수는 관리급여(본인부담 95%)입니다.' : sil === '2' ? (sil2 === 'early' ? '2013.3 이전 초기 2세대 — 2026.11 할인 대상입니다.' : sil2 === 'late' ? '2013.4~2017.3 후기 2세대 — 2026.11 할인 대상이 아닙니다.' : '2세대 — 가입 시기(2013.3 이전/이후)를 먼저 확인해야 대상 여부가 갈립니다.') : sil === '4' ? '2026.7.1부터 5년 재가입이 도래합니다. 재가입 시점에 5세대 보장으로 바뀍니다.' : '유지가 답인 경우가 많습니다. 구조와 한도를 확인합니다.'}</p>
      </div>
      <div class="sil-table">
        <div class="ct-head"><span>구분</span><span>1·2세대</span><span>3·4세대</span><span>5세대</span></div>
        ${[
          ['급여', '구분 없이 넓게', '80%', '입원 20%·통원 20% 내외'],
          ['비급여', '폭넓게 보장', '70%', '중증 5천만·비중증 1천만'],
          ['자기부담', '0~20%', '20~30%', '비중증 50% · 제외 4항목 0원'],
          ['재가입', '없음(2013.3 이전)', '5~15년', '5년']
        ].map((r) => `<div class="ct-line"><b>${r[0]}</b><span>${r[1]}</span><span>${r[2]}</span><span>${r[3]}</span></div>`).join('')}
      </div>
      ${sil === '2' ? noteBox('<b>2세대 두 갈래</b> — 2013.3 이전(초기)만 2026.11 대상, 2013.4~2017.3(후기)은 대상 아님.', 'warn') : ''}
      ${(sil === '4' && FIN.fourGenRejoin) ? noteBox(`<b>${FIN.fourGenRejoin.title}</b> ${FIN.fourGenRejoin.body}`, 'warn') : ''}
      ${sil === '5' ? `<div class="sil-excl-box">
        <b>5세대 비중증(특약2) — 50%가 아니라 0원</b>
        <p>보장 제외: 도수치료 · 체외충격파 · 비급여 주사(항암·항생·희귀 제외) · 미등재 신의료기술. MRI 등 일반 비중증만 연 1,000만원·자기부담 50%(MRI 연 200만)입니다.</p>
      </div>` : ''}
      ${(sil === '1' || sil === '2') ? noteBox('<b>A 선택형 할인</b>(30~40%) / <b>B 5세대 전환</b>(3년 50%·6개월 한시). 철회는 6개월 이내, 3개월 이내는 보험금이 나도 복귀·3~6개월은 무사고 시 복귀입니다. 전환은 보험료를 아끼는 결정입니다.', 'warn') : ''}
      <div class="sil-sim">
        <div class="sim-head"><b>내 비급여, 5세대와 1~4세대 중 어느 쪽이 돌려받나</b><span>연간·만원</span></div>
        <div class="ss-fields">
          <label><em>도수</em><input type="number" id="ss-dose" value="12" min="0" max="300" inputmode="numeric"><span>회×</span><input type="number" id="ss-dose-price" value="15" min="0" max="300" inputmode="numeric"><span>만</span></label>
          <label><em>주사</em><input type="number" id="ss-shot" value="6" min="0" max="300" inputmode="numeric"><span>회×</span><input type="number" id="ss-shot-price" value="20" min="0" max="300" inputmode="numeric"><span>만</span></label>
          <label><em>MRI</em><input type="number" id="ss-mri" value="2" min="0" max="100" inputmode="numeric"><span>회×</span><input type="number" id="ss-mri-price" value="60" min="0" max="300" inputmode="numeric"><span>만</span></label>
        </div>
        <div class="ss-out" id="ss-out">${silSimHTML(BojangModel.silsonCompare({ dose: 12, dosePrice: 15, shot: 6, shotPrice: 20, mri: 2, mriPrice: 60 }))}</div>
        <p class="ss-src">1~4세대 비급여 80% 보장 가정 · 5세대 도수·주사 0원 · MRI 연 200만·50%</p>
      </div>
      `, {});

    /* ---------- 27 갱신형 vs 비갱신형 ---------- */
    add(27, 'steady', null, `
      <div class="sl-head"><span class="k">실손·노후</span><h2>갱신형 vs 비갱신형</h2>
        <p>지금의 보험료가 앞으로도 같지는 않습니다. 구조를 알면 노후가 보입니다.</p></div>
      <div class="grid2">
        <div class="col-card need"><b>갱신형</b><p>가입 시 저렴 · 갱신 때 인상 · 갱신 시 건강 상태 재심사 · 거절 위험</p></div>
        <div class="col-card ok"><b>비갱신형</b><p>가입 시 비쌈 · 보험료 일정 · 재심사 없음 · 만기 후 보장 공백</p></div>
      </div>
      ${cs.count ? `<div class="mini-note">
        <span>갱신형 비중 <b>${cs.renewShare}%</b></span>${bar(cs.renewShare / 100, cs.renewShare >= 60 ? 'need' : 'ok')}
        <span>만기 분포 ${Object.keys(cs.maturity).map((k) => `${k} ${cs.maturity[k]}건`).join(' · ')}</span>
      </div>` : ''}
      ${renewChartSVG(BojangModel.renewTrend(m.state))}
      <div class="timeline">
        ${[
          { t: '현재', d: m.client.insuranceAge != null ? `보험나이 ${m.client.insuranceAge}세` : `${m.state.age}대` },
          { t: '상령일', d: m.client.ageDay ? ageText(m) : '생년월일 입력 시' },
          { t: '갱신', d: '보험료 재산정 <br>인수 심사' },
          { t: '65세', d: '장기요양 <br>신청 가능' },
          { t: '만기', d: '보장 공백 <br>재가입 제한' }
        ].map((x) => `<div class="tl-item"><b>${x.t}</b><span>${x.d}</span></div>`).join('')}
      </div>
      ${m.client.ageDay ? noteBox(ageMasked(m)
        ? '상령일은 가림 모드에서 날짜와 D-day를 표시하지 않습니다. 이 날이 지나면 보험나이가 한 살 올라 같은 보장도 보험료가 달라질 수 있습니다.'
        : `상령일 ${m.client.ageDay.label}까지 D-${m.client.ageDay.days}. 이 날이 지나면 보험나이가 ${m.client.ageDay.insuranceAgeAfter}세가 되어 같은 보장도 보험료가 달라질 수 있습니다.`, 'warn') : ''}
      ${src('갱신 시점·예상 보험료는 증권의 갱신 보험료 표로 확인합니다.')}`, {});

    /* ---------- 28 보조보장 ---------- */
    add(28, 'road', null, `
      <div class="sl-head"><span class="k">보조보장</span><h2>놓치기 쉬운 보조보장</h2>
        <p>큰 담보를 채운 뒤에 남는 빈틈입니다. 진단비 다음에 확인할 항목입니다.</p></div>
      <div class="aux-grid">
        ${[
          { t: '후유장해', d: '뇌졸중·사고 후 장해 지급률 평가', n: '진단비와 별도' },
          { t: '배상책임', d: '가족·반려동물 사고 배상', n: '생활배상 특약' },
          { t: '운전자', d: '교통사고 처리 지원금·벌금·변호사', n: '자동차와 별개' },
          { t: '골절·화상', d: '상해 계열 소액 보장', n: '상해수술비와 별개' },
          { t: '치아', d: '보철·임플란트', n: '실손과 별도' },
          { t: '입원일당', d: '입원 기간 매일 지급', n: '간병비와 구분' }
        ].map((a) => `<div class="aux-card"><b>${a.t}</b><p>${a.d}</p><span>${a.n}</span></div>`).join('')}
      </div>
      ${noteBox('보조보장은 보장의 두께를 만드는 마지막 한 겹입니다. 큰 담보를 채운 뒤 예산 안에서 한두 개만 골라도 체감이 달라집니다.', 'info')}`, {});

    /* ---------- 29 시뮬레이터 ---------- */
    add(29, 'road', null, `
      <div class="sl-head"><span class="k">시뮬레이터</span><h2>보완하면 점수가 어떻게 바뀔까</h2>
        <p>슬라이더를 움직이면 종합 점수와 충족률이 즉시 바뀝니다. 실제 가입 금액이 아니라 방향을 보는 도구입니다.</p></div>
      <div class="sim-hero">
        <div class="sim-score"><span>보완 후 점수</span><b id="sim-score">${m.score}</b><em id="sim-letter">${m.letter}</em></div>
        <div class="sim-delta"><span>지금 ${m.score}점</span><b id="sim-delta">+0</b></div>
      </div>
      <div class="sim-list">
        ${P.map((p) => `<label class="sim-row">
          <span class="sr-name">${p.rank}순위 ${p.name}</span>
          <input type="range" min="0" max="100" step="10" value="0" data-sim="${p.key}" aria-label="${p.name} 보완 정도">
          <b class="sr-val" data-simval="${p.key}">0%</b>
        </label>`).join('')}
      </div>
      <div class="sim-bars" id="sim-bars">
        ${m.rows.map((r) => `<div class="sim-bar" data-simbar="${r.item.key}"><span>${r.item.name}</span>${bar(r.r.fill, r.level)}<b>${r.pct}%</b></div>`).join('')}
      </div>
      ${noteBox('시뮬레이터는 상담 보조용입니다. 권장 기준을 100%로 두고, 예산 안에서 어느 칸부터 채울지 정하는 데 씁니다.', 'info')}`, {});

    /* ---------- 30 로드맵 + PDF ---------- */
    add(30, 'road', null, `
      <div class="sl-head"><span class="k">로드맵</span><h2>오늘부터의 3단계</h2>
        <p>한 번에 다 하지 않습니다. 유지 → 조정 → 보완 순서로 갑니다.</p></div>
      <ol class="road">
        ${m.steps.map((s, i) => `<li><span class="rd-no">${i + 1}</span><div><b>${esc(s.title.replace(/^[^ ]+ — /, ''))}</b><p>${esc(s.body)}</p></div></li>`).join('')}
      </ol>
      <div class="road-actions">
        <button type="button" class="ra-btn primary" data-deck-pdf="summary">
          <b>1장 요약 PDF</b><span>핵심만 압축한 한 장 · 저장/공유</span>
        </button>
        <button type="button" class="ra-btn" data-deck-pdf="detail">
          <b>10장 상세 PDF</b><span>세부 담보·갱신 구조까지 · 저장/공유</span>
        </button>
      </div>
      ${warnCard('remodel')}
      <div class="today-one">
        <span class="to-tag">오늘 확인할 것 1개</span>
        <b>${m.first ? `${esc(m.first.item.name)} 한 칸` : '금액 조정'}</b>
        <p>${m.first ? `${esc(m.first.item.name)} 충족도 ${m.first.pct}% — 우선순위 엔진의 1순위입니다. 나머지는 오늘 정하지 않습니다. 이 한 칸의 범위와 금액만 정하고 나가시면 됩니다.` : '5대 담보가 기준선을 넘었습니다. 오늘은 추가 가입 없이 갱신·만기·중복만 점검합니다.'}</p>
      </div>
      <div class="last-note">
        <b>${esc(m.client.name)}님 · ${m.letter} ${m.score}점</b>
        <p>${m.first ? `우선순위 1순위는 ${esc(m.first.item.name)}(${m.first.pct}%)입니다. 오늘은 이 한 칸만 정합니다.` : '5대 담보가 기준선을 넘었습니다. 금액 조정과 갱신 대비가 남은 과제입니다.'}</p>
        <span>${esc(m.client.consultant)} · ${esc(m.dateLabel || '')}</span>
      </div>
      <p class="sl-src">이 리포트의 점수·권장선은 상담 보조용 자체 산식입니다. 통계는 통계청 2024 · 중앙암등록본부 2023 · 중앙심뇌혈관질환센터 2023 · 건보공단 2025 공표 수치이며, 실제 지급 여부·금액은 약관과 증권이 기준입니다.</p>`, {});

    return out;
  }

  /* =========================================================
     렌더 · 내비게이션
     ========================================================= */
  function render(state) {
    S = state;
    /* v7.5.5 — 가림은 모델 "사본"에만 적용합니다.
       이전 회차까지는 BojangModel.full(S) 이 돌려준 모델을 그 자리에서 가렸습니다(in-place).
       그러면 가림을 끈 뒤 다시 그릴 때 이미 가려진 모델이 남아 고객 화면 덱이 김*연·D-가림
       상태로 되그려졌습니다(새로고침해야만 풀림). 원본 모델은 언제나 실제 값입니다. */
    let m = BojangModel.full(S);
    /* v7.5.1 — 상담 중 가림 모드면 고객 화면에서도 이름·생년월일·상령일을 가립니다 */
    try {
      const P = root.BojangReport && root.BojangReport.privacy;
      if (P && P.on()) m = P.maskModelClient(Object.assign({}, m));
    } catch (e) { /* 가림 실패는 원본 표시 */ }
    slides = buildSlides(m).sort((a, b) => a.no - b.no);
    const stage = $('#deck-stage');
    if (!stage) return;
    const titleOf = (sl) => {
      const mm = /<(?:h1|h2)[^>]*>([\s\S]*?)<\/(?:h1|h2)>/.exec(sl.inner);
      return mm ? mm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    };
    stage.innerHTML = slides.map((sl, i) => {
      const nx = slides[i + 1];
      const nextLine = (sl.no > 1 && nx)
        ? `<div class="sl-nextline no-print"><span>다음</span><b>${String(nx.no).padStart(2, '0')} · ${esc(titleOf(nx))}</b><i>›</i></div>`
        : '';
      const lk = locked(sl.no);
      return `
      <section class="slide" id="slide-${sl.no}" data-no="${sl.no}" data-group="${sl.group}" data-need="${sl.need ? 1 : 0}" data-locked="${lk ? 1 : 0}" aria-label="${sl.no}번 슬라이드">
        <div class="sl-inner${lk ? ' is-locked' : ''}">${lk ? `<div class="slide-lock" role="dialog" aria-label="Pro 잠금">
          <span class="slk-badge">PRO</span>
          <b>30장 전체는 Pro 멤버십에서</b>
          <p>무료 체험은 1~6번 요약까지입니다. 7번 암 상세부터 30번 로드맵까지 24장이 잠겨 있습니다.</p>
          <button type="button" class="slk-btn" data-deck-upgrade>🔒 Pro 멤버십으로 30장 전체 열기</button>
        </div>` : ''}${sl.inner}${nextLine}</div>
      </section>`;
    }).join('');
    $('#deck-total').textContent = slides.length;
    built = true;
    applyFilter(needOnly);
    bindSlideActions();
    goTo(needOnly ? (visible()[0] || { no: 1 }).no : 1, true);
  }

  const PRI_GROUPS = ['cancer', 'brain', 'heart', 'surgery', 'care'];
  function isSkipped(sl) {
    return needOnly && PRI_GROUPS.indexOf(sl.group) >= 0 && !sl.need;
  }
  function visible() {
    return slides.filter((s) => !isSkipped(s));
  }

  function goTo(no, silent) {
    const list = visible();
    if (!list.length) return;
    const target = list.find((s) => s.no === no) || list[0];
    cur = target.no;
    $$('.slide').forEach((el) => {
      const on = Number(el.dataset.no) === cur;
      el.classList.toggle('is-current', on);
      if (on) el.scrollTop = 0;
    });
    $$('.deck-chips button').forEach((b) => {
      const g = GROUPS.find((x) => x.key === b.dataset.chip);
      const active = g && (g.key === 'all' ? false : cur >= g.from && cur <= g.to);
      b.classList.toggle('is-on', !!active);
    });
    $('#deck-now').textContent = String(cur).padStart(2, '0');
    $('#deck-progress-fill').style.width = ((cur / slides.length) * 100) + '%';
    $('#deck-prev').disabled = list.indexOf(target) <= 0;
    /* 무료 체험은 잠긴 슬라이드에서 더 나아가지 못합니다 */
    $('#deck-next').disabled = list.indexOf(target) >= list.length - 1 || locked(target.no);
    if (!silent) stageFocus();
  }

  function stageFocus() {
    const stage = $('#deck-stage');
    if (stage) stage.setAttribute('data-at', String(cur));
  }

  function next() {
    const list = visible();
    const i = list.findIndex((s) => s.no === cur);
    if (i < 0 || i >= list.length - 1) return;
    const nx = list[i + 1];
    goTo(nx.no);
    if (locked(nx.no)) askUpgrade();
  }
  function prev() {
    const list = visible();
    const i = list.findIndex((s) => s.no === cur);
    if (i > 0) goTo(list[i - 1].no);
  }

  function applyFilter(on) {
    needOnly = !!on;
    const btn = $('#deck-filter');
    btn.classList.toggle('is-on', needOnly);
    btn.setAttribute('aria-pressed', String(needOnly));
    $$('.slide').forEach((el) => {
      const grp = el.dataset.group;
      const hidden = needOnly && PRI_GROUPS.indexOf(grp) >= 0 && el.dataset.need !== '1';
      el.classList.toggle('is-skipped', hidden);
    });
    const list = visible();
    if (needOnly && cur < 7) {
      const firstNeed = list.find((s) => s.no >= 7 && s.no <= 29);
      if (firstNeed) { goTo(firstNeed.no); return; }
    }
    if (!list.some((s) => s.no === cur)) goTo(list.length ? list[0].no : 1);
    else goTo(cur, true);
  }

  /* =========================================================
     시뮬레이터 · PDF 버튼 · 잠금
     ========================================================= */
  function simulate(boosts) {
    const clone = JSON.parse(JSON.stringify({
      age: S.age, gender: S.gender, job: S.job, silson: S.silson, premium: S.premium,
      client: S.client, contracts: S.contracts, family: S.family, disc: S.disc,
      cov: S.cov, flags: S.flags
    }));
    PRIORITY.forEach((p) => {
      const b = boosts[p.key] || 0;
      if (!b) return;
      const c = clone.cov[p.key];
      p.parts.forEach((pt) => {
        const f = b / 100;
        if (pt.type === 'amount') {
          const rec = Math.round((p.rec[S.age] || 0) * pt.factor);
          c[pt.key] = Math.max(Number(c[pt.key] || 0), Math.round(rec * f));
        } else if (pt.type === 'bool') {
          if (b >= 60) c[pt.key] = true;
        } else if (pt.type === 'group') {
          if (!c[pt.key] || typeof c[pt.key] !== 'object') c[pt.key] = {};
          const brec = p.rec[S.age] || 0;
          (pt.subs || []).forEach((sp) => {
            const rec = BojangModel.subRec(brec, sp, pt);
            c[pt.key][sp.key] = Math.max(Number(c[pt.key][sp.key] || 0), Math.round(rec * f));
          });
        } else if (pt.type === 'scale') {
          const opts = pt.options;
          const idx = Math.min(opts.length - 1, Math.round((opts.length - 1) * f));
          const cand = opts[idx];
          const now = opts.find((o) => o.v === c[pt.key]);
          if (!now || cand.score > now.score) c[pt.key] = cand.v;
        }
      });
    });
    return BojangModel.full(clone);
  }

  function bindSim() {
    const rows = $$('input[data-sim]');
    rows.forEach((inp) => {
      inp.addEventListener('input', () => {
        const boosts = {};
        rows.forEach((r) => { boosts[r.dataset.sim] = Number(r.value || 0); });
        rows.forEach((r) => {
          const v = $(`[data-simval="${r.dataset.sim}"]`);
          if (v) v.textContent = `${r.value}%`;
        });
        const m2 = simulate(boosts);
        const scoreEl = $('#sim-score');
        if (scoreEl) scoreEl.textContent = m2.score;
        const letterEl = $('#sim-letter');
        if (letterEl) letterEl.textContent = m2.letter;
        const dEl = $('#sim-delta');
        if (dEl) {
          const d = m2.score - BojangModel.full(S).score;
          dEl.textContent = (d >= 0 ? '+' : '') + d;
          dEl.className = d > 0 ? 'up' : d < 0 ? 'down' : '';
        }
        m2.rows.forEach((r) => {
          const host = $(`[data-simbar="${r.item.key}"]`);
          if (!host) return;
          const b = $('.sl-bar', host);
          if (b) b.innerHTML = `<i style="width:${Math.max(2, Math.round(r.r.fill * 100))}%"></i>`;
          const v = $('b', host);
          if (v) v.textContent = r.pct + '%';
        });
      });
    });
  }

  function bindSilSim() {
    const out = $('#ss-out');
    if (!out || !root.BojangModel || !root.BojangModel.silsonCompare) return;
    const ids = ['ss-dose', 'ss-dose-price', 'ss-shot', 'ss-shot-price', 'ss-mri', 'ss-mri-price'];
    const get = (id) => { const el = document.getElementById(id); return el ? Number(el.value || 0) : 0; };
    const paint = () => {
      const c = root.BojangModel.silsonCompare({
        dose: get('ss-dose'), dosePrice: get('ss-dose-price'),
        shot: get('ss-shot'), shotPrice: get('ss-shot-price'),
        mri: get('ss-mri'), mriPrice: get('ss-mri-price')
      });
      out.innerHTML = silSimHTML(c);
    };
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', paint);
    });
  }

  function bindSlideActions() {
    bindSim();
    bindSilSim();
    $$('[data-deck-upgrade]').forEach((b) => b.addEventListener('click', askUpgrade));
    $$('[data-deck-pdf]').forEach((b) => {
      b.addEventListener('click', () => {
        if (H && H.doPdf) H.doPdf(b.dataset.deckPdf);
      });
    });
  }

  function openLock() {
    $('#deck-lock').hidden = false;
  }

  /* =========================================================
     공개 API
     ========================================================= */
  function init(opts) {
    H = opts;
    const chips = $('#deck-chips');
    chips.innerHTML = GROUPS.map((g) => `<button type="button" data-chip="${g.key}"${g.key === 'all' ? ' class="is-on"' : ''}>${g.label}</button>`).join('');
    $$('button', chips).forEach((b) => {
      b.addEventListener('click', () => {
        const g = GROUPS.find((x) => x.key === b.dataset.chip);
        if (!g) return;
        if (g.key === 'all') { goTo(visible()[0].no); return; }
        const list = visible().filter((s) => s.no >= g.from && s.no <= g.to);
        if (list.length) {
          goTo(list[0].no);
          if (locked(g.from)) askUpgrade();
        }
        else if (H && H.toast) H.toast(`${g.label} 영역은 지금 충족 상태라 '보완 후보만 보기'에서 숨겨졌습니다`);
      });
    });
    $('#deck-prev').addEventListener('click', prev);
    $('#deck-next').addEventListener('click', next);
    /* 4라운드 보완검증 — 가림 모드 제안: 켜면 바로 적용(확인 모달 없이), 닫으면 다시 뜨지 않습니다 */
    const pHint = $('#deck-privacy-hint');
    const pHintYes = $('#deck-privacy-yes');
    const pHintNo = $('#deck-privacy-no');
    if (pHintYes) pHintYes.addEventListener('click', () => {
      const api = root.BojangSmartKey && root.BojangSmartKey.privacy;
      lsSave(PRIVACY_HINT_KEY, true);
      try {
        if (api && typeof api.apply === 'function') api.apply(true);
        else if (api && api.setEnabled) api.setEnabled(true);
      } catch (e) { /* 실패하면 원래 표시 */ }
      if (pHint) pHint.hidden = true;
    });
    if (pHintNo) pHintNo.addEventListener('click', () => {
      lsSave(PRIVACY_HINT_KEY, true);
      if (pHint) pHint.hidden = true;
    });
    const dHome = $('#deck-home');
    if (dHome) dHome.addEventListener('click', () => { if (H && H.onHome) H.onHome(); });
    $('#deck-filter').addEventListener('click', () => applyFilter(!needOnly));
    /* v5.7 — 큰 글씨 모드 토글 */
    seniorOn = lsBool(SENIOR_KEY);
    const seniorBtn = $('#deck-senior');
    if (seniorBtn) {
      seniorBtn.addEventListener('click', () => {
        const on = applySenior(!seniorOn);
        lsSave(SENIOR_KEY, on);
        if (H && H.toast) H.toast(on ? '큰 글씨 모드 — 고객 화면 글씨를 키웠습니다' : '큰 글씨 모드를 껐습니다');
      });
    }

    const adv = $('#deck-advisor');
    let timer = null, longFired = false;
    const start = (e) => {
      longFired = false;
      timer = setTimeout(() => { longFired = true; openLock(); }, 800);
    };
    const end = () => {
      clearTimeout(timer);
      if (!longFired && H && H.toast) H.toast('상담자 화면은 이 버튼을 0.8초 길게 누르세요');
    };
    /* v7.5.2 — 키보드·보조기기 사용자: Enter/Space 로 상담자 화면을 엽니다(길게 누르기 불필요). */
    adv.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        openLock();
      }
    });
    adv.addEventListener('click', (e) => { if (!e.detail) openLock(); });
    adv.addEventListener('pointerdown', start);
    adv.addEventListener('pointerup', end);
    adv.addEventListener('pointerleave', () => clearTimeout(timer));
    adv.addEventListener('contextmenu', (e) => e.preventDefault());
    $('#dl-cancel').addEventListener('click', () => { $('#deck-lock').hidden = true; });
    $('#dl-ok').addEventListener('click', () => {
      $('#deck-lock').hidden = true;
      if (H && H.onExit) H.onExit();
    });

    /* 스와이프 */
    const stage = $('#deck-stage');
    let sx = 0, sy = 0, tracking = false;
    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      if (e.target.closest('input, textarea, .deck-chips, .deck-bar')) { tracking = false; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 46 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      if (dx < 0) next(); else prev();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('is-client')) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'Escape' && !$('#deck-lock').hidden) $('#deck-lock').hidden = true;
    });
  }

  function show(state) {
    const deck = $('#deck');
    if (!deck) return;
    deck.hidden = false;
    deck.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-client');
    applySenior(seniorOn);
    privacyHint($('#deck-privacy-hint'));
    const sig = signature(state);
    if (!built || sig !== lastSig) {
      lastSig = sig;
      render(state);
    }
    goTo(cur || 1, true);
  }

  function hide() {
    const deck = $('#deck');
    if (!deck) return;
    deck.hidden = true;
    deck.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('is-client');
  }

  /* v7.5.2 — 가림 모드 ON/OFF 도 렌더 서명에 넣습니다.
     그래야 고객 화면에서 가림 칩을 토글할 때 생년월일·상령일(D-day)이 즉시 다시 그려져 가려집니다. */
  function signature(state) {
    return JSON.stringify({
      c: state.client, cov: state.cov, age: state.age, gender: state.gender, job: state.job,
      sil: state.silson, p: state.premium, f: state.flags, fam: state.family, disc: state.disc,
      ct: state.contracts, pv: privacyOn()
    });
  }

  function refresh(state, opts) {
    if (!state) return;
    if (opts && opts.reset) {
      /* v7.5.5 — 고객 화면을 보는 중에 다시 그리는 경우(가림 모드 ON→OFF)에는 보던 장을
         유지합니다. 새 상담·초기화처럼 덱이 닫힌 상태의 리셋만 1번부터 다시 봅니다. */
      const onAir = state.view === 'client' && built;
      built = false; cur = onAir ? cur : 0; lastSig = '';
    }
    if (state.view !== 'client' && !built) return;
    if (state.view === 'client') {
      const sig = signature(state);
      if (sig !== lastSig) {
        const keep = cur;              /* v7.5.2 — 가림 모드 토글로 다시 그려도 보던 장을 유지 */
        /* v7.5.5 — 그린 뒤에 서명을 갱신합니다. 이전 회차까지는 show() 만 lastSig 를 적어 두어서
           가림 ON(서명 A) → OFF(서명 A) 처럼 이전 서명으로 되돌아오면 "바뀐 게 없다"고 판단해
           다시 그리지 않았습니다(그래서 덱이 가려진 채로 남았습니다). */
        lastSig = sig;
        render(state);
        if (keep) goTo(keep, true);
      }
    } else if (built) {
      /* 상담자 화면에서 값을 바꾸면 다음 전환 때 다시 그립니다 */
      lastSig = '';
    }
  }

  root.BojangDeck = { init, show, hide, refresh, goTo, next, prev, simulate, total: 30, senior: applySenior, isSenior: () => seniorOn, warnCard, renewChartSVG, privacyHint };
})(typeof window !== 'undefined' ? window : globalThis);
