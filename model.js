/* 보장분석 상담 가이드 — 공용 진단 모델 (v4.2)
   화면·라이브 상담·고객 30장 슬라이드·PDF 리포트가 모두 이 계산 하나를 씁니다.
   v4   : 가족력 · 간편고지 판정 · 계약 납입상태/만기 집계.
   v4.1 : 암 주요치료비 5종(암수술·항암약물·항암방사선·중환자실·비급여) 세분화.
   v4.2 : 암 3,000/5,000/1억 3단계 · 뇌·심장 권장 2,000 + 주요치료비 3종(혈전용해제·수술·중환자실)
          · 수술비 질병 4축 + 상해 2축 · 간병비 일반/요양 분리 + 시간·금액·가족간병 요건.
   모든 점수·권장선은 상담 보조용 자체 산식이며 보험사 기준이 아닙니다. */
(function (root) {
  'use strict';

  const won = (n) => Number(n || 0).toLocaleString('ko-KR');
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const FALLBACK_TREAT = [
    { key: 'surgery', label: '암수술비', hint: '수술 1회당', factor: 0.20 },
    { key: 'drug', label: '항암약물치료비', hint: '표적·면역항암', factor: 0.30 },
    { key: 'radio', label: '항암방사선치료비', hint: '방사선 치료', factor: 0.12 },
    { key: 'icu', label: '중환자실 입원', hint: '암 치료 중 중환자실', factor: 0.10 },
    { key: 'extra', label: '비급여 추가 치료비', hint: '비급여 주사·검사', factor: 0.18 }
  ];
  const FALLBACK_NEURO = [
    { key: 'lysis', label: '혈전용해제 치료비', hint: 'tPA 투여 · 기계적 혈전제거술은 별도', factor: 0.5 },
    { key: 'surgery', label: '수술비(관혈·비관혈)', hint: '개두·개흉 · 스텐트·색전술', factor: 0.75 },
    { key: 'icu', label: '중환자실 입원비', hint: '중환자실 치료 일당', factor: 0.5 }
  ];

  const TREAT_SUBS = (typeof CANCER_TREAT_SUBS !== 'undefined' && CANCER_TREAT_SUBS.length) ? CANCER_TREAT_SUBS : FALLBACK_TREAT;
  const NEURO_SUBS = (typeof NEURO_TREAT_SUBS !== 'undefined' && NEURO_TREAT_SUBS.length) ? NEURO_TREAT_SUBS : FALLBACK_NEURO;

  /* v5.0 — 뇌·심장 진단비 3단계 / 2단계 (content.js 정의, 없을 때 폴백) */
  const FALLBACK_DX = {
    brain: [
      { key: 'vascular', label: '뇌혈관질환 진단비', codes: 'I60~I69', hint: '가장 넓은 범위 · 후유증(I69) 포함', rec: 2000, factor: 1, core: true },
      { key: 'stroke', label: '뇌졸중 진단비', codes: 'I60~I63·I65~I66', hint: '뇌경색(I63) 포함 · I65·I66은 대뇌동맥 폐쇄·협착(표준분류: I65 비경색성·I66 경색성)', rec: 2000, factor: 1, part: 0.5 },
      { key: 'bleed', label: '뇌출혈 진단비', codes: 'I60~I62', hint: '가장 좁은 범위 · 뇌경색 제외', rec: 1000, factor: 0.5, part: 0.3 }
    ],
    heart: [
      { key: 'ischemic', label: '허혈성심장질환 진단비', codes: 'I20~I25', hint: '협심증(I20) 포함 · 핵심 범위', rec: 2000, factor: 1, core: true },
      { key: 'ami', label: '급성심근경색 진단비', codes: 'I21~I23', hint: '협심증(I20) 제외', rec: 2000, factor: 1, part: 0.45 }
    ]
  };
  const DX_SUBS = {
    brain: (typeof BRAIN_DX_SUBS !== 'undefined' && BRAIN_DX_SUBS.length) ? BRAIN_DX_SUBS : FALLBACK_DX.brain,
    heart: (typeof HEART_DX_SUBS !== 'undefined' && HEART_DX_SUBS.length) ? HEART_DX_SUBS : FALLBACK_DX.heart
  };
  const DX_SCENARIOS = (typeof NEURO_DX_SCENARIOS !== 'undefined' && NEURO_DX_SCENARIOS) ? NEURO_DX_SCENARIOS : {
    brain: [
      { label: '뇌경색(I63)', code: 'I63', parts: ['vascular', 'stroke'], note: '뇌출혈 담보는 0원' },
      { label: '뇌출혈(I61)', code: 'I61', parts: ['vascular', 'stroke', 'bleed'], note: '세 담보 모두 합산' },
      { label: '뇌혈관 후유증(I69)', code: 'I69', parts: ['vascular'], note: '뇌혈관질환 담보만' }
    ],
    heart: [
      { label: '협심증(I20)', code: 'I20', parts: ['ischemic'], note: '급성심근경색 담보는 0원' },
      { label: '급성심근경색(I21)', code: 'I21', parts: ['ischemic', 'ami'], note: '두 담보 합산' }
    ]
  };
  const DX_MAX = 5000;

  function dxObj(state, key) {
    const c = state && state.cov && state.cov[key];
    const d = c && c.dx;
    return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
  }
  function dxTotal(state, key) {
    const d = dxObj(state, key);
    return Object.keys(d).reduce((a, k) => a + (Number(d[k]) || 0), 0);
  }
  /* 핵심(가장 넓은) 범위 금액 — 평가 주축 */
  function dxCoreVal(state, key) {
    const core = DX_SUBS[key].find((s) => s.core) || DX_SUBS[key][DX_SUBS[key].length - 1];
    return Number(dxObj(state, key)[core.key] || 0) || 0;
  }
  /* 진단 시 합산 지급액 시나리오 */
  function dxScenarios(state, key) {
    const d = dxObj(state, key);
    return (DX_SCENARIOS[key] || []).map((sc) => ({
      label: sc.label, code: sc.code, note: sc.note,
      parts: sc.parts.map((k) => ({ key: k, val: Number(d[k] || 0) || 0, label: (DX_SUBS[key].find((s) => s.key === k) || {}).label || k })),
      sum: sc.parts.reduce((a, k) => a + (Number(d[k] || 0) || 0), 0)
    }));
  }
  /* =========================================================
     v5.6 — 증권 담보 직접 기재 (통합형 · 개별형)
     보험사마다 뇌·심장 주요치료비를 하나로 묶어 파는 곳(통합형)과 개별로 나눠 파는 곳(개별형)이
     달라, 고정 칸에 담기지 않는 특약을 증권 담보명 그대로 적습니다.
       state.cov.custom = { cancer: [], brain: [], heart: [], surgery: [], care: [] }
       항목 = { id, name, amount(만원), mode: 'bundle'(통합형) | 'individual'(개별형), note }
     · custom 이 비어 있으면 v5.5와 점수·판정·문장이 100% 같습니다(회귀 없음).
     · 세부 칸이 있는 영역(암 주요치료비 5종 · 뇌·심장 주요치료비 3종)은 담보명 키워드로 칸을 찾아
       금액을 합산하고, 통합형이거나 칸을 찾지 못한 담보는 세부 권장액 비율로 나눠 넣습니다.
     · 진단비 이름의 담보는 치료비 축에 더하지 않습니다(진단비와 치료비는 다른 축). 표시만 합니다.
     · 각 칸은 권장액까지만 점수에 반영되고, 금액 합계 표시에는 실제 금액이 그대로 나옵니다.
     ========================================================= */
  const CUSTOM_KEYS = ['cancer', 'brain', 'heart', 'surgery', 'care'];
  const CUSTOM_AREA_LABEL = { cancer: '암', brain: '뇌', heart: '심장', surgery: '수술', care: '간병' };
  const CUSTOM_MODE_LABEL = { bundle: '통합형', individual: '개별형' };
  /* 담보명 키워드 → 세부 칸 (위에서부터 먼저 맞는 것) */
  const CUSTOM_MAP = {
    cancer: [
      ['radio', /방사선|방사/],
      ['drug', /항암|약물|표적|면역|호르몬/],
      ['icu', /중환자실|집중치료/],
      ['extra', /비급여|주사|검사|추가/],
      ['surgery', /수술|로봇|다빈치|절제/]
    ],
    brain: [
      ['lysis', /혈전|용해|tpa|트롬|제거술/i],
      ['icu', /중환자실|집중치료/],
      ['surgery', /수술|스텐트|색전|성형|개두|관혈|우회/],
      /* v5.7 — 특정순환계질환(3~5종) 주요치료비: 혈전용해·수술을 한 담보로 묶은 통합형.
         중환자실 일당이 아니라 치료비 축(혈전용해·수술)에만 배분합니다. */
      ['main', /특정순환계|3\s*[~\-–]\s*5\s*종|순환계\s*주요치료비|주요치료비/]
    ],
    heart: [
      ['lysis', /혈전|용해|tpa|트롬/i],
      ['icu', /중환자실|집중치료/],
      ['surgery', /수술|스텐트|성형|우회|개흉|관혈/],
      ['main', /특정순환계|3\s*[~\-–]\s*5\s*종|순환계\s*주요치료비|주요치료비/]
    ]
  };
  const CUSTOM_DX_RE = /진단비|진단/;
  /* v6.1 — 특정순환계질환(3~5종) 주요치료비처럼 뇌·심장 한 담보로 묶어 파는 '공유 담보' */
  const CUSTOM_SHARED_RE = /특정순환계|3\s*[~\-–]\s*5\s*종|순환계\s*주요치료비/;
  function isSharedRider(name) { return CUSTOM_SHARED_RE.test(String(name || '')); }

  function sanitizeCustom(it, key, i) {
    const src = (it && typeof it === 'object') ? it : {};
    const name = String(src.name == null ? '' : src.name).replace(/\s+/g, ' ').trim().slice(0, 40);
    const amount = clamp(Math.round(Number(src.amount || 0) || 0), 0, 100000);
    const mode = src.mode === 'individual' ? 'individual' : 'bundle';
    const AX = ['cancer', 'brain', 'heart', 'surgery', 'care', 'living'];
    const linkAxis = AX.indexOf(String(src.linkAxis || '')) >= 0 ? String(src.linkAxis) : null;
    return {
      id: String(src.id || `cu_${key}_${i}`),
      name, amount, mode,
      note: String(src.note == null ? '' : src.note).replace(/\s+/g, ' ').trim().slice(0, 60),
      linkAxis,
      linkSub: src.linkSub ? String(src.linkSub).slice(0, 24) : null
    };
  }

  /* 영역별 직접 기재 담보 — 이름이나 금액이 있는 항목만 돌려줍니다 */
  function customList(state, key) {
    const box = state && state.cov && state.cov.custom;
    const arr = box && box[key];
    if (!Array.isArray(arr)) return [];
    return arr.map((it, i) => sanitizeCustom(it, key, i)).filter((x) => x.name || x.amount > 0);
  }
  function customTotal(state, key) {
    return customList(state, key).reduce((a, x) => a + x.amount, 0);
  }
  /* 5개 영역 전부 — 리포트용 평탄 목록 */
  function customAll(state) {
    const out = [];
    CUSTOM_KEYS.forEach((k) => {
      customList(state, k).forEach((x, i) => {
        out.push({
          key: k, areaKey: k, area: CUSTOM_AREA_LABEL[k], order: i,
          id: x.id, name: x.name, amount: x.amount, mode: x.mode, modeLabel: CUSTOM_MODE_LABEL[x.mode], note: x.note
        });
      });
    });
    return out;
  }
  /* 세부 칸 배분 — subs: [{ key, rec }] → { byKey, rows, sum, count, cross }
     통합형/칸 미매칭은 권장액 비율로 나눕니다. 진단비 이름은 치료비 축에서 제외하고 표시합니다.
     v6.1 — 뇌·심장 공유 담보(특정순환계질환 3~5종 주요치료비)는 입력한 영역의 치료비 축에 100%,
     반대쪽 영역(형제 축)에도 같은 금액을 반영합니다(한 담보가 뇌·심장 양쪽 지급 사유에 대응).
     표시 합계는 이중 계산을 피하기 위해 입력 영역 금액만 씁니다. */
  function customCredits(state, key, subs, opts) {
    opts = opts || {};
    const items = customList(state, key);
    const map = CUSTOM_MAP[key] || [];
    const list = subs || [];
    const byKey = {};
    const crossByKey = {};
    list.forEach((s) => { byKey[s.key] = 0; crossByKey[s.key] = 0; });
    const recSum = list.reduce((a, s) => a + (Number(s.rec) || 0), 0);
    const rows = [];
    const ownShared = items.some((x) => isSharedRider(x.name) && x.amount > 0);
    items.forEach((x) => {
      let target = null;
      let skip = CUSTOM_DX_RE.test(x.name);
      /* v7.2 — 담보명 사전(BojangDambo)으로 먼저 찾고, 없을 때만 기존 정규식으로 내려갑니다.
         사용자가 1탭으로 연결한 linkAxis/linkSub 가 있으면 그 선택이 사전보다 우선합니다.
         다른 축으로 분류된 특약(예: 수술 영역에 적힌 암수술비)은 이 영역 금액에 넣지 않고
         rows 에만 남겨 화면에서 '축이 다릅니다'로 안내합니다. */
      const dm = (typeof BojangDambo !== 'undefined' && BojangDambo.match) ? BojangDambo.match(x.name) : null;
      const wantAxis = x.linkAxis || (dm && dm.axis) || null;
      const wantSub = x.linkSub || (dm && dm.sub) || null;
      const sharedAxis = !!(dm && (dm.shared || isSharedRider(x.name))) && (key === 'brain' || key === 'heart');
      const axisMismatch = !!wantAxis && wantAxis !== key && !sharedAxis;
      const unmatched = !wantAxis;
      if (!skip && !axisMismatch) {
        if (wantSub && (wantSub === 'main' ? true : byKey[wantSub] != null)) target = wantSub;
        else if (!wantSub && map.length) {
          const hit = map.find((m) => m[1].test(x.name));
          if (hit && (hit[0] === 'main' || byKey[hit[0]] != null)) target = hit[0];
        }
      }
      if (axisMismatch) skip = true;
      if (!skip && x.amount > 0) {
        if (target === 'main') {
          /* 통합형 주요치료비 — 혈전용해·수술 두 칸에 권장 비율로 나눕니다(중환자실 제외) */
          const mains = list.filter((s) => s.key === 'lysis' || s.key === 'surgery');
          const msum = mains.reduce((a, s) => a + (Number(s.rec) || 0), 0);
          if (msum > 0) mains.forEach((s) => { byKey[s.key] += (x.amount * (Number(s.rec) || 0)) / msum; });
          else if (recSum > 0) list.forEach((s) => { byKey[s.key] += (x.amount * (Number(s.rec) || 0)) / recSum; });
        } else if (target) byKey[target] += x.amount;
        else if (recSum > 0) list.forEach((s) => { byKey[s.key] += (x.amount * (Number(s.rec) || 0)) / recSum; });
      }
      rows.push({ id: x.id, name: x.name, amount: x.amount, mode: x.mode, sub: target, skip,
        axis: wantAxis, subWanted: wantSub, axisMismatch, unmatched, linked: !!x.linkAxis });
    });
    /* 형제 축(뇌↔심장) 공유 담보 반영 — 이 영역에 같은 담보가 직접 적혀 있지 않을 때만 */
    if ((key === 'brain' || key === 'heart') && opts.sibling) {
      const ownHas = items.some((x) => isSharedRider(x.name) && x.amount > 0 && !CUSTOM_DX_RE.test(x.name));
      if (!ownHas) {
        customList(state, opts.sibling).filter((x) => isSharedRider(x.name) && x.amount > 0 && !CUSTOM_DX_RE.test(x.name)).forEach((x) => {
          const mains = list.filter((s) => s.key === 'lysis' || s.key === 'surgery');
          const msum = mains.reduce((a, s) => a + (Number(s.rec) || 0), 0);
          if (msum > 0) mains.forEach((s) => { crossByKey[s.key] += (x.amount * (Number(s.rec) || 0)) / msum; });
        });
      }
    }
    Object.keys(byKey).forEach((k) => { byKey[k] = Math.round(byKey[k]); crossByKey[k] = Math.round(crossByKey[k] || 0); });
    return { byKey, crossByKey, rows, sum: items.reduce((a, x) => a + x.amount, 0), count: items.length, sharedRider: ownShared };
  }

  /* =========================================================
     v7.4 — 1~5종 수술비 세부(종별) 값
     · state.cov.surgery.disease15 는 종전과 같이 '1종 기준액' 대표값입니다(점수·회귀 호환).
     · 종별 금액은 disease15Tiers / injury15Tiers 에 { '1':10, '2':0 … '5':1000 } 로 보관합니다.
     · 1종 값이 있으면 대표값을 1종으로 맞추고, 1종이 비어 있으면 가장 낮은 종을 대표값으로 씁니다.
     ========================================================= */
  const TIER5_FIELDS = ['disease15', 'injury15'];
  const TIER5_NUMS = [1, 2, 3, 4, 5];
  const TIER5_LABEL_FALLBACK = ['1종', '2종', '3종', '4종', '5종'];
  function tier5Labels() {
    return (typeof TIER5_LABELS !== 'undefined' && TIER5_LABELS.length) ? TIER5_LABELS : TIER5_LABEL_FALLBACK;
  }
  function tier5Obj(state, field) {
    const s = state && state.cov && state.cov.surgery;
    const t = s && s[field + 'Tiers'];
    const out = {};
    TIER5_NUMS.forEach((i) => { out[String(i)] = (t && typeof t === 'object') ? Math.max(0, Number(t[String(i)] || 0) || 0) : 0; });
    return out;
  }
  function tier5Filled(state, field) {
    const t = tier5Obj(state, field);
    return TIER5_NUMS.filter((i) => t[String(i)] > 0).map((i) => ({ tier: i, value: t[String(i)] }));
  }
  /* "1종 10 ~ 5종 1,000" — 가장 낮은 종 ~ 가장 높은 종 */
  function tier5Range(state, field) {
    const f = tier5Filled(state, field);
    if (!f.length) return '';
    const lo = f[0], hi = f[f.length - 1];
    if (f.length === 1) return `${lo.tier}종 ${won(lo.value)}`;
    return `${lo.tier}종 ${won(lo.value)} ~ ${hi.tier}종 ${won(hi.value)}`;
  }
  /* "1종 10 · 2종 20 · 3종 200 · 5종 1,000 (4종 미확인)" */
  function tier5Detail(state, field) {
    const t = tier5Obj(state, field);
    const labels = tier5Labels();
    const bits = TIER5_NUMS.map((i) => `${labels[i - 1]} ${t[String(i)] > 0 ? won(t[String(i)]) : '—'}`);
    const missing = TIER5_NUMS.filter((i) => !(t[String(i)] > 0)).map((i) => labels[i - 1]);
    return bits.join(' · ') + (missing.length && missing.length < 5 ? ` (${missing.join('·')} 미확인)` : '');
  }
  /* PDF·표 한 칸에 들어가는 짧은 표기: "1종 10 · 5종 1,000만원" */
  function tier5Short(state, field) {
    const r = tier5Range(state, field);
    return r ? `${r}만원` : '없음';
  }
  function syncTier5(sg) {
    if (!sg || typeof sg !== 'object') return;
    TIER5_FIELDS.forEach((field) => {
      const tk = field + 'Tiers';
      const cur = sg[tk];
      const pick = (i) => {
        if (!cur || typeof cur !== 'object') return 0;
        if (Array.isArray(cur)) return cur[i - 1];
        return cur[String(i)];
      };
      const out = {};
      TIER5_NUMS.forEach((i) => { out[String(i)] = Math.max(0, Number(pick(i)) || 0) || 0; });
      const any = TIER5_NUMS.some((i) => out[String(i)] > 0);
      const rep = Math.max(0, Number(sg[field] || 0) || 0);
      /* 종별 값이 없고 대표값만 있으면 1종으로 옮깁니다(구버전 데이터 호환) */
      if (!any && rep > 0) out['1'] = rep;
      if (any) {
        const first = out['1'] > 0 ? out['1'] : (TIER5_NUMS.map((i) => out[String(i)]).find((v) => v > 0) || 0);
        sg[field] = first;
      }
      sg[tk] = out;
    });
  }

  /* =========================================================
     v7.4 — 뇌·심장 주요치료비(통합형) 분리
     state.cov.brain.main / heart.main = 주요치료비 금액(만원)
     state.cov.brain.mainShared / heart.mainShared = 뇌·심장 공통 담보 여부
     ========================================================= */
  function mainOf(state, key) {
    const c = state && state.cov && state.cov[key];
    const v = c ? c.main : 0;
    return (v && typeof v === 'object') ? 0 : Math.max(0, Number(v) || 0);
  }
  function mainSharedOf(state, key) {
    const c = state && state.cov && state.cov[key];
    return !!(c && c.mainShared);
  }
  /* 주요치료비를 단독 치료비 축(혈전용해·수술)에 권장 비율로 배분 — 중환자실 일당은 제외 */
  function mainCredit(state, key, subs) {
    const byKey = {};
    (subs || []).forEach((s) => { byKey[s.key] = 0; });
    let amount = mainOf(state, key);
    let fromSibling = false;
    if (!(amount > 0) && (key === 'brain' || key === 'heart')) {
      const sib = key === 'brain' ? 'heart' : 'brain';
      if (mainOf(state, sib) > 0 && mainSharedOf(state, sib)) { amount = mainOf(state, sib); fromSibling = true; }
    }
    if (!(amount > 0)) return { amount: 0, byKey, fromSibling };
    const mains = (subs || []).filter((s) => s.key === 'lysis' || s.key === 'surgery');
    const msum = mains.reduce((a, s) => a + (Number(s.rec) || 0), 0);
    if (msum > 0) mains.forEach((s) => { byKey[s.key] += (amount * (Number(s.rec) || 0)) / msum; });
    Object.keys(byKey).forEach((k) => { byKey[k] = Math.round(byKey[k]); });
    return { amount, byKey, fromSibling };
  }

  const TREAT_MIN = 500, TREAT_MAX = 3000;
  const NEURO_MIN = 500, NEURO_MAX = 3000;
  const CANCER_ITEM = () => PRIORITY[0];

  /* 세부 1종의 권장 금액(만원) — 100만원 단위, 500~3,000만원 */
  function subRec(baseRec, sub, part) {
    const f = (sub && sub.factor) || 0;
    const min = (part && part.min) || TREAT_MIN;
    const max = (part && part.max) || TREAT_MAX;
    const raw = Math.round(((Number(baseRec) || 0) * f) / 100) * 100;
    return clamp(raw, min, max);
  }
  function treatRec(baseRec, sub) { return subRec(baseRec, sub, { min: TREAT_MIN, max: TREAT_MAX }); }
  function treatRecs(baseRec) { return TREAT_SUBS.map((s) => treatRec(baseRec, s)); }

  function emptyGroup(subs) {
    const o = {};
    (subs || []).forEach((s) => { o[s.key] = 0; });
    return o;
  }
  function emptyTreat() { return emptyGroup(TREAT_SUBS); }
  function emptyNeuro() { return emptyGroup(NEURO_SUBS); }

  function groupObj(state, key, partKey) {
    const c = state && state.cov && state.cov[key];
    const t = c && c[partKey];
    return (t && typeof t === 'object' && !Array.isArray(t)) ? t : null;
  }
  /* 세부 값이 아직 숫자(구버전 단일 항목)여도 합계는 읽힙니다 */
  function groupSum(state, key, partKey) {
    const c = state && state.cov && state.cov[key];
    const t = c ? c[partKey] : 0;
    if (t && typeof t === 'object') return Object.keys(t).reduce((a, k) => a + (Number(t[k]) || 0), 0);
    return Number(t || 0) || 0;
  }
  function treatSum(state) { return groupSum(state, 'cancer', 'treatment'); }
  function treatObj(state) { return groupObj(state, 'cancer', 'treatment'); }
  function treatCount(state) {
    const t = treatObj(state);
    if (!t) return treatSum(state) > 0 ? 1 : 0;
    return TREAT_SUBS.filter((s) => Number(t[s.key] || 0) > 0).length;
  }
  function treatMissing(state) {
    const t = treatObj(state) || {};
    return TREAT_SUBS.filter((s) => !(Number(t[s.key] || 0) > 0)).map((s) => s.label);
  }
  function neuroSum(state, key) { return groupSum(state, key, 'treat'); }
  function dxShort(label) { return String(label || '').replace(/\s*진단비$/, ''); }
  function neuroCount(state, key) {
    const t = groupObj(state, key, 'treat') || {};
    return NEURO_SUBS.filter((s) => Number(t[s.key] || 0) > 0).length;
  }
  function neuroMissing(state, key) {
    const t = groupObj(state, key, 'treat') || {};
    return NEURO_SUBS.filter((s) => !(Number(t[s.key] || 0) > 0)).map((s) => s.label);
  }

  /* =========================================================
     v6.1 — 파생값 단일 창구 (effSum · effCnt · gapOf)
     직접 기재 담보를 포함한 '실포값' 계산은 이 세 함수만 쓸니다.
     1장 요약 · 10장 상세 · 고객용 30장 · 훼면이 모듬 같은 값을 보게 합니다.
       · subEff(s) : 세부 칸의 실효 금액 (val + 직접 기재 + 공유 담보)
       · effSum(part) : 파트 실효 합계 (group은 세부 합, amount는 val)
       · effCnt(part) : 금액이 있는 칸 수 (group)
       · gapOf(part) : { val, rec, need, pct, gap } — 부족분을 실효값 기준으로
     ========================================================= */
  function subEff(s) { return Number(s && (s.eff != null ? s.eff : s.val)) || 0; }
  function subOwn(s) { return Number(s && (s.own != null ? s.own : (s.eff != null ? s.eff : s.val))) || 0; }
  /* effSum — 표시·합계용 실효 '금액'(직접 기재 포함, 공유 담보는 한 번만) */
  function effSum(part) {
    if (!part) return 0;
    if (part.subs && part.subs.length) return part.subs.reduce((a, s) => a + subOwn(s), 0);
    return Number(part.val || 0) || 0;
  }
  /* fillSum — 충족도 계산용(공유 담보를 뇌·심장 양쪽 축에 반영) */
  function fillSum(part) {
    if (!part) return 0;
    if (part.subs && part.subs.length) return part.subs.reduce((a, s) => a + subEff(s), 0);
    return Number(part.val || 0) || 0;
  }
  function effCnt(part) {
    if (!part) return 0;
    if (part.subs && part.subs.length) return part.subs.filter((s) => subEff(s) > 0).length;
    return Number(part.val || 0) > 0 ? 1 : 0;
  }
  function gapOf(part) {
    if (!part) return { val: 0, rec: 0, need: 0, pct: 0, gap: false };
    const core = part.dx && part.dx.core;
    const val = part.type === 'dxset' && core ? Number(core.val || 0) : fillSum(part);
    const rec = part.type === 'dxset' && core ? Number(core.rec || part.rec || 0) : Number(part.rec || 0);
    const need = Math.max(0, rec - Math.min(val, rec));
    return { val, rec, need, pct: rec > 0 ? Math.round(clamp(val / rec, 0, 1) * 100) : 0, gap: need > 0 };
  }
  /* 핵심(첫) 축이 0원인지 — 넓은 범위 0원 / 일반암 0원 / 일반병원 간병 0원 */
  function primaryEmpty(part) {
    if (!part) return true;
    if (part.type === 'dxset') return !(part.dx && part.dx.core && Number(part.dx.core.val) > 0);
    if (part.type === 'group') return !(part.subs || []).some((s) => subEff(s) > 0);
    if (part.type === 'amount') return !(Number(part.val) > 0);
    if (part.type === 'bool') return !part.val;
    if (part.type === 'scale') return !part.option || !(Number(part.option.score) > 0.5);
    return false;
  }

  /* ---------- 구버전 데이터 마이그레이션 (v4.2) ----------
     저장된 localStorage 세션·상담 이력·가져온 JSON을 지금 구조로 옮깁니다.
     금액을 알 수 없는 boolean 보유 표시는 표준 금액으로 채우고, 확인이 필요하다는 메모를 남깁니다. */
  /* ---------- v5.9 음수·비정상 금액 차단 ----------
     입력칸·세션·가져온 JSON·클라우드 복원 어느 경로로 들어와도 0 이상으로 맞춥니다.
     음수(-5)나 숫자가 아닌 값은 0 으로, 진단비는 5,000만원, 월 보험료는 300만원 상한을 넘지 않습니다.
     반환값은 보정한 칸 수입니다. */
  function clampAmounts(state) {
    if (!state || !state.cov) return 0;
    let fixed = 0;
    const fix = (v, max) => {
      const x = Number(v);
      const safe = isFinite(x) ? Math.max(0, Math.min(max == null ? 100000 : max, x)) : 0;
      if (safe !== x) fixed++;
      return safe;
    };
    const cov = state.cov;
    if (cov.cancer) {
      cov.cancer.general = fix(cov.cancer.general);
      cov.cancer.similar = fix(cov.cancer.similar);
      const t = cov.cancer.treatment;
      if (t && typeof t === 'object') Object.keys(t).forEach((k) => { t[k] = fix(t[k]); });
    }
    ['brain', 'heart'].forEach((key) => {
      const c = cov[key];
      if (!c) return;
      if (c.dx && typeof c.dx === 'object') Object.keys(c.dx).forEach((k) => { c.dx[k] = fix(c.dx[k], DX_MAX); });
      if (c.treat && typeof c.treat === 'object') Object.keys(c.treat).forEach((k) => { c.treat[k] = fix(c.treat[k]); });
      if (typeof c.main !== 'object') c.main = fix(c.main);
    });
    if (cov.surgery) {
      Object.keys(cov.surgery).forEach((k) => {
        const v = cov.surgery[k];
        /* v7.4 — 종별 금액 객체(disease15Tiers 등)는 안쪽 값을 각각 보정합니다 */
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          Object.keys(v).forEach((k2) => { v[k2] = fix(v[k2]); });
          return;
        }
        cov.surgery[k] = fix(v);
      });
    }
    if (cov.care) {
      cov.care.daily = fix(cov.care.daily);
      cov.care.nDaily = fix(cov.care.nDaily);
    }
    if (cov.living && typeof cov.living === 'object') {
      Object.keys(cov.living).forEach((k) => {
        if (typeof cov.living[k] === 'number') cov.living[k] = fix(cov.living[k]);
      });
    }
    if (cov.custom && typeof cov.custom === 'object') {
      Object.keys(cov.custom).forEach((k) => {
        const arr = cov.custom[k];
        if (Array.isArray(arr)) arr.forEach((it) => { if (it && typeof it === 'object') it.amount = fix(it.amount); });
      });
    }
    state.premium = fix(state.premium, 300);
    if (Array.isArray(state.contracts)) state.contracts.forEach((c) => { if (c) c.premium = fix(c.premium, 300); });
    return fixed;
  }

  function normalizeState(state) {
    const res = { migrated: false, notes: [] };
    if (!state || !state.cov) return res;
    const cov = state.cov;

    /* 1) 암 주요치료비: 단일 숫자 → 5종 분배 (합계 보존) */
    if (cov.cancer) {
      const c = cov.cancer;
      const t = c.treatment;
      if (!(t && typeof t === 'object')) {
        const legacy = Number(t || 0) || 0;
        const recs = treatRecs(CANCER_ITEM().rec[state.age] || 5000);
        const recSum = recs.reduce((a, b) => a + b, 0) || 1;
        const out = emptyTreat();
        TREAT_SUBS.forEach((s, i) => {
          out[s.key] = legacy > 0 ? Math.round((legacy * recs[i]) / recSum / 10) * 10 : 0;
        });
        c.treatment = out;
        if (legacy > 0) { c.treatmentLegacy = legacy; res.migrated = true; res.notes.push('암 주요치료비 단일 금액을 5종으로 나눠 옮겼습니다(합계 유지).'); }
      } else {
        TREAT_SUBS.forEach((s) => { if (typeof t[s.key] !== 'number') t[s.key] = Number(t[s.key] || 0) || 0; });
      }
      if (typeof c.general !== 'number') c.general = 0;
      if (typeof c.similar !== 'number') c.similar = 0;
      c.recur = !!c.recur;
    }

    /* 2) 뇌·심장 주요치료비: boolean/단일 → 3종 + 진단비 3단계/2단계 (v5.0) */
    ['brain', 'heart'].forEach((key) => {
      const c = cov[key];
      if (!c) return;
      /* 2-a) 진단비 금액 칸 (v5.0) — 구버전 범위 선택(scope)을 금액으로 옮깁니다 */
      const subs = DX_SUBS[key];
      const isObj = c.dx && typeof c.dx === 'object' && !Array.isArray(c.dx);
      if (!isObj) {
        const out = {};
        subs.forEach((s) => { out[s.key] = 0; });
        const legacyScope = c.scope;
        const map = { bleed: 'bleed', stroke: 'stroke', vascular: 'vascular', mi: 'ami', ischemic: 'ischemic', cardiac: 'ischemic' };
        const k = legacyScope && legacyScope !== 'none' ? map[legacyScope] : null;
        if (k && out[k] != null) {
          out[k] = 2000;
          res.migrated = true;
          res.notes.push(`${key === 'brain' ? '뇌' : '심장'} 보장 범위 선택을 진단비 2,000만원으로 옮겼습니다 — 실제 가입금액을 확인하세요.`);
        }
        c.dx = out;
      } else {
        subs.forEach((s) => {
          if (typeof c.dx[s.key] !== 'number') c.dx[s.key] = Number(c.dx[s.key]) || 0;
          c.dx[s.key] = Math.max(0, Math.min(DX_MAX, c.dx[s.key]));
        });
      }
      delete c.scope;
      const legacyBool = (typeof c.treat === 'boolean') ? c.treat : (typeof c.surgery === 'boolean' ? c.surgery : null);
      if (!(c.treat && typeof c.treat === 'object')) {
        const out = emptyNeuro();
        if (legacyBool) {
          NEURO_SUBS.forEach((s) => { out[s.key] = 1000; });
          res.migrated = true;
          res.notes.push(`${key === 'brain' ? '뇌' : '심장'} 주요치료비 보유 표시를 3종 각 1,000만원으로 옮겼습니다 — 실제 가입금액을 확인하세요.`);
        }
        c.treat = out;
      } else {
        NEURO_SUBS.forEach((s) => { if (typeof c.treat[s.key] !== 'number') c.treat[s.key] = Number(c.treat[s.key + ''] || 0) || 0; });
      }
      delete c.surgery;
      /* v7.4 — 주요치료비(통합형) 칸은 숫자로 맞춥니다. 없으면 0 (기존 점수 영향 없음) */
      c.main = Math.max(0, Math.min(100000, Number(c.main) || 0));
      c.mainShared = !!c.mainShared;
    });

    /* 3) 수술비: 질병 4축 + 상해 2축 */
    if (cov.surgery) {
      const s = cov.surgery;
      const legacy = typeof s.injury === 'boolean' || typeof s.nDae === 'boolean';
      if (legacy) {
        const d15 = Number(s.disease || 0);
        s.disease15 = d15;
        s.disease = 0;
        s.diseaseNdae = s.nDae ? 500 : 0;
        s.diseaseNonPay = 0;
        s.injury15 = 0;
        s.injury = s.injury ? 50 : 0;
        delete s.nDae;
        res.migrated = true;
        res.notes.push('수술비를 질병 4축·상해 2축으로 세분화했습니다 — 기존 1~5종 금액은 그대로 옮겼습니다.');
      }
      ['disease', 'disease15', 'diseaseNdae', 'diseaseNonPay', 'injury', 'injury15'].forEach((k) => {
        if (typeof s[k] !== 'number') s[k] = Number(s[k] || 0) || 0;
      });
      /* v7.4 — 종별 칸(1~5종)을 항상 5개로 맞추고 대표값(1종)을 동기화합니다 */
      syncTier5(s);
    }

    /* 4) 간병비: 일반/요양 분리 + 약관 요건 */
    if (cov.care) {
      const c = cov.care;
      if (typeof c.daily !== 'number') c.daily = Number(c.daily || 0) || 0;
      if (typeof c.nDaily !== 'number') { c.nDaily = Number(c.nDaily || 0) || 0; if (c.daily > 0) { res.notes.push('간병 일당을 일반병원 칸으로 옮겼습니다 — 요양병원 해당 여부를 확인하세요.'); } }
      if (!c.basis) c.basis = 'unknown';
      if (!c.family) c.family = 'conditional';
      c.nursing = !!c.nursing;
      c.ltc = !!c.ltc;
      if (!c.mode) c.mode = 'normal';
    }

    /* 4-b) v7.2 — 생활·실손 참고 축 19칸 (없으면 0/false로 채웁니다. 기존 상담은 영향 없음) */
    if (!cov.living || typeof cov.living !== 'object' || Array.isArray(cov.living)) cov.living = {};
    (typeof LIVING_ITEMS !== 'undefined' ? LIVING_ITEMS : []).forEach((l) => {
      const cur = cov.living[l.key];
      if (l.type === 'bool') cov.living[l.key] = !!cur;
      else cov.living[l.key] = Number(cur || 0) || 0;
    });

    /* 5) v5.6 — 증권 담보 직접 기재 배열을 항상 5개 영역으로 맞춥니다 (없으면 빈 배열) */
    if (!cov.custom || typeof cov.custom !== 'object' || Array.isArray(cov.custom)) cov.custom = {};
    CUSTOM_KEYS.forEach((k) => {
      const arr = cov.custom[k];
      cov.custom[k] = Array.isArray(arr) ? arr.map((it, i) => sanitizeCustom(it, k, i)) : [];
    });

    if (typeof state.premium !== 'number') state.premium = Number(state.premium || 0) || 0;
    if (!state.flags) state.flags = {};
    if (!Array.isArray(state.contracts)) state.contracts = [];
    if (!Array.isArray(state.family)) state.family = [];
    if (!state.disc || typeof state.disc !== 'object') state.disc = {};
    /* v5.9 — 구조를 맞춘 뒤 음수·비정상 금액을 0 이상으로 보정합니다 */
    res.clamped = clampAmounts(state);
    return res;
  }

  /* 하위 호환: 예전 이름 */
  function normalizeCov(state) { return normalizeState(state); }

  function getVal(state, item, part) {
    const c = state.cov && state.cov[item.key];
    return c ? c[part.key] : undefined;
  }

  function partLevel(fill, val) {
    if (fill >= 0.999) return 'enough';
    if (fill >= 0.6) return 'check';
    if (fill > 0 || val) return 'short';
    return 'none';
  }

  /* 3단계 기준(최소·권장·충분) 게이지 판정 */
  function stageOf(val, tiers, rec) {
    const v = Number(val) || 0;
    if (!tiers) return null;
    if (v <= 0) return { code: 'none', label: '없음', pct: 0 };
    if (v >= tiers.enough) return { code: 'enough', label: '충분', pct: 100 };
    if (v >= tiers.rec) return { code: 'rec', label: '권장 충족', pct: Math.round((v / tiers.enough) * 100) };
    if (v >= tiers.min) return { code: 'min', label: '최소 충족', pct: Math.round((v / tiers.enough) * 100) };
    if (rec > 0) return { code: 'low', label: '기준선 확인 권장', pct: Math.round((v / rec) * 100) };
    return { code: 'low', label: '기준선 확인 권장', pct: 0 };
  }

  /* ---------- 담보 1개 평가 ---------- */
  function evalItem(state, item) {
    const std = (typeof ageStandard === 'function') ? ageStandard(item.key, state.age) : null;
    const baseRec = std ? std.rec : (item.rec[state.age] || 0);
    const itemTiers = std ? std.tiers : item.tiers;
    const firstKey = item.parts[0] && item.parts[0].key;
    const parts = item.parts.map((p) => {
      const tiers = p.tiers || (p.key === firstKey ? itemTiers : null) || null;
      let fill = 0, rec = 0, val = 0, option = null, subs = null, stage = null, dx = null;
      let customInfo = null, mainInfo = null;
      if (p.type === 'amount') {
        rec = Math.round(baseRec * p.factor);
        val = Number(getVal(state, item, p) || 0);
        fill = rec > 0 ? clamp(val / rec, 0, 1) : 0;
        stage = stageOf(val, tiers, rec);
      } else if (p.type === 'group') {
        /* 세부별 권장 대비 충족도(권장 비중 가중) */
        const raw = getVal(state, item, p);
        const src = (raw && typeof raw === 'object') ? raw : {};
        const list = (p.subs || TREAT_SUBS);
        /* v5.6 — 증권 직접 기재 담보를 세부 칸에 합산 (비어 있으면 종전과 동일)
           v6.1 — 뇌·심장 공유 담보는 형제 축에도 반영 */
        const sib = item.key === 'brain' ? 'heart' : item.key === 'heart' ? 'brain' : null;
        const recList = list.map((sp) => ({ key: sp.key, rec: subRec(baseRec, sp, p) }));
        const cred = customCredits(state, item.key, recList, { sibling: sib });
        customInfo = cred;
        /* v7.4 — 주요치료비(통합형)를 단독 치료비 축에 배분 (값이 없으면 0 → 종전과 동일) */
        const mainC = mainCredit(state, item.key, recList);
        mainInfo = mainC;
        subs = list.map((sp) => {
          const srec = subRec(baseRec, sp, p);
          const sval = Number(src[sp.key] || 0) || 0;
          const scred = Number(cred.byKey[sp.key] || 0) || 0;
          const scross = Number((cred.crossByKey || {})[sp.key] || 0) || 0;
          const smain = Number(mainC.byKey[sp.key] || 0) || 0;
          /* 형제(뇌↔심장) 공유 주요치료비는 충족도에는 넣지만 금액 합계에는 한 번만 셈합니다 */
          const smainOwn = mainC.fromSibling ? 0 : smain;
          const eff = sval + scred + scross + smain;
          const sfill = srec > 0 ? clamp(eff / srec, 0, 1) : 0;
          return {
            key: sp.key, label: sp.label, hint: sp.hint, rec: srec, val: sval, custom: scred, cross: scross, main: smain, own: sval + scred + smainOwn, eff, fill: sfill,
            pct: Math.round(sfill * 100), level: partLevel(sfill, eff), part: sp,
            min: p.min || 500, max: p.max || 3000
          };
        });
        rec = subs.reduce((a, s) => a + s.rec, 0);
        val = subs.reduce((a, s) => a + s.val, 0);
        fill = rec > 0 ? subs.reduce((a, s) => a + Math.min(s.eff, s.rec), 0) / rec : 0;
      } else if (p.type === 'dxset') {
        /* v5.0 — 범위별 진단비 금액. 평가 주축 = 가장 넓은 범위(뇌혈관·허혈성심장) */
        const raw = getVal(state, item, p);
        const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
        const list = p.subs || [];
        const coreKey = p.core || ((list.find((s) => s.core) || list[list.length - 1] || {}).key);
        subs = list.map((sp) => {
          const srec = Number(sp.rec) || Math.round(baseRec * (sp.factor || 1));
          const sval = Number(src[sp.key] || 0) || 0;
          const sfill = srec > 0 ? clamp(sval / srec, 0, 1) : 0;
          return {
            key: sp.key, label: sp.label, codes: sp.codes, hint: sp.hint, rec: srec, val: sval, fill: sfill,
            pct: Math.round(sfill * 100), level: partLevel(sfill, sval), part: sp,
            isCore: sp.key === coreKey, min: 0, max: p.max || DX_MAX
          };
        });
        const core = subs.find((s) => s.isCore) || subs[0] || { val: 0, rec: 0, fill: 0, label: '', key: coreKey };
        let f = core.fill;
        if (!(core.val > 0)) {
          /* 넓은 범위가 0원이면 좁은 범위에 부분 점수만 (뇌경색·협심증은 여전히 공백) */
          subs.forEach((s) => { if (!s.isCore) f = Math.max(f, s.fill * (Number(s.part && s.part.part) || 0.4)); });
        }
        fill = clamp(f, 0, 1);
        val = subs.reduce((a, s) => a + s.val, 0);
        rec = core.rec || 0;
        stage = stageOf(core.val, p.tiers || item.tiers, core.rec);
        dx = {
          subs,
          core,
          gapWarn: !(core.val > 0) && subs.some((s) => s.val > 0),
          gapLabel: core.label,
          scenarios: dxScenarios(state, item.key),
          total: val
        };
      } else if (p.type === 'scale') {
        const v = getVal(state, item, p) || p.options[0].v;
        option = p.options.find((o) => o.v === v) || p.options[0];
        fill = option.score;
      } else {
        val = !!getVal(state, item, p);
        fill = val ? 1 : 0;
      }
      return { key: p.key, label: p.label, type: p.type, weight: p.weight, fill, rec, val, option, part: p, subs, stage, tiers, dx,
        judgeable: p.std !== false, noStandard: p.std === false,
        customVal: customInfo ? subs.reduce((a, s) => a + Number(s.custom || 0), 0) : 0,
        crossVal: customInfo ? subs.reduce((a, s) => a + Number(s.cross || 0), 0) : 0,
        sharedRider: customInfo ? !!customInfo.sharedRider : false,
        customSum: customInfo ? customInfo.sum : 0,
        customCount: customInfo ? customInfo.count : 0,
        customRows: customInfo ? customInfo.rows : null,
        mainVal: mainInfo ? mainInfo.amount : 0,
        mainFromSibling: mainInfo ? !!mainInfo.fromSibling : false,
        mainOwn: (item.key === 'brain' || item.key === 'heart') ? mainOf(state, item.key) : 0 };
    });
    let fill = parts.reduce((a, p) => a + p.weight * p.fill, 0);
    /* v6.1 — 간병 요건(지급기준) 미확인 상태에서 금액만으로 70%를 넘기지 않습니다 */
    const careBasisUnknown = item.key === 'care' && (!state.cov.care || !state.cov.care.basis || state.cov.care.basis === 'unknown');
    if (careBasisUnknown) fill = Math.min(fill, 0.7);
    const primary = parts[0].fill;
    /* v6.1 — 공백은 '핵심(첫) 축 0원'으로 판정합니다. 두 번째 축(유사암·요양병원 등)이
       조금 있어도 핵심 축이 0원이면 공백입니다. */
    const primaryGap = primaryEmpty(parts[0]);
    let level, label;
    if (primaryGap) { level = 'gap'; label = '보완 후보'; }
    else if (fill >= 0.9) { level = 'ok'; label = '적정'; }
    else { level = 'need'; label = '확인 권장'; }
    return { item, baseRec, parts, fill, level, label, primary, primaryGap, careCapped: careBasisUnknown, tiers: itemTiers || null,
      standard: std || null };
  }

  /* ---------- 보장 요약 문장 ---------- */
  function summaryOf(state, item, r) {
    const c = state.cov[item.key] || {};
    const P = (k) => r.parts.find((p) => p.key === k) || {};
    if (item.key === 'cancer') {
      const bits = [`일반암 ${won(c.general)}만원`];
      bits.push(c.similar > 0 ? `유사암 ${won(c.similar)}만원` : '유사암 없음');
      /* v5.6 — 직접 기재 담보가 있으면 치료비 축 합계에 포함해 말합니다 */
      const tp = r.parts.find((p) => p.key === 'treatment');
      const tEff = tp ? (tp.subs || []).reduce((a, s) => a + Number(s.eff || 0), 0) : treatSum(state);
      const tCnt = tp ? (tp.subs || []).filter((s) => Number(s.eff || 0) > 0).length : treatCount(state);
      const tAdd = tp && tp.customVal > 0 ? ` (직접 기재 ${won(tp.customVal)} 포함)` : '';
      bits.push(tEff > 0 ? `치료비 5종 ${won(tEff)}만원 ${tCnt}/5${tAdd}` : '치료비 5종 없음');
      if (c.recur) bits.push('재진단 보장');
      return bits.join(' · ');
    }
    if (item.key === 'brain' || item.key === 'heart') {
      const p = P('dx');
      const g = P('treat');
      const gSubs = g.subs || [];
      /* v7.4 — 단독 치료비(혈전용해·수술·중환자실)와 주요치료비(통합형)를 나눠 말합니다 */
      const ownVal = (s) => Number(s.val || 0) + Number(s.custom || 0);
      const n = gSubs.filter((s) => ownVal(s) > 0).length;
      const gOwn = gSubs.reduce((a, s) => a + ownVal(s), 0);
      const gAdd = g.customVal > 0 ? ` (직접 기재 ${won(g.customVal)} 포함)` : '';
      const mainBit = g.mainVal > 0 ? ` · 주요치료비 ${won(g.mainVal)}만원${g.mainFromSibling ? '(뇌·심장 공유)' : ''}` : '';
      const d = p.dx || {};
      const core = d.core;
      const narrow = (p.subs || []).filter((s) => !s.isCore && s.val > 0).map((s) => `${dxShort(s.label)} ${won(s.val)}`);
      const coreTxt = core && core.val > 0
        ? `${dxShort(core.label)} ${won(core.val)}만원`
        : (d.gapWarn ? `범위 공백(${dxShort(core ? core.label : '')} 0원)` : '진단비 없음');
      return `${coreTxt}${narrow.length ? ' + ' + narrow.join(' + ') + '만원' : ''} · 치료비 3종 ${n}/3 ${won(gOwn)}만원${gAdd}${mainBit}`;
    }
    if (item.key === 'surgery') {
      const dz = ['disease', 'disease15', 'diseaseNdae', 'diseaseNonPay'].filter((k) => Number(P(k).val) > 0).length;
      const ij = ['injury', 'injury15'].filter((k) => Number(P(k).val) > 0).length;
      /* v7.4 — 1~5종은 종별 금액을 함께 보여 줍니다 */
      const t1 = tier5Range(state, 'disease15'), t2 = tier5Range(state, 'injury15');
      const tierBit = (t1 ? ` · 질병 1~5종 ${t1}만원` : '') + (t2 ? ` · 상해 1~5종 ${t2}만원` : '');
      return `질병 ${dz}/4축 · 상해 ${ij}/2축` + (P('diseaseNdae').val > 0 ? ` · N대 ${won(P('diseaseNdae').val)}만원` : ' · N대 없음') + tierBit;
    }
    const bits = [`일반병원 ${won(c.daily)}만원`, c.nDaily > 0 ? `요양병원 ${won(c.nDaily)}만원` : '요양병원 없음'];
    const basisLabel = { time: '시간 기준', money: '금액 기준', unknown: '지급기준 미확인' }[c.basis] || '지급기준 미확인';
    bits.push(basisLabel);
    if (c.family === 'yes') bits.push('가족간병 인정'); else if (c.family === 'no') bits.push('가족간병 불인정');
    if (c.nursing) bits.push('간호간병');
    if (c.ltc) bits.push('장기요양');
    return bits.join(' · ');
  }

  /* ---------- 점수 ---------- */
  function weights(state) {
    const w = Object.assign({}, SCORE_MODEL.base);
    const ageAdj = SCORE_MODEL.ageAdj[state.age] || {};
    const jobAdj = SCORE_MODEL.jobAdj[state.job] || {};
    Object.keys(ageAdj).forEach((k) => { w[k] = Math.max(4, w[k] + ageAdj[k]); });
    Object.keys(jobAdj).forEach((k) => { w[k] = Math.max(4, w[k] + jobAdj[k]); });
    return w;
  }

  function computeScore(state, rows) {
    const w = weights(state);
    let sum = 0, wsum = 0;
    rows.forEach(({ item, r }) => {
      const ww = w[item.key] || 0;
      sum += ww * clamp(r.fill, 0, 1);
      wsum += ww;
    });
    let score = wsum ? (sum / wsum) * 100 : 0;
    const penalty = [];
    if (state.silson === 'none') { score += SCORE_MODEL.penalty.silsonNone; penalty.push({ v: SCORE_MODEL.penalty.silsonNone, t: '실손 공백' }); }
    if (state.silson === '5') { score += SCORE_MODEL.penalty.silson5; penalty.push({ v: SCORE_MODEL.penalty.silson5, t: '5세대 비중증 축소' }); }
    if (state.flags && state.flags.renew) { score += SCORE_MODEL.penalty.renew; penalty.push({ v: SCORE_MODEL.penalty.renew, t: '갱신형 중심' }); }
    score = Math.round(clamp(score, 0, 100));
    const grade = SCORE_MODEL.grades.find((g) => score >= g.min) || SCORE_MODEL.grades[SCORE_MODEL.grades.length - 1];
    return { score, grade, penalty, w };
  }

  /* 종합 등급 문자(A+~C) — 리포트·화면 공통 임계(SCORE_MODEL.grades와 일치) */
  function gradeLetter(score) {
    if (score >= 88) return 'A+';
    if (score >= 72) return 'A';
    if (score >= 56) return 'B+';
    if (score >= 38) return 'B';
    return 'C';
  }

  /* ---------- 보험나이 · 상령일 ---------- */
  /* 한국어 조사 — 받침 유무로 '이/가·은/는·을/를·과/와'를 고릅니다.
     (예: '간병비이' → '간병비가', '뇌을' → '뇌를') 한글이 아닌 글자로 끝나면 뒤 말에 붙는 쪽을 씁니다. */
  const JOSA_PAIR = { '이가': ['이', '가'], '은는': ['은', '는'], '을를': ['을', '를'], '과와': ['과', '와'] };
  function josa(word, pair) {
    const p = JOSA_PAIR[pair] || JOSA_PAIR['이가'];
    const s = String(word == null ? '' : word).trim();
    const code = s ? s.charCodeAt(s.length - 1) : 0;
    if (code < 0xac00 || code > 0xd7a3) return s + p[1];
    return s + ((code - 0xac00) % 28 ? p[0] : p[1]);
  }

  function parseDate(s) {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
    /* v6.1 — 2/29 처럼 그 해에 없는 날짜는 말일로 당겨 읽습니다(3/1 로 넘어가면 상령일이 틀어짐). */
    const last = new Date(y, mo, 0).getDate();
    const d = new Date(y, mo - 1, Math.min(day, last));
    return isNaN(d.getTime()) ? null : d;
  }

  function monthsBetween(from, to) {
    let m = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
    if (to.getDate() < from.getDate()) m -= 1;
    return m;
  }

  function insuranceAge(birth, ref) {
    const b = parseDate(normalizeBirth(birth));
    if (!b) return null;
    const m = Math.max(0, monthsBetween(b, ref || new Date()));
    return Math.floor(m / 12) + (m % 12 >= 6 ? 1 : 0);
  }

  /* v7.5.2 — 생년월일 표기 통일
     화면·PDF 업로드에서 '850312-1'·'19850312'·'850312'처럼 들어와도 YYYY-MM-DD로 읽습니다.
     (예전엔 '850312-1'을 날짜로 읽지 못해 '보험나이 null세'로 인쇄됐습니다.) */
  function normalizeBirth(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = s.replace(/\D/g, '');
    if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    if (d.length >= 7) {
      const g = Number(d[6]);
      const century = (g === 3 || g === 4 || g === 7 || g === 8) ? 2000 : (g === 9 || g === 0) ? 1800 : 1900;
      return `${century + Number(d.slice(0, 2))}-${d.slice(2, 4)}-${d.slice(4, 6)}`;
    }
    if (d.length === 6) {
      const yy = Number(d.slice(0, 2));
      const nowYy = new Date().getFullYear() % 100;
      return `${(yy <= nowYy ? 2000 : 1900) + yy}-${d.slice(2, 4)}-${d.slice(4, 6)}`;
    }
    return '';
  }

  /* 상령일 = 생일 + 6개월. 보험나이가 한 살 올라가는 날
     v6.1 — 2/29생을 new Date(y,2,29)로 만들면 3/1로 넘어가 9/1로 계산되던 오차 수정.
     월·일을 직접 더하고, 그 달에 없는 날짜(2/29·4/31 등)는 말일로 맞춥니다. */
  function nextAgeDay(birth, ref) {
    const birthNorm = normalizeBirth(birth);
    const b = parseDate(birthNorm);
    if (!b) return null;
    /* v6.1 — 2/29생은 원래 일자(29)를 유지한 채 월만 더하고, 그 달에 없는 날짜만 말일로 맞춥니다.
       (v6.0 은 new Date(y,2,29) → 3/1 → 9/1 로 계산되는 오차가 있었습니다.) */
    const raw = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthNorm));
    const bm = raw ? Number(raw[2]) - 1 : b.getMonth();
    const bd = raw ? Number(raw[3]) : b.getDate();
    const now = ref || new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const mk = (y) => {
      const mTotal = bm + 6;
      const yy = y + Math.floor(mTotal / 12);
      const mm = ((mTotal % 12) + 12) % 12;
      const last = new Date(yy, mm + 1, 0).getDate();
      return new Date(yy, mm, Math.min(bd, last));
    };
    let target = mk(today.getFullYear());
    if (target < today) target = mk(today.getFullYear() + 1);
    const days = Math.round((target - today) / 86400000);
    const fmt = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
    return { date: target, label: fmt, days, insuranceAgeBefore: insuranceAge(birthNorm, new Date(target.getTime() - 86400000)), insuranceAgeAfter: insuranceAge(birthNorm, target) };
  }

  function ageBandFromBirth(birth, ref) {
    const a = insuranceAge(normalizeBirth(birth), ref);
    if (a == null) return null;
    const band = Math.max(20, Math.min(70, Math.floor(a / 10) * 10));
    return String(band);
  }

  /* ---------- 세부 항목 매트릭스 ---------- */
  const LEVEL_LABEL = { enough: '충분', check: '점검', short: '보완 후보', none: '미가입' };

  function partRows(state, rows) {
    const out = [];
    rows.forEach(({ item, r }) => {
      r.parts.forEach((p) => {
        out.push({
          itemKey: item.key, itemName: item.name, rank: item.rank,
          key: p.key, label: p.label, type: p.type,
          fill: p.fill, pct: Math.round(p.fill * 100),
          val: p.val, rec: p.rec, option: p.option, stage: p.stage, tiers: p.tiers,
          subs: p.subs ? p.subs.map((s) => ({ label: s.label, key: s.key, val: s.val, rec: s.rec, fill: s.fill, pct: s.pct, level: s.level, codes: s.codes })) : null,
          level: partLevel(p.fill, p.val),
          text: p.type === 'amount' ? `${won(p.val)}만원 / ${won(p.rec)}만원${p.stage ? ` (${p.stage.label})` : ''}`
            : p.type === 'group' ? `${p.subs.filter((s) => Number(s.eff != null ? s.eff : s.val) > 0).length}/${p.subs.length}종 · ${won(p.subs.reduce((a, s) => a + Number(s.eff != null ? s.eff : s.val), 0))}만원 / ${won(p.rec)}만원`
              : p.type === 'dxset' ? `${(p.subs || []).filter((s) => s.val > 0).length}/${(p.subs || []).length}단계 · 핵심 ${p.dx && p.dx.core ? (p.dx.core.val ? won(p.dx.core.val) : '0') : '0'}만원 / 권장 ${won(p.rec)}만원`
                : p.type === 'scale' ? (p.option ? p.option.label : '미보유')
                : (p.val ? '보유' : '없음')
        });
      });
    });
    return out;
  }

  function counts(parts, silson) {
    const c = { enough: 0, check: 0, short: 0, none: 0 };
    parts.forEach((p) => { c[p.level] += 1; });
    if (silson === 'none') c.none += 1; else c.enough += 1;
    c.total = c.enough + c.check + c.short + c.none;
    return c;
  }

  /* ---------- 가족력 ---------- */
  const FAMILY_KEYS = ['cancer', 'brain', 'heart', 'dementia'];
  const FAMILY_NOTE = {
    cancer: { title: '암 가족력', body: '부모·형제의 암 이력은 같은 연령대에서 발생 위험을 높게 보는 근거가 됩니다. 일반암·유사암 진단비를 기준선 위에 두고, 1회한이 아닌 재진단 담보까지 확인합니다.' },
    brain: { title: '뇌혈관 가족력', body: '고혈압·당뇨와 함께 뇌경색 위험을 올리는 요인입니다. 뇌출혈이 아니라 뇌혈관질환(I60~I69) 범위로 잡아야 실제 지급 구간이 넓어집니다.' },
    heart: { title: '심장 가족력', body: '협심증·심근경색 이력이 가족에 있으면 스텐트 시술 구간이 문제가 됩니다. 허혈성심장질환(I20~I25) 범위와 심혈관 수술비를 함께 봅니다.' },
    dementia: { title: '치매 가족력', body: '노후 간병의 가장 긴 구간입니다. 장기요양 1~5등급·인지지원 담보와 간병 일당을 함께 준비합니다.' }
  };

  function familyList(state) {
    return (state.family || []).filter((k) => FAMILY_KEYS.indexOf(k) >= 0);
  }

  function familyNotes(state) {
    return familyList(state).map((k) => ({ key: k, label: FAMILY_NOTE[k].title, body: FAMILY_NOTE[k].body }));
  }

  /* ---------- 고지의무 종합 판정 (v6.1 단일 엔진) ----------
     content.js의 DISCLOSURE_ITEMS 하나만 입력으로 받습니다.
     6단계 입력·도구 탭·PDF·요약이 모두 이 함수를 쓸니다.
     판정 규칙
       · 일반심사 3·1·5 : 3개월(진단·입원·수술·투약·상시복용) / 1년 재검사 / 5년(입원·수술·7일치료·30일투약·10대질병)
       · 간편 3·2·5   : 3개월(입원·수술·추가검사 소견) / 2년 입원·수술 / 5년 5대 중대질병
       · 간편 3·5·5   : 3개월(입원·수술) / 5년 입원·수술 / 5년 5대 중대질병
       · 초간편        : 3개월 입원·수술 필요소견 / 5년 암
     중요: 3·5·5의 5년 문항이 3·2·5의 2년 문항보다 넓습니다.
           2년 이내 입원·수술이면 3·2·5도 3·5·5도 막히고 초간편으로 내려갑니다.
           1년 재검사만 있으면 3·2·5는 통과합니다(더 비컵 3·5·5를 권하지 않습니다). */
  function normalizeDisc(d) {
    const out = {};
    const src = (d && typeof d === 'object') ? d : {};
    const alias = (typeof DISCLOSURE_ALIAS !== 'undefined') ? DISCLOSURE_ALIAS : {};
    Object.keys(src).forEach((k) => {
      if (!src[k]) return;
      out[alias[k] || k] = true;
    });
    return out;
  }

  function disclosureJudge(state) {
    const d = normalizeDisc(state && state.disc);
    const on = (k) => !!d[k];
    const labels = (keys) => keys.filter(on);
    const itemLabel = (k) => {
      if (typeof DISCLOSURE_ITEMS !== 'undefined') {
        const it = DISCLOSURE_ITEMS.find((x) => x.key === k);
        if (it) return `${it.period} ${it.label.split(' (')[0]}`;
      }
      const major = [].concat(
        typeof DISCLOSURE_MAJOR10 !== 'undefined' ? DISCLOSURE_MAJOR10 : [],
        typeof DISCLOSURE_MAJOR5 !== 'undefined' ? DISCLOSURE_MAJOR5 : []
      ).find((x) => x.key === k);
      return major ? `5년 10대질병 ${major.label}` : k;
    };

    const m3All = labels(['m3_dx', 'm3_in', 'm3_op', 'm3_med', 'm3_daily']);
    const m3Io = labels(['m3_in', 'm3_op']);
    const m3Simple = labels(['m3_in', 'm3_op', 'm3_dx']);
    const y1 = on('y1_test');
    const y2 = on('y2_inop');
    const y5Io = on('y5_inop');
    const y5Care = on('y5_care7');
    const y5Med = on('y5_med30');
    const majorAll = [].concat(
      typeof DISCLOSURE_MAJOR10 !== 'undefined' ? DISCLOSURE_MAJOR10 : [],
      typeof DISCLOSURE_MAJOR5 !== 'undefined' ? DISCLOSURE_MAJOR5 : []
    );
    const majorChecked = majorAll.filter((m) => on(m.key)).map((m) => m.label);
    const majorAny = on('y5_major') || majorChecked.length > 0;
    const m5Keys = ['y5m_cancer', 'y5m_cirr', 'y5m_ckd', 'y5m_park', 'y5m_als'];
    const major5 = on('y5_major') || m5Keys.some(on) || (on('y5m_leuk') && on('y5m_cancer'));

    const matrix = {
      general: !!(m3All.length || y1 || y5Io || y5Care || y5Med || majorAny),
      sim325: !!(m3Simple.length || y2 || major5),
      sim355: !!(m3Io.length || y5Io || major5),
      ultra: !!(m3Io.length || on('y5m_cancer'))
    };

    const reasons = [];
    if (m3All.length) reasons.push(`최근 3개월 — ${m3All.map(itemLabel).join(' · ')}`);
    if (y1) reasons.push('최근 1년 — 추가검사(재검사) 필요소견');
    if (y2) reasons.push('최근 2년 — 입원·수술');
    if (y5Io) reasons.push('최근 5년 — 입원·수술');
    if (y5Care) reasons.push('최근 5년 — 계속 7일 이상 치료');
    if (y5Med) reasons.push('최근 5년 — 계속 30일 이상 투약');
    if (majorAny) reasons.push(`최근 5년 — 10대 질병${majorChecked.length ? ` (${majorChecked.join('·')})` : ''}`);

    let code, label, tone, headline, advice;
    if (m3Io.length) {
      code = 'hold'; label = '3개월 경과 후 재검토'; tone = 'warn';
      headline = '3개월 문항은 일반·간편·초간편 모두 똑같이 묻습니다';
      advice = '치료·수술이 마무리된 날부터 3개월이 지난 뒤가 가장 넓은 선택지입니다. 그 전에는 인수 조건이 제한되거나 거절될 수 있어 청약 일정을 조정합니다.';
    } else if (m3All.length) {
      code = 'simple325'; label = '간편심사 3·2·5 검토 (3개월 진단·투약)'; tone = 'need';
      headline = '3개월 진단·투약은 일반심사 문항 — 간편심사는 이력을 묻지 않습니다';
      advice = '간편심사 3·2·5는 3개월 입원·수술만 묻기 때문에 지금 이력으로 통과할 수 있습니다. 보험료가 1.2~2배이고 가입금액·특약이 제한되므로, 3개월이 지나면 일반심사(표준체)를 다시 확인하는 것이 순서입니다.';
    } else if (y2) {
      code = 'review'; label = '3·2·5 불가 — 초간편·할증 인수'; tone = 'gap';
      headline = '2년 이내 입원·수술은 3·2·5도 3·5·5도 막힙니다';
      advice = '3·5·5(5년 문항)가 3·2·5(2년 문항)보다 넓기 때문에, 2년 이력이면 두 상품 모두 고지 대상입니다. 2년이 지나면 3·2·5가 열립니다. 그 전에는 초간편심사나 일반심사 할증 인수를 함께 놓고 비교합니다.';
    } else if (major5) {
      code = 'review'; label = '인수 심사 필요 — 간편 5년 중대질병'; tone = 'gap';
      headline = '5년 이내 중대질병은 모든 간편심사에서 고지 대상입니다';
      advice = '3·2·5와 3·5·5 모두 5년 문항에 들어갑니다. 일반심사 할증 인수나 상품별 인수 기준을 먼저 확인하고, 고지 후 부담보·할증 조건을 고객에게 서면으로 설명합니다.';
    } else if (y5Io) {
      code = 'simple325'; label = '간편심사 3·2·5 검토'; tone = 'need';
      headline = '5년 입원·수술은 3·5·5 문항에만 걸립니다';
      advice = '3·2·5의 5년 문항은 중대질병만입니다. 2년을 넘긴 입원·수술이면 3·2·5로 통과할 수 있고, 3·5·5는 이력 때문에 막힙니다. 둘을 같은 표에 놓고 보험료를 비교합니다.';
    } else if (majorAny) {
      code = 'simple325'; label = '간편심사 3·2·5 — 10대 질병은 일반심사 문항'; tone = 'info';
      headline = '5년 이내 10대 질병(고혈압·당뇨 등)은 일반심사 문항입니다';
      advice = '간편심사 3·2·5·3·5·5의 5년 문항은 5대 중대질병(암·간경화·투석 중 만성신장·파킨슨·루게릭)만 묻습니다. 그래서 고혈압·당뇨 이력은 간편심사에서 통과할 수 있습니다. 다만 일반심사에서는 고지 대상이므로 청약서에 사실대로 적고, 인수 조건(할증·부담보)을 서면으로 확인합니다.';
    } else if (y1 || y5Care || y5Med) {
      code = 'simple325'; label = '간편심사 3·2·5 — 일반심사 문항만 걸립니다'; tone = 'info';
      headline = '1년 재검사·5년 7일 치료·5년 30일 투약은 일반심사 문항입니다';
      advice = '간편심사 3·2·5·3·5·5는 이 세 문항을 묻지 않습니다. 가장 비컵 상품은 3·2·5이므로 3·5·5를 먼저 권하지 않습니다. 다만 보험료가 1.2~2배이므로 일반심사 재심사 가능성도함께 확인합니다.';
    } else {
      /* v7.5.2 — 인수 판정을 단정하지 않습니다. '고지 대상 없음'이 아니라 '입력 기준 특이 항목 없음'. */
      code = 'standard'; label = '특이 고지 항목 없음(입력 기준)'; tone = 'ok';
      headline = '입력한 항목 기준으로는 특이 고지 항목이 없습니다 — 실제 인수 여부는 보험사 심사·청약서 기준입니다';
      advice = '이 화면은 인수 여부를 판정하지 않습니다. 청약서 5문항(3개월 투약·상시복용, 5년 30일 투약, 10대 질병 포함)을 고객과 직접 대조한 뒤 서면으로 기재하고, 실제 인수 조건은 보험사 심사 결과로 확인하세요. 간편심사는 보험료가 1.2~2배입니다.';
    }
    const checked = reasons.length;
    return { code, label, tone, headline, advice, reasons, items: d, checked, matrix, majorChecked };
  }

  /* ---------- 보유 계약 집계 (납입상태·만기) ---------- */
  const MATURITY = ['80세', '90세', '100세', '종신'];
  function contractStats(contracts) {
    const list = contracts || [];
    const total = list.reduce((a, c) => a + Number(c.premium || 0), 0);
    const active = list.filter((c) => (c.pay || '납입중') === '납입중');
    const paidUp = list.filter((c) => c.pay === '납입완료');
    const activePremium = active.reduce((a, c) => a + Number(c.premium || 0), 0);
    const renewPremium = list.filter((c) => c.renew).reduce((a, c) => a + Number(c.premium || 0), 0);
    const maturity = {};
    list.forEach((c) => { const k = c.maturity || '미입력'; maturity[k] = (maturity[k] || 0) + 1; });
    const shortMaturity = list.filter((c) => c.maturity === '80세' || c.maturity === '90세');
    return {
      count: list.length, total, activePremium, renewPremium,
      activeCount: active.length, paidUpCount: paidUp.length,
      paidUpPremium: total - activePremium,
      maturity, shortMaturityCount: shortMaturity.length,
      renewShare: total ? Math.round((renewPremium / total) * 100) : 0
    };
  }

  /* ---------- 보장 구멍 · 보험료 다이어트 ---------- */
  function checkpoints(state, rows, totalSum, annual) {
    const cps = [];
    const cov = state.cov;
    /* v5.6 — 증권 직접 기재 담보를 반영한 실효 세부값 (비어 있으면 v5.5와 같은 값) */
    const treatGroup = (key) => {
      const partKey = key === 'cancer' ? 'treatment' : 'treat';
      const row = (rows || []).find((x) => x.item && x.item.key === key);
      const part = row && row.r.parts.find((pp) => pp.key === partKey);
      if (part && part.subs && part.subs.length) {
        return part.subs.map((s) => ({ key: s.key, label: s.label, eff: Number(s.eff != null ? s.eff : s.val) || 0 }));
      }
      const raw = groupObj(state, key, partKey) || {};
      const subs = key === 'cancer' ? TREAT_SUBS : NEURO_SUBS;
      return subs.map((s) => ({ key: s.key, label: s.label, eff: Number(raw[s.key] || 0) || 0 }));
    };
    const effOf = (list, k) => Number((list.find((s) => s.key === k) || {}).eff || 0);
    const effSum = (list) => list.reduce((a, s) => a + s.eff, 0);
    const effMissing = (list) => list.filter((s) => !(s.eff > 0)).map((s) => s.label);
    if (state.silson === 'none') {
      cps.push({ level: 'danger', title: '실손 공백', body: '입원·통원 기본부터 막혀 있습니다. 진단비보다 실손이 먼저입니다.' });
    } else if (state.silson === '1') {
      cps.push({ level: 'info', title: '실손 1세대 — 2026.11 두 갈래', body: '①선택형 할인 특약(전부 선택 시 40%대 할인) ②5세대 전환(3년간 50% 할인, 6개월 한시) 중 선택합니다. 단 2026.7부터 도수치료는 관리급여(본인부담 95%)로 바뀌어 예전처럼 전액 보장되지 않습니다.' });
    } else if (state.silson === '2') {
      const early = (state.silson2 || 'unknown') === 'early';
      const known = (state.silson2 || 'unknown') !== 'unknown';
      cps.push({ level: 'info', title: early ? '실손 2세대 초기(2013.3 이전) — 2026.11 대상' : known ? '실손 2세대 후기(2013.4~2017.3) — 2026.11 대상 아님' : '실손 2세대 — 가입 시기 확인 필요',
        body: '2026년 11월 할인 제도는 <b>2013.3 이전 가입 + 재가입 조건 없음</b>(약 1,600만~1,700만 명)만 대상입니다. 2013.4~2017.3 가입은 2세대지만 대상이 아닙니다. 증권 가입일을 먼저 확인하세요.' + (early ? ' 대상이면 선택형 할인(30%대)과 5세대 전환(3년 50%·6개월 한시)을 같은 표에 놓고 비교합니다.' : '') });
    } else if (state.silson === '3') {
      cps.push({ level: 'ok', title: '실손 3세대 — 유지 판단', body: '비급여 70%·자기부담 20~30%로 5세대보다 넓습니다. 5세대 전환 이득은 보험료 차이로만 판단하고, 비중증 제외 4항목(도수·체외충격파·비급여 주사·미등재 신의료기술)을 실제로 쓰는지 확인합니다.' });
    } else if (state.silson === '4') {
      cps.push({ level: 'warn', title: '실손 4세대 — 2026.7.1부터 5년 재가입 도래', body: '2021.7 가입자부터 재가입이 돌아옵니다. 재가입 시점에 5세대 보장으로 바뀌고 별도 심사는 없습니다. "4세대는 그대로 유지"가 아니라 "재가입할 때 보장이 바뀐다"는 점을 첫 질문으로 확인하세요.' });
    } else {
      cps.push({ level: 'ok', title: '실손 5세대 — 구조 확인', body: '중증(특약1)과 비중증(특약2)이 분리돼 있습니다. 특약2는 연 1,000만원·자기부담 50%이고, <b>도수치료·체외충격파·비급여 주사제(항암·항생·희귀 제외)·미등재 신의료기술은 보장 제외(0원)</b>입니다. MRI는 연 200만원·50%. 비중증이 줄어든 만큼 정액 수술비·비급여 수술비의 역할이 커집니다.' });
    }

    /* 암 */
    const cg = Number(cov.cancer.general || 0);
    const cTier = PRIORITY[0].tiers;
    if (cg <= 0) cps.push({ level: 'danger', title: '일반암 진단비 없음', body: `암 진단은 곧 소득 중단입니다. 최소 ${won(cTier.min)}만원, 권장 ${won(cTier.rec)}만원이 출발선입니다.` });
    else if (cg < cTier.min) cps.push({ level: 'warn', title: `일반암 ${won(cg)}만원 — 최소선 확인 권장`, body: `초기 치료비 부담 최소선은 ${won(cTier.min)}만원입니다. ${won(cTier.min - cg)}만원을 보완 후보로 두고 확인을 권장합니다.` });
    else if (cg < cTier.rec) cps.push({ level: 'info', title: `일반암 ${won(cg)}만원 — 권장선 확인 권장`, body: `권장 ${won(cTier.rec)}만원(초기 생활비+치료비 여유) 대비 ${won(cTier.rec - cg)}만원이 보완 후보입니다. 충분선은 ${won(cTier.enough)}만원입니다.` });
    if (Number(cov.cancer.similar || 0) <= 0) cps.push({ level: 'warn', title: '유사암 담보 없음', body: '갑상선암(C73)·기타피부암(C44)·제자리암(D00~D09)·경계성종양(D37~D48)은 일반암에서 빠져 별도 담보로 지급됩니다. 이 담보가 없으면 지급액이 0이거나 아주 작습니다.' });
    if (treatSum(state) <= 0 && effSum(treatGroup('cancer')) <= 0) cps.push({ level: 'warn', title: '암 주요치료비 5종 없음', body: '표적·면역항암·방사선·비급여 치료는 진단비와 별도 축입니다. 진단비만 있으면 장기 치료에서 공백이 생깁니다. 5종(암수술·항암약물·항암방사선·중환자실·비급여)을 각각 확인하세요.' });
    else {
      const ct5 = treatGroup('cancer');
      if (!(effOf(ct5, 'drug') > 0)) cps.push({ level: 'info', title: '항암약물치료비 없음', body: '표적·면역항암제는 1년에 수천만원이 나가는 구간입니다. 5종 중에서 가장 먼저 채워야 하는 칸입니다.' });
      const missing = effMissing(ct5);
      if (missing.length) cps.push({ level: 'info', title: `암 주요치료비 5종 중 ${missing.length}종 비어 있음`, body: `없는 항목: ${missing.join(' · ')}. 한 번에 다 채우지 말고 항암약물 → 비급여 → 수술 순으로 채웁니다.` });
    }
    if (!cov.cancer.recur) cps.push({ level: 'info', title: '재진단·전이암 보장 없음', body: '1회한 진단비는 한 번 지급되면 끝입니다. 재발·전이는 별도 담보가 있어야 다시 지급됩니다.' });

    /* 뇌 · 심장 */
    /* 뇌 · 심장 — v5.0 진단비 금액 기준 */
    const bdx = dxObj(state, 'brain'), hdx = dxObj(state, 'heart');
    const bCore = dxCoreVal(state, 'brain'), hCore = dxCoreVal(state, 'heart');
    const bNarrow = Number(bdx.stroke || 0) + Number(bdx.bleed || 0);
    const hNarrow = Number(hdx.ami || 0);
    if (bCore <= 0 && bNarrow > 0) {
      cps.push({ level: 'danger', title: '범위 공백 — 뇌혈관질환 진단비 0원', body: `뇌졸중 ${won(bdx.stroke)}만원 · 뇌출혈 ${won(bdx.bleed)}만원이 있어도 뇌혈관질환 금액이 0원입니다. 뇌경색(I63)은 뇌졸중 금액만 받고, 후유증(I69)·기타 뇌혈관질환(I67)은 한 푼도 나오지 않습니다. 권장은 뇌혈관질환 2,000만원입니다.` });
    } else if (bCore > 0 && bCore < 2000) {
      cps.push({ level: 'info', title: `뇌혈관질환 진단비 ${won(bCore)}만원 — 권장 2,000만원`, body: `최소선 1,000만원은 넘었습니다. 뇌경색 입원이 평균 62.7일·진료비 2,562만원인 구간이라 2,000만원을 기준선으로 봅니다.` });
    } else if (bCore <= 0 && bNarrow <= 0) {
      cps.push({ level: 'warn', title: '뇌 진단비 없음', body: '뇌출혈·뇌졸중·뇌혈관질환 진단비가 모두 0원입니다. 범위는 뇌혈관질환(I60~I69)부터 잡고 금액은 최소 1,000만원에서 시작합니다.' });
    }
    if (hCore <= 0 && hNarrow > 0) {
      cps.push({ level: 'danger', title: '범위 공백 — 협심증(I20) 미보장', body: `급성심근경색 ${won(hdx.ami)}만원은 있어도 허혈성심장질환 금액이 0원입니다. 협심증(I20)과 스텐트 시술이 가장 많은 구간이 비어 있고, 급성심근경색만 이 담보에서 지급됩니다. 권장은 허혈성심장질환 2,000만원입니다.` });
    } else if (hCore > 0 && hCore < 2000) {
      cps.push({ level: 'info', title: `허혈성심장질환 진단비 ${won(hCore)}만원 — 권장 2,000만원`, body: '협심증·스텐트 구간을 담보하는 핵심 칸입니다. 2,000만원을 기준선으로 보고 금액을 조정합니다.' });
    } else if (hCore <= 0 && hNarrow <= 0) {
      cps.push({ level: 'warn', title: '심장 진단비 없음', body: '급성심근경색·허혈성심장질환 진단비가 모두 0원입니다. 범위는 허혈성심장질환(I20~I25)부터 잡습니다.' });
    }

    [['brain', '뇌'], ['heart', '심장']].forEach(([key, name]) => {
      const tg = treatGroup(key);
      const n = effOf(tg, 'lysis'), s = effOf(tg, 'surgery'), icu = effOf(tg, 'icu');
      if (n <= 0) cps.push({ level: 'warn', title: `${name} 혈전용해제 치료비 없음`, body: `진단비는 1회성입니다. ${name === '뇌' ? '뇌경색(I63)' : '급성심근경색(I21)'} 치료의 첫 단계인 혈전용해제(tPA) 투여는 별도 담보입니다. 기계적 혈전제거술(카테터법)은 혈전용해치료에서 제외되므로 그 담보가 있는지도 함께 확인하세요.` });
      if (s <= 0) cps.push({ level: 'warn', title: `${name} 주요치료 수술비 없음`, body: `${name === '뇌' ? '개두술(관혈)·스텐트·색전술(비관혈)' : '관상동맥우회술(관혈)·스텐트(비관혈)'}은 약관상 "수술" 분류에 따라 지급이 갈립니다. 수술비 담보를 따로 확인하세요.` });
      if (icu <= 0) cps.push({ level: 'info', title: `${name} 중환자실 입원비 없음`, body: '중환자실은 하루 비용이 일반 병실의 몇 배입니다. 입원일당과 별도로 중환자실 담보가 있는지 확인합니다.' });
      const missingN = effMissing(tg);
      if (missingN.length && missingN.length < 3) cps.push({ level: 'info', title: `${name} 주요치료비 3종 중 ${missingN.length}종 비어 있음`, body: `없는 항목: ${missingN.join(' · ')}. 대부분 최초 1회한 또는 연 1회한이고, 계약일부터 1년 미만은 50%만 지급됩니다.` });
      if (n > 0 || s > 0) cps.push({ level: 'info', title: `${name} 치료비 — 지급 조건 확인`, body: '혈전용해제 치료비는 뇌경색(I63)·급성심근경색(I21) 진단이 전제이고, 기계적 혈전제거술은 별도 담보입니다. 연 1회한인지, 진단 후 10년 한도인지, 만기까지인지 증권 문구로 확인하세요.' });
    });

    /* 수술비 */
    const sg = cov.surgery;
    if (!(sg.disease > 0)) cps.push({ level: 'info', title: '질병수술비(일반·매회) 없음', body: '수술 1회당 정액으로 나오는 가장 기본 축입니다. 1~5종·N대와 별개 계약입니다.' });
    if (!(sg.disease15 > 0)) cps.push({ level: 'info', title: '질병 1~5종 수술비 없음', body: '1종(내시경·카테터 등 소액)부터 5종(개두·개흉·개복 등 대수술 고액)까지 침습도로 금액이 갈립니다. 회사별 분류표가 달라 같은 수술도 종수가 다릅니다.' });
    if (!(sg.diseaseNdae > 0)) cps.push({ level: 'info', title: '질병 N대 수술비 없음', body: '1~5종만 있으면 큰 수술에서 금액이 부족합니다. N대는 질환 묶음(21·22·30·33대 등)별 한도를 따로 둡니다. 회사별로 용종·체외충격파 포함 여부가 다릅니다.' });
    if (!(sg.diseaseNonPay > 0)) cps.push({ level: 'info', title: '비급여 질병 수술비 없음', body: '5세대 실손은 비중증 비급여 한도가 연 1,000만원·자기부담 50%입니다. 비급여 수술은 실손으로 다 메워지지 않아 정액 비급여 수술비가 보완합니다.' });
    if (!(sg.injury > 0) && !(sg.injury15 > 0)) cps.push({ level: 'warn', title: '상해 수술비 없음', body: '질병 수술비만 있으면 사고로 다쳐 수술해도 지급되지 않습니다. 일반 상해수술비와 상해 1~5종은 다른 축입니다.' });
    else if (!(sg.injury15 > 0)) cps.push({ level: 'info', title: '상해 1~5종 수술비 없음', body: '일반 상해수술비만 있으면 골절 수술 같은 중한 상해에서 금액이 얇습니다. 1~5종 축을 함께 봅니다.' });
    if (sg.disease15 > 0 || sg.diseaseNdae > 0) cps.push({ level: 'info', title: '수술비 — 1년 미만 50% 감액 확인', body: '수술비 담보는 계약일부터 1년 미만이면 50%만 지급되는 상품이 흔합니다. 가입 시점과 청구 시점을 함께 봐야 합니다.' });

    /* 간병비 */
    const cr = cov.care;
    if (!(cr.daily > 0) && !(cr.nDaily > 0)) cps.push({ level: 'warn', title: '간병비 담보 없음', body: '간병은 하루 10만~17만원, 한 달이면 300만~500만원이 듭니다. 진단비로 대체되지 않는 매일의 비용입니다.' });
    if (cr.daily > 0 && !(cr.nDaily > 0)) cps.push({ level: 'info', title: '요양병원 간병 일당 없음', body: '대부분 상품이 요양병원을 제외합니다. 요양병원은 통상 5~6만원대이고 별도 담보가 필요합니다. 요양병원 포함 여부를 증권에서 확인하세요.' });
    if (cr.basis === 'unknown') cps.push({ level: 'warn', title: '간병비 지급 기준 미확인', body: '2026년 7월부터 주요 손보사가 "하루 8만원 이상" 금액 기준을 "하루 8시간 이상" 시간 기준으로 전환했습니다. 8시간을 못 채우면 지급액이 깎이거나 지급되지 않습니다. 어떤 기준인지 증권으로 확인하세요.' });
    else if (cr.basis === 'money') cps.push({ level: 'info', title: '간병비 금액 기준 — 8시간 기준으로 전환되는 추세', body: '금액 기준은 7~8만원 이상 사용 시 지급입니다. 신규 가입이면 시간 기준 상품이 늘고 있어, 같은 가입금액이라도 실제 수령액이 달라집니다.' });
    if (cr.family === 'no') cps.push({ level: 'warn', title: '가족 간병 불인정', body: '가족이 간병하면 지급되지 않는 상품입니다. 실제 간병인 고용·업체 등록·결제 증빙이 필요합니다.' });
    else if (cr.family === 'conditional') cps.push({ level: 'info', title: '가족 간병 — 업체 등록·결제 조건', body: '가족 간병을 인정하려면 업체 등록과 결제, 간병일지가 서로 맞아야 합니다. 청구 때 사용계약서·영수증·근무일지를 요구받습니다. 현금으로 주고받으면 인정이 어렵습니다.' });
    if (!cr.nursing) cps.push({ level: 'info', title: '간호·간병통합서비스 미보장', body: '보호자 없는 병동은 별도 특약이 있어야 지급되는 경우가 많습니다. 간병인 사용일당과 다른 담보입니다.' });
    if (!cr.ltc) cps.push({ level: 'warn', title: '장기요양등급 보장 없음', body: '공식 통계상 장기요양 인정자의 87.4%가 3~5등급·인지지원입니다. 1~2등급만 대비하면 대부분의 구간이 비어 있습니다.' });

    /* v4: 가족력 · 고지 판정 · 계약 납입/만기 */
    familyNotes(state).forEach((f) => {
      if (f.key === 'cancer' && cov.cancer.general < (PRIORITY[0].rec[state.age] || 0)) cps.push({ level: 'warn', title: f.label, body: f.body });
      else if (f.key === 'brain' && bCore < 2000) cps.push({ level: 'warn', title: f.label, body: f.body });
      else if (f.key === 'heart' && hCore < 2000) cps.push({ level: 'warn', title: f.label, body: f.body });
      else if (f.key === 'dementia' && !cov.care.ltc) cps.push({ level: 'warn', title: f.label, body: f.body });
      else cps.push({ level: 'info', title: f.label, body: f.body });
    });
    const dj = disclosureJudge(state);
    if (dj.code !== 'standard') cps.push({ level: dj.code === 'review' ? 'danger' : 'info', title: `고지 판정 — ${dj.label}`, body: dj.advice });
    const cs = contractStats(state.contracts);
    if (cs.paidUpCount) cps.push({ level: 'info', title: `납입완료 계약 ${cs.paidUpCount}건`, body: '납입이 끝난 계약은 보험료 부담 없이 보장만 유지됩니다. 해지하지 말고 유지하면서, 아낀 보험료를 빈 칸으로 옮깁니다.' });
    if (cs.shortMaturityCount) cps.push({ level: 'warn', title: `만기 80·90세 계약 ${cs.shortMaturityCount}건`, body: '만기가 짧으면 노후에 보장이 먼저 끊깁니다. 만기 이후를 간병·요양 담보로 미리 설계합니다.' });
    if (cs.renewShare >= 60 && cs.count) cps.push({ level: 'warn', title: `갱신형 비중 ${cs.renewShare}%`, body: '보험료의 절반 이상이 갱신형이면 갱신 시점 인상 폭이 큽니다. 갱신 연령과 예상 보험료를 표로 확인합니다.' });

    if (state.flags.savings) cps.push({ level: 'info', title: '적립(저축)성 특약 확인', body: '보장 대비 저축 비중이 크면 같은 보험료로 보장을 더 넓힐 수 있습니다.' });
    if (state.flags.renew) cps.push({ level: 'warn', title: '갱신형 중심 구조', body: '갱신 시점에 보험료가 크게 오르고, 재가입 심사에서 가입이 막힐 수 있습니다. 갱신 연령과 예상 보험료를 표로 보여 주세요.' });
    if (state.flags.manyRiders) cps.push({ level: 'info', title: '특약 정리 여지', body: '중복·미사용 특약(예: 유사암 중복, 이미 소진된 1회한 담보)을 확인해 우선순위 보강에 배분합니다.' });
    if (Number(state.premium) >= 40) cps.push({ level: 'warn', title: `월 ${won(state.premium)}만원 — 구성 점검 우선`, body: '보험료 절대액이 큽니다. 해지가 아니라 배분 문제로 접근하세요.' });
    if (annual > 0 && totalSum / annual < 12) cps.push({ level: 'warn', title: '보험료 대비 진단비가 얇습니다', body: `연 보험료 ${won(annual)}만원에 주요 진단비 합계 ${won(totalSum)}만원입니다. 적립·중복을 덜어 진단비로 옮기는 재배치를 검토하세요.` });
    if (Number(state.age) >= 60 && (cr.daily || 0) < 10) cps.push({ level: 'danger', title: '60대 이상 — 간병이 최대 리스크', body: '이 연령대에서 실제로 돈이 새는 곳은 간병입니다. 장기요양등급과 간병 일당(요양병원 포함)을 함께 확인하세요.' });

    /* v6.1 — 과보장 점검 5종 · “팔지 않는 상담” */
    const avgFill = (rows || []).length ? (rows || []).reduce((a, x) => a + x.r.fill, 0) / rows.length : 0;
    if (rows && rows.length && avgFill >= ((typeof SELL_LESS !== 'undefined' ? SELL_LESS.threshold : 90) / 100)) {
      cps.push({ level: 'ok', title: (typeof SELL_LESS !== 'undefined' ? SELL_LESS.headline : '추가 가입 비권장'),
        body: (typeof SELL_LESS !== 'undefined' ? `${SELL_LESS.script} ${SELL_LESS.next.join(' ')}` : '5대 담보가 기준선을 넘었습니다. 추가 가입보다 갱신·만기·중복 점검이 남은 과제입니다.') });
    }
    const overHits = [];
    if (typeof OVER_COVERAGE !== 'undefined') {
      if (cg >= cTier.rec * 2) overHits.push(OVER_COVERAGE[0]);
      if (state.flags && state.flags.manyRiders) overHits.push(OVER_COVERAGE[1]);
      if (cs.shortMaturityCount) overHits.push(OVER_COVERAGE[2]);
      if (cs.renewShare >= 60 && cs.count) overHits.push(OVER_COVERAGE[3]);
      if (state.flags && state.flags.savings) overHits.push(OVER_COVERAGE[4]);
    }
    if (overHits.length) {
      cps.push({ level: 'warn', title: `과보장 점검 ${overHits.length}가지 — 해지가 아니라 배서`,
        body: overHits.map((o) => `· ${o.label} → ${o.action}`).join(' ') });
    }

    /* =========================================================
       v7.2 — 손해보험 약관·청구 실무 정밀화 4종 (한대리 10선)
       ========================================================= */
    /* ① 유사암 한도 — 일반암의 10~20% 분리 표기 */
    const similarVal = Number(cov.cancer.similar || 0);
    if (similarVal > 0 && cg > 0) {
      const sp = Math.round((similarVal / cg) * 100);
      if (sp > 20) cps.push({ level: 'info', title: `유사암 ${won(similarVal)}만원 — 일반암의 ${sp}%`, body: `갑상선암·제자리암·경계성종양은 보통 일반암의 10~20% 한도입니다. 지금은 ${sp}%로 한도보다 두껍게 잡혀 있어, 같은 보험료를 일반암·치료비로 옮길 여지가 있습니다. 약관의 유사암 지급 한도를 확인하세요.` });
      else if (sp < 10) cps.push({ level: 'warn', title: `유사암 ${won(similarVal)}만원 — 일반암의 ${sp}%`, body: `유사암(갑상선암 C73·기타피부암 C44·제자리암 D00~D09·경계성종양 D37~D48) 한도가 일반암의 10% 미만입니다. 일반암 금액이 커도 실제 유사암 지급액은 작을 수 있으니 별도 한도를 확인하세요.` });
      else cps.push({ level: 'ok', title: `유사암 한도 적정 — 일반암의 ${sp}%`, body: '유사암은 일반암의 10~20% 한도가 통상입니다. 별도 한도가 증권에 찍혀 있는지 마지막으로 확인하세요.' });
    } else if (similarVal <= 0) {
      cps.push({ level: 'info', title: '유사암 한도 0원 — 일반암과 분리 표기', body: '유사암 담보가 없으면 갑상선암·제자리암·경계성종양 진단 시 일반암 진단비가 지급되지 않습니다. 일반암의 10~20% 한도로 따로 가입돼 있는지 확인하세요.' });
    }

    /* ② 뇌·심장 관혈(개두·개흉) vs 비관혈(스텐트·색전술) 괴리 */
    [['brain', '뇌'], ['heart', '심장']].forEach(([key, name]) => {
      const sval = effOf(treatGroup(key), 'surgery');
      if (sval > 0) cps.push({ level: 'info', title: `${name} 수술비 — 관혈·비관혈 지급액 구분`, body: (typeof NEURO_SURGERY_GAP !== 'undefined' ? NEURO_SURGERY_GAP.body : '관혈(개두·개흉)과 비관혈(스텐트·색전술)의 지급액이 다릅니다.') + ` 현재 ${name} 수술비 ${won(sval)}만원이 잡혀 있습니다.` });
    });

    /* ③ 복용약 — 간편심사 3·2·5 / 3·5·5 분기 & 검진 경고 */
    const d = state.disc || {};
    if (d.m3_daily || d.m3_med || d.y5_med30) {
      cps.push({
        level: 'warn', title: '복용약 — 3·2·5 / 3·5·5 분기 확인',
        body: '고혈압·당뇨·고지혈증·항응고제 등 상시 복용약은 ① 3개월 투약·상시복용 문항(일반심사) ② 5년 30일 투약 문항(일반심사)에 걸립니다. 간편심사 3·2·5는 3개월 입원·수술만, 3·5·5는 3개월 입원·수술과 5년 입원·수술을 묻습니다. 복용 중이라는 이유만으로 간편심사가 자동 통과되지는 않으므로, 상품별 문항표로 확인한 뒤 고지하세요.'
      });
    }
    if (d.y1_test) {
      cps.push({
        level: 'warn', title: '검진 재검·추가검사 — 3개월 알릴 의무',
        body: '건강검진에서 재검·추가검사·추적관찰 소견을 받고 최근 3개월 이내 의사 소견(진단서·소견서·진료의뢰서)을 받았다면 3개월 문항의 고지 대상입니다. 결과만 기다리는 단계라면 청약 시점과 소견 수령 시점을 함께 확인하고, 추적관찰만으로 끝난 경우는 문항에서 제외됩니다.'
      });
    }

    /* ④ 직업급수 2·3급 · 이륜차(배달) */
    if (typeof BojangJobGrades !== 'undefined') {
      const ja = BojangJobGrades.alerts(state.job, state.jobTwoWheel || jobTwoWheel(state.jobNote));
      (ja || []).forEach((a) => cps.push({ level: a.level === 'gap' ? 'warn' : 'info', title: `직업급수 — ${a.title}`, body: a.body }));
    }

    /* ⑤ 간병 증빙 3종과 서류 발급처 */
    if (cr.daily > 0 || cr.nDaily > 0) {
      const docs = (typeof CARE_PROOF_DOCS !== 'undefined' ? CARE_PROOF_DOCS : []).map((x) => `${x.label}(${x.where})`).join(' · ');
      cps.push({ level: 'info', title: '간병일당 청구 증빙 3종', body: `간병일당은 ① 간병인 사업자등록번호 ② 계좌이체 내역 ③ 간병일지 세 가지가 서로 맞아야 지급됩니다. ${docs}. 현금 지급은 인정이 어렵습니다.` });
    }

    if (!cps.length) cps.push({ level: 'ok', title: '구조적 구멍 없음', body: '5대 담보와 실손 구성이 기준선을 넘습니다. 이제는 금액 조정과 갱신 대비가 남은 과제입니다.' });
    return cps;
  }

  function steps(state, rows) {
    const targets = rows.filter((x) => x.r.level !== 'ok').slice(0, 3);
    const targetText = targets.length
      ? targets.map((x) => `${x.item.name}(${Math.round(x.r.fill * 100)}%)`).join(' → ')
      : '없음 (금액 조정만)';
    return [
      { title: '유지 — 기존 핵심 사수', short: '유지', body: '지금 가진 암·뇌·심장 진단비 중 가장 두꺼운 담보는 해지하지 않습니다. 나이와 병력 때문에 같은 조건으로 다시 들 수 없습니다.' },
      { title: '조정 — 배서 다이어트', short: '조정', body: `적립(저축)성·중복·미사용 특약을 정리해 보험료를 확보합니다.${state.silson === '1' || state.silson === '2' ? ' 실손은 선택형 할인 특약과 5세대 전환을 같은 표에 놓고 비교하세요.' : ' 갱신형은 다음 갱신 시점의 예상 보험료까지 확인합니다.'}` },
      { title: '보완 — 우선순위 핀셋', short: '보완', body: `1순위부터 보완 후보만 채웁니다. 보강 대상: ${targetText}. 한 번에 다 하지 말고 1순위 한 칸씩, 예산 안에서 끝내세요.` }
    ];
  }

  /* ---------- 전체 모델 ---------- */
  function full(state) {
    const migration = normalizeState(state);
    const rows = PRIORITY.map((item) => {
      const r = evalItem(state, item);
      const gaps = [];
      r.parts.forEach((p) => {
        if (p.type === 'dxset') {
          const core = p.dx && p.dx.core;
          if (core && core.rec > 0 && core.val < core.rec) gaps.push({ label: core.label, val: core.val, rec: core.rec, need: core.rec - core.val, pct: Math.round(core.fill * 100), code: core.codes });
        } else if (p.type === 'amount' && p.rec > 0 && p.val < p.rec) {
          gaps.push({ label: p.label, val: p.val, rec: p.rec, need: p.rec - p.val, pct: Math.round(p.fill * 100) });
        } else if (p.type === 'group') {
          /* v6.1 — 직접 기재·공유 담보를 포함한 실포값 기준 부족분 */
          const g = gapOf(p);
          if (g.gap) gaps.push({ label: p.label, val: g.val, rec: g.rec, need: g.need, pct: g.pct, custom: p.customVal, cross: p.crossVal });
        }
      });
      const pct = Math.round(clamp(r.fill, 0, 1) * 100);
      return { item, r, pct, baseRec: r.baseRec, level: r.level, label: r.label, summary: summaryOf(state, item, r), gaps,
        standard: r.standard || null, tierLabel: (r.standard && r.standard.tierLabel) || '' };
    });
    const parts = partRows(state, rows);
    const sc = computeScore(state, rows);
    const sg = state.cov.surgery;
    /* v6.1 — 표시 가능한 담보 합계(직접 기재·공유 담보 포함)를 한 번만 계산합니다.
       “주요 진단비 합계”라는 이름으로 뇌졸중·뇌출혈·직접 기재·치료비를 빠짐없이 담고,
       라벨도 “진단비·치료비·수술비 합계”로 맞춥니다. */
    const partOf = (key, pk) => {
      const row = rows.find((x) => x.item.key === key);
      return row ? row.r.parts.find((p) => p.key === pk) : null;
    };
    const customDxSum = customAll(state).filter((x) => CUSTOM_DX_RE.test(x.name)).reduce((a, x) => a + Number(x.amount || 0), 0);
    const sums = {
      cancerDx: Number(state.cov.cancer.general || 0) + Number(state.cov.cancer.similar || 0),
      cancerTreat: effSum(partOf('cancer', 'treatment')),
      brainDx: dxTotal(state, 'brain'),
      heartDx: dxTotal(state, 'heart'),
      brainTreat: effSum(partOf('brain', 'treat')),
      heartTreat: effSum(partOf('heart', 'treat')),
      surgery: ['disease', 'disease15', 'diseaseNdae', 'diseaseNonPay', 'injury', 'injury15'].reduce((a, k) => a + Number(sg[k] || 0), 0),
      customDx: customDxSum
    };
    const totalSum = sums.cancerDx + sums.cancerTreat + sums.brainDx + sums.heartDx + sums.brainTreat + sums.heartTreat + sums.surgery + sums.customDx;
    const annual = Number(state.premium || 0) * 12;
    const cps = checkpoints(state, rows, totalSum, annual);
    const tierOf = (key) => {
      const st = (typeof ageStandard === 'function') ? ageStandard(key, state.age) : null;
      return st ? st.tiers : null;
    };
    const living = livingRef(state);
    const frame = coverageFrame();
    const unmatched = unmatchedRiders(state);
    const st = steps(state, rows);
    const needList = rows.filter((x) => x.r.level !== 'ok');
    /* “가장 비어 있는 축”(충족도 최저)과 “1순위”(우선순위 순서)를 분리해서 문장을 쓸니다 */
    const thinnest = rows.slice().sort((a, b) => a.r.fill - b.r.fill)[0] || null;
    const contractTotal = (state.contracts || []).reduce((a, c) => a + Number(c.premium || 0), 0);
    const cstats = contractStats(state.contracts);
    const family = familyList(state);
    const disc = disclosureJudge(state);
    const custom = customAll(state);
    const customByArea = {};
    CUSTOM_KEYS.forEach((k) => { customByArea[k] = customList(state, k); });
    const birth = normalizeBirth((state.client && state.client.birth) || '');
    const ageDay = nextAgeDay(birth);
    const cancerRow = rows.find((x) => x.item.key === 'cancer');
    const brainRow = rows.find((x) => x.item.key === 'brain');
    const heartRow = rows.find((x) => x.item.key === 'heart');
    const cancerTreatPart = cancerRow.r.parts.find((p) => p.key === 'treatment');
    const neuroOf = (row) => {
      const g = row.r.parts.find((p) => p.key === 'treat');
      const dd = row.r.parts.find((p) => p.key === 'dx');
      return {
        subs: g.subs || [], sum: effSum(g), sumRaw: g.val, cross: g.crossVal || 0, custom: g.customVal || 0,
        rec: g.rec, count: effCnt(g), missing: (g.subs || []).filter((s) => subEff(s) <= 0).map((s) => s.label),
        dx: dd ? {
          subs: dd.subs || [], core: dd.dx.core, gapWarn: dd.dx.gapWarn, scenarios: dd.dx.scenarios,
          total: dd.dx.total, coreVal: dd.dx.core ? dd.dx.core.val : 0, rec: dd.rec, fill: dd.fill, pct: Math.round(dd.fill * 100)
        } : null
      };
    };
    const result = {
      state, rows, parts, score: sc.score, grade: sc.grade, letter: gradeLetter(sc.score),
      weights: sc.w, penalty: sc.penalty,
      counts: counts(parts, state.silson),
      totalSum, sums, totalSumLabel: '진단비·치료비·수술비 합계', annual, premium: Number(state.premium || 0), ratio: annual > 0 ? totalSum / annual : 0,
      checkpoints: cps, steps: st, needList, first: needList[0] || null, thinnest,
      sellLess: rows.length ? (rows.reduce((a, x) => a + x.r.fill, 0) / rows.length) >= ((typeof SELL_LESS !== 'undefined' ? SELL_LESS.threshold : 90) / 100) : false,
      overCoverage: (typeof OVER_COVERAGE !== 'undefined' ? OVER_COVERAGE : []),
      contracts: state.contracts || [], contractTotal, contractStats: cstats,
      family, familyLabels: family.map((k) => FAMILY_NOTE[k].title), familyNotes: familyNotes(state),
      disclosure: disc, MATURITY,
      tiers: { cancer: tierOf('cancer') || PRIORITY[0].tiers, brain: tierOf('brain') || PRIORITY[1].tiers, heart: tierOf('heart') || PRIORITY[2].tiers, care: tierOf('care') || PRIORITY[4].tiers },
      ageTier: (typeof ageStandard === 'function' && ageStandard('cancer', state.age)) ? ageStandard('cancer', state.age) : null,
      living, frame: { count: frame.length, list: frame },
      unmatched,
      conclusion: null,
      brainTreat: { subs: (cancerTreatPart && cancerTreatPart.subs) || [], sum: effSum(cancerTreatPart), rec: (cancerTreatPart && cancerTreatPart.rec) || 0, count: effCnt(cancerTreatPart), missing: (cancerTreatPart ? (cancerTreatPart.subs || []).filter((s) => subEff(s) <= 0).map((s) => s.label) : treatMissing(state)), legacy: state.cov.cancer.treatmentLegacy || 0 },
      neuro: { brain: neuroOf(brainRow), heart: neuroOf(heartRow) },
      dx: {
        brain: { subs: DX_SUBS.brain, values: dxObj(state, 'brain'), core: dxCoreVal(state, 'brain'), total: dxTotal(state, 'brain'), scenarios: dxScenarios(state, 'brain') },
        heart: { subs: DX_SUBS.heart, values: dxObj(state, 'heart'), core: dxCoreVal(state, 'heart'), total: dxTotal(state, 'heart'), scenarios: dxScenarios(state, 'heart') }
      },
      migration,
      client: {
        name: (state.client && state.client.name) || '홍길동',
        consultant: (state.client && state.client.consultant) || '담당 컨설턴트',
        birth,
        insuranceAge: insuranceAge(birth),
        ageDay
      },
      /* v5.6 — 증권 담보 직접 기재 (통합형 · 개별형) */
      custom, customByArea,
      customTotal: custom.reduce((a, x) => a + Number(x.amount || 0), 0),
      customCount: custom.length,
      customKeys: CUSTOM_KEYS,
      dateLabel: (state.client && state.client.dateLabel) || ''
    };
    result.conclusion = conclusion(state, result);
    /* v7.5.3 — 1순위는 한 엔진에서만 나옵니다.
       1장 요약 PDF·10장 상세·고객용 30장 덱·설계사용 30장 플랜북이 서로 다른 1순위를 보이던 문제를 고칩니다.
       기준은 BojangPriority(터치 우선순위 엔진) 하나입니다 — 충족도·상담가중·시급·실효·난이도를 합친 점수 순서.
       · m.first     : 엔진 1순위 행(충족도 95% 이상 HOLD는 제외) — 예전엔 PRIORITY 배열 순서의 첫 미충족 항목이었습니다.
       · m.rowsPri   : 엔진 순서로 정렬한 행 목록(각 행에 priRank = 엔진 순위)
       · m.needList  : 엔진 순서로 정렬한 보완 후보(행 레벨 기준은 그대로 — 개수 표기가 바뀌지 않게)
       · m.steps     : 보완 단계의 대상 나열도 같은 순서 */
    (function unifyPriority() {
      const PE = root.BojangPriority;
      if (!PE || typeof PE.allocation !== 'function') return;
      let pri = null;
      try { pri = PE.allocation(result); } catch (e) { pri = null; }
      if (!pri || !pri.order || !pri.order.length) return;
      const byKey = {};
      rows.forEach((r) => { byKey[r.item.key] = r; });
      pri.order.forEach((e) => {
        const r = byKey[e.key];
        if (r) { r.priRank = e.order; r.pri = e; }
      });
      const ordered = pri.order.map((e) => byKey[e.key]).filter(Boolean);
      result.priority = pri;
      result.rowsPri = ordered;
      result.needList = ordered.filter((r) => r.r.level !== 'ok');
      result.first = (pri.first && byKey[pri.first.key]) || null;
      result.steps = steps(state, ordered);
      result.conclusion = conclusion(state, result);
    })();
    return result;
  }

  /* =========================================================
     v7.2 — 담보 틀 47~55칸 · 생활·실손 참고 축 · 미매칭 1탭 연결
     ========================================================= */
  function jobTwoWheel(text) {
    const J = root.BojangJobGrades;
    if (!J || !J.match) return false;
    const m = J.match(text);
    return !!(m && m.twoWheel);
  }

  /* 담보명 사전 조회 — 화면·가져오기·직접 기재가 같은 함수를 씁니다 */
  function riderMatch(name) {
    const D = root.BojangDambo;
    if (!D || !D.match) return null;
    return D.match(name);
  }

  /* 담보 틀 — 5대 담보 31칸 + 생활·실손 참고 19칸 = 50칸.
     그룹(치료비 5종·3종)은 세부 칸을 각각 셉니다. */
  function coverageFrame() {
    const out = [];
    PRIORITY.forEach((p) => {
      (p.parts || []).forEach((pt) => {
        if ((pt.type === 'group' || pt.type === 'dxset') && (pt.subs || []).length) {
          pt.subs.forEach((sb) => out.push({ axis: p.key, axisLabel: p.name, part: pt.key, sub: sb.key, label: sb.label, type: pt.type, reference: false }));
        } else {
          out.push({ axis: p.key, axisLabel: p.name, part: pt.key, sub: null, label: pt.label, type: pt.type, reference: false });
        }
      });
    });
    (typeof LIVING_ITEMS !== 'undefined' ? LIVING_ITEMS : []).forEach((l) => {
      out.push({ axis: 'living', axisLabel: '생활·실손', part: l.key, sub: l.key, label: l.label, type: l.type, reference: true });
    });
    return out;
  }
  function frameCount() { return coverageFrame().length; }

  /* 생활·실손 참고 축 — 점수·색 판정에 쓰지 않고 '빠진 생활 보장'만 보여 줍니다 */
  const LIVING_GROUPS = [
    { key: 'life', label: '사망·후유장해', items: ['deathInjury', 'deathDisease', 'disabilityInjury', 'disabilityDisease'] },
    { key: 'driver', label: '운전자', items: ['driverFine', 'driverLawyer', 'driverSupport', 'driverInjury'] },
    { key: 'daily', label: '배상·재산', items: ['liability', 'fire'] },
    { key: 'minor', label: '상해·질병 소액', items: ['fracture', 'burn', 'er', 'inpatientInjury', 'inpatientDisease'] },
    { key: 'silson', label: '실손·치아', items: ['silsonDeduct', 'silsonNonPay', 'toothCare', 'toothProsthetic'] }
  ];
  function livingRef(state) {
    const box = (state && state.cov && state.cov.living && typeof state.cov.living === 'object') ? state.cov.living : {};
    const items = (typeof LIVING_ITEMS !== 'undefined' ? LIVING_ITEMS : []).map((l) => {
      const raw = box[l.key];
      const on = l.type === 'bool' ? !!raw : Number(raw || 0) > 0;
      return { key: l.key, label: l.label, hint: l.hint, type: l.type, value: l.type === 'bool' ? !!raw : Number(raw || 0), on };
    });
    const byKey = items.reduce((a, x) => (a[x.key] = x, a), {});
    const groups = LIVING_GROUPS.map((g) => ({
      key: g.key, label: g.label,
      items: g.items.map((k) => byKey[k]).filter(Boolean),
      present: g.items.filter((k) => byKey[k] && byKey[k].on).length,
      total: g.items.length
    }));
    const present = items.filter((x) => x.on).length;
    return {
      items, groups, present, total: items.length,
      missing: items.filter((x) => !x.on).map((x) => x.label),
      note: '생활·실손은 참고 축입니다 — 점수와 색 판정에 넣지 않고, 빠진 생활 보장만 보여 줍니다.'
    };
  }

  /* 미매칭·오분류 특약 큐 — 1탭으로 축을 연결합니다 */
  function unmatchedRiders(state) {
    const out = [];
    CUSTOM_KEYS.forEach((key) => {
      customList(state, key).forEach((x) => {
        if (!x.name) return;
        const dm = riderMatch(x.name);
        const axis = x.linkAxis || (dm && dm.axis) || null;
        const sub = x.linkSub || (dm && dm.sub) || null;
        const shared = !!(dm && dm.shared) && (key === 'brain' || key === 'heart');
        if (!axis) out.push({ area: key, areaLabel: CUSTOM_AREA_LABEL[key], id: x.id, name: x.name, amount: x.amount, reason: 'unmatched', axis: null, sub: null });
        /* 사용자가 1탭으로 연결한 항목은 '다른 축'이어도 큐에서 뺍니다(연결 완료). */
        else if (axis !== key && !shared && !x.linkAxis) out.push({ area: key, areaLabel: CUSTOM_AREA_LABEL[key], id: x.id, name: x.name, amount: x.amount, reason: 'mismatch', axis, sub, axisLabel: (root.BojangDambo ? root.BojangDambo.axisLabel(axis) : axis) });
      });
    });
    return out;
  }
  /* 사용자가 1탭으로 연결 — 담보 영역과 무관하게 id 로 찾습니다 */
  function linkRider(state, id, axis, sub) {
    const AX = ['cancer', 'brain', 'heart', 'surgery', 'care', 'living'];
    if (AX.indexOf(axis) < 0) return false;
    let hit = null;
    CUSTOM_KEYS.forEach((key) => {
      const arr = (state && state.cov && state.cov.custom && state.cov.custom[key]) || [];
      arr.forEach((x) => { if (x && String(x.id) === String(id)) hit = x; });
    });
    if (!hit) return false;
    hit.linkAxis = axis;
    hit.linkSub = sub || null;
    return true;
  }
  function clearRiderLink(state, id) {
    let ok = false;
    CUSTOM_KEYS.forEach((key) => {
      const arr = (state && state.cov && state.cov.custom && state.cov.custom[key]) || [];
      arr.forEach((x) => { if (x && String(x.id) === String(id)) { delete x.linkAxis; delete x.linkSub; ok = true; } });
    });
    return ok;
  }

  /* 결과 화면 최상단 한 문장 결론 — 보완 후보 개수와 1순위를 함께
     v7.5.3 — 1순위는 m.first(우선순위 엔진)를 그대로 씁니다. */
  function conclusion(state, m) {
    const rows = (m && m.rows) || [];
    const need = (m && m.needList) ? m.needList : rows.filter((x) => x.r.level !== 'ok');
    const first = (m && m.first) || need[0] || null;
    const n = need.length;
    const score = m ? m.score : 0;
    let text;
    if (!rows.length) text = '보완 후보 담보 0개 — 5대 담보를 입력하면 결론을 계산합니다.';
    else if (n === 0) text = '보완 후보 담보 0개 — 5대 담보가 기준선을 충족합니다. 추가 가입보다 갱신·만기 점검을 권장합니다.';
    else text = `보완 후보 담보 ${n}개, 가장 시급한 것은 ${first.item.name}`;
    return { text, count: n, first: first ? first.item.name : null, score, stable: n === 0 };
  }

  /* ---------- 보완 시뮬레이션 (같은 보험료 재배치·추가 보완 점수 미리보기) ----------
     boosts: { cancer: 0~100, brain: 0~100, ... } 보완 정도(%) */
  function simulate(state, boosts) {
    const clone = JSON.parse(JSON.stringify({
      age: state.age, gender: state.gender, job: state.job, silson: state.silson, premium: state.premium,
      client: state.client, contracts: state.contracts, family: state.family, disc: state.disc,
      cov: state.cov, flags: state.flags
    }));
    PRIORITY.forEach((p) => {
      const b = (boosts && boosts[p.key]) || 0;
      if (!b) return;
      const c = clone.cov[p.key] || (clone.cov[p.key] = {});
      const f = b / 100;
      p.parts.forEach((pt) => {
        if (pt.type === 'amount') {
          const rec = Math.round((p.rec[state.age] || 0) * pt.factor);
          c[pt.key] = Math.max(Number(c[pt.key] || 0), Math.round(rec * f));
        } else if (pt.type === 'bool') {
          if (b >= 60) c[pt.key] = true;
        } else if (pt.type === 'group') {
          if (!c[pt.key] || typeof c[pt.key] !== 'object') c[pt.key] = {};
          const brec = p.rec[state.age] || 0;
          (pt.subs || []).forEach((sp) => {
            const rec = subRec(brec, sp, pt);
            c[pt.key][sp.key] = Math.max(Number(c[pt.key][sp.key] || 0), Math.round(rec * f));
          });
        } else if (pt.type === 'dxset') {
          if (!c[pt.key] || typeof c[pt.key] !== 'object') c[pt.key] = {};
          (pt.subs || []).forEach((sp) => {
            const rec = Number(sp.rec) || Math.round((p.rec[state.age] || 0) * (sp.factor || 1));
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
    return full(clone);
  }


  /* =========================================================
     v5.7 — 갱신형 vs 비갱신형 20년 보험료 추이 (예시 시뮬레이션)
     고객이 지금 내는 월 보험료(P)를 기준으로 두 구조의 20년 곡선을 그립니다.
       · 비갱신형: 가입 시 비싸지만 만기까지 일정 — P × 1.22 고정
       · 갱신형  : 가입 시 저렴(P × 0.55)하고, 매년 나이 인상(연 6%) +
                   5년 주기 갱신 인상(×1.20)이 겹칩니다.
     실제 갱신 보험료는 상품·나이·인수 결과에 따라 다르므로, 화면·PDF에는
     항상 '예시 시뮬레이션 · 증권 갱신 보험료 표로 확인' 각주를 함께 표시합니다.
     ========================================================= */
  const RENEW_TREND = { years: 20, start: 0.55, annual: 1.06, step: 1.20, stepYears: 5, level: 1.22 };
  function renewTrend(state) {
    const st = state || {};
    const input = Number(st.premium || 0) || 0;
    const base = input > 0 ? input : 25;
    const startAge = insuranceAge(st.client && st.client.birth) || (Number(st.age) || 40);
    const years = [], renew = [], level = [];
    for (let t = 0; t <= RENEW_TREND.years; t += 1) {
      const steps = Math.floor(t / RENEW_TREND.stepYears);
      const r = base * RENEW_TREND.start * Math.pow(RENEW_TREND.annual, t) * Math.pow(RENEW_TREND.step, steps);
      years.push(t);
      renew.push(Math.round(r * 10) / 10);
      level.push(Math.round(base * RENEW_TREND.level * 10) / 10);
    }
    /* 두 곡선이 교차하는 해 — 선형 보간 */
    let crossYear = null;
    for (let t = 1; t < renew.length; t += 1) {
      const d0 = renew[t - 1] - level[t - 1], d1 = renew[t] - level[t];
      if (d0 <= 0 && d1 >= 0) {
        crossYear = Math.round((t - 1 + (Math.abs(d0) / (Math.abs(d0) + Math.abs(d1) || 1))) * 10) / 10;
        break;
      }
      if (d0 >= 0) { crossYear = 0; break; }
    }
    const last = renew[renew.length - 1], lv = level[level.length - 1];
    return {
      base, assumed: input <= 0, startAge, endAge: startAge + RENEW_TREND.years,
      years, renew, level, crossYear,
      crossAge: crossYear == null ? null : Math.round(startAge + crossYear),
      at20: { renew: last, level: lv, diff: Math.round((last - lv) * 10) / 10, pct: lv > 0 ? Math.round(((last - lv) / lv) * 100) : 0 },
      ticks: [0, 5, 10, 15, 20],
      max: Math.max.apply(null, renew.concat(level))
    };
  }

  /* =========================================================
     v6.1 — 1회한 vs 연 1회한(최대 10년) 수령액 타임라인
     같은 가입금액이라도 지급 횟수가 다르면 10년 누적이 3~10배 차이납니다.
     · 1회한        : 최초 1회만 지급
     · 연 1회한     : 매년 1회, 최대 10년
     · 재진단(3년)  : 3년 주기 재진단 지급(상품별)
     금액은 state의 일반암 진단비를 기본으로 쓰고, 없으면 5,000만원 예시입니다.
     ========================================================= */
  function oneTimeTimeline(state, opts) {
    opts = opts || {};
    const st = state || {};
    const amt = Number(opts.amount) || Number((st.cov && st.cov.cancer && st.cov.cancer.general) || 0) || 5000;
    const years = Number(opts.years) || 10;
    const rows = [];
    let onceCum = 0, annualCum = 0, rejoinCum = 0;
    for (let y = 1; y <= years; y += 1) {
      const once = y === 1 ? amt : 0;
      const annual = amt;
      const rejoin = (y - 1) % 3 === 0 ? amt : 0;
      onceCum += once; annualCum += annual; rejoinCum += rejoin;
      rows.push({ year: y, once, annual, rejoin, onceCum, annualCum, rejoinCum });
    }
    return {
      amount: amt, years, rows,
      totals: { once: onceCum, annual: annualCum, rejoin: rejoinCum },
      ratio: onceCum ? Math.round((annualCum / onceCum) * 10) / 10 : 0,
      rejoinRatio: onceCum ? Math.round((rejoinCum / onceCum) * 10) / 10 : 0,
      assumed: !(st.cov && st.cov.cancer && st.cov.cancer.general > 0)
    };
  }

  /* =========================================================
     v6.1 — 5세대 vs 1~4세대 실손 비급여 자기부담 시뮬레이터
     입력: 도수 횟수·단가, 비급여 주사 횟수·단가, MRI 횟수·단가 (단가 만원)
     1~4세대: 비급여 70~80% 보장(자기부담 20%) 가정
     5세대   : 도수·체외충격파·비급여 주사·미등재 신의료기술 = 보장 제외(0원)
               MRI 등 일반 비중증 = 연 1,000만원 한도·자기부담 50%(MRI 연 200만 한도)
     ========================================================= */
  function silsonCompare(input) {
    const i = input || {};
    const n = (v) => Math.max(0, Number(v) || 0);
    const dose = n(i.dose), dosePrice = n(i.dosePrice) || 15;
    const shot = n(i.shot), shotPrice = n(i.shotPrice) || 20;
    const mri = n(i.mri), mriPrice = n(i.mriPrice) || 60;
    const doseCost = dose * dosePrice, shotCost = shot * shotPrice, mriCost = mri * mriPrice;
    const total = doseCost + shotCost + mriCost;
    const oldSelf = Math.round(total * 0.2);
    const mriCap = Math.min(mriCost, 200);
    const fiveMriPaid = Math.round(mriCap * 0.5);
    const fiveSelf = Math.round((doseCost + shotCost) + (mriCost - fiveMriPaid));
    return {
      input: { dose, dosePrice, shot, shotPrice, mri, mriPrice },
      cost: { dose: doseCost, shot: shotCost, mri: mriCost, total },
      old: { paid: total - oldSelf, self: oldSelf },
      five: { paid: total - fiveSelf, self: fiveSelf, excluded: doseCost + shotCost },
      gap: Math.max(0, fiveSelf - oldSelf),
      basis: '연간 기준·만원 · 1~4세대 비급여 80% 보장 가정 · 5세대 MRI 한도 200만'
    };
  }

  function oneLine(state, m) {
    if (!m.needList.length) return '5대 담보가 기준선을 넘었습니다. 금액 조정과 갱신 대비가 남은 과제입니다.';
    const x = m.needList[0];
    return `${x.item.name} ${x.pct}% — ${x.label}. ${x.gaps.length ? `${x.gaps[0].label} ${won(x.gaps[0].need)}만원이 보완 후보입니다 — 확인을 권장합니다.` : '세부 담보 점검을 권장합니다.'}`;
  }

  root.BojangModel = {
    won, clamp, evalItem, summaryOf, weights, computeScore, gradeLetter,
    clampAmounts,
    parseDate, insuranceAge, nextAgeDay, ageBandFromBirth, normalizeBirth, josa,
    partRows, counts, checkpoints, steps, full, oneLine, LEVEL_LABEL,
    FAMILY_KEYS, FAMILY_NOTE, familyList, familyNotes, disclosureJudge, contractStats, MATURITY,
    TREAT_SUBS, NEURO_SUBS, TREAT_MIN, TREAT_MAX, NEURO_MIN, NEURO_MAX,
    treatRec, treatRecs, subRec, emptyTreat, emptyNeuro, treatObj, treatSum, treatCount, treatMissing,
    neuroSum, neuroCount, neuroMissing, groupObj, groupSum, normalizeState, normalizeCov, stageOf, partLevel,
    dxObj, dxTotal, dxCoreVal, dxScenarios, dxShort, DX_SUBS, DX_MAX, simulate,
    CUSTOM_KEYS, CUSTOM_AREA_LABEL, CUSTOM_MODE_LABEL, CUSTOM_MAP,
    customList, customTotal, customAll, customCredits, sanitizeCustom,
    /* v7.4 — 1~5종 종별 · 뇌·심장 주요치료비 */
    TIER5_FIELDS, tier5Obj, tier5Filled, tier5Range, tier5Detail, tier5Short, syncTier5,
    mainOf, mainSharedOf, mainCredit,
    effSum, fillSum, effCnt, subEff, subOwn, gapOf, primaryEmpty,
    oneTimeTimeline, silsonCompare, normalizeDisc,
    renewTrend, RENEW_TREND,
    jobTwoWheel, riderMatch, coverageFrame, frameCount, livingRef, unmatchedRiders, linkRider, clearRiderLink, conclusion, LIVING_GROUPS
  };
})(typeof window !== 'undefined' ? window : globalThis);
