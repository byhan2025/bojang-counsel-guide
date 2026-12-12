#!/usr/bin/env python3
"""보장분석 상담 가이드 v7.5.4 — 4라운드 잔여 4건(3중 교차검증 P2/P3) 검증

실행: python3 tests/test_v7_5_4.py
환경: BOJANG_SHOTS (스크린샷·PDF 경로)

검증 항목 (한대리 4라운드 실측 지적 · 목표 98점 돌파용 최소 수정 4건)
  A. 인쇄(print) 고대비 — 흰 종이에 옅은 글자가 찍히던 회귀(1.4:1) 해소, 텍스트 대비 4.5:1 이상
  B. `.no-print` 규칙 — 인쇄에서 컨트롤 숨김(화면에서는 그대로 보임)
  C. "보완 후보" 범위 병기 — 1차(첫 공백)와 축 전체 합을 함께 표기, 열 이름도 명시
  D. 고객 화면 첫 진입 가림 모드 제안 — 기본 OFF·1회 닫기·켜면 즉시 적용(모달 없이)
  E. 조사(josa) — 뇌은·간병비은·수술비은 → 뇌는·간병비는·수술비는
  F. 30장 p03 각주·꼬리말 겹침 0 — 프로파일 A·B·고보장 H 모두
  G. 버전 v7.5.4 일원화(version·title·meta·배지·manifest·sw·단일 HTML) + eyebrow 정적 버전 제거
"""
import base64
import json
import os
import re
import subprocess
import sys

for _libs in ("/workspace/tmp/chrome-root/usr/lib/x86_64-linux-gnu", "/workspace/tmp/libs/usr/lib/x86_64-linux-gnu",
              "/workspace/.pwlibs/root/usr/lib/x86_64-linux-gnu"):
    if os.path.isdir(_libs):
        os.environ.setdefault("LD_LIBRARY_PATH", _libs)
        break

from playwright.sync_api import sync_playwright
import pymupdf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("BOJANG_SHOTS") or "/workspace/reports/bojang-guide/v7.5.4"
os.makedirs(SHOTS, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_v7_5 import start_server, PROFILE_A, PROFILE_B  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" · " + str(detail)) if detail != "" else ""))
    return ok


# 고보장(충족도 높은) 프로파일 — 모든 축을 기준선 위로 올린 경우
PROFILE_H = """
() => {
  const S = BojangApp.state;
  Object.assign(S, JSON.parse(JSON.stringify(window.__base)));
  S.client = { name:'이철수', birth:'1975-05-20', consultant:'김한기', dateLabel:'2026년 12월 12일' };
  S.age='50'; S.gender='남'; S.job='1'; S.silson='5'; S.premium=55;
  S.cov.cancer.general = 20000; S.cov.cancer.similar = 3000; S.cov.cancer.recur = true;
  S.cov.cancer.treatment = { surgery: 4000, drug: 3000, radio: 2000, icu: 1500, extra: 1500 };
  S.cov.brain.dx = { vascular: 6000, stroke: 6000, bleed: 6000 };
  S.cov.heart.dx = { ischemic: 6000, ami: 6000 };
  S.cov.brain.main = 5000; S.cov.brain.mainShared = true;
  S.cov.surgery.disease = 300; S.cov.surgery.diseaseNdae = 500; S.cov.surgery.diseaseNonPay = 300;
  S.cov.surgery.disease15Tiers = { '1': 500, '2': 500, '3': 500, '4': 500, '5': 500 };
  S.cov.surgery.injury = 300; S.cov.surgery.injury15Tiers = { '1': 500, '2': 500, '3': 500, '4': 500, '5': 500 };
  S.cov.care.daily = 80; S.cov.care.nursing = true; S.cov.care.ltc = true;
  S.flags = { savings: true, renew: false, manyRiders: false };
  S.disc = { hospitalization: true };
  S.contracts = [
    {insurer:'A생명', product:'종합건강보장 (비갱신)', premium:30, renew:false},
    {insurer:'B손해보험', product:'간병·요양보험', premium:15, renew:false},
    {insurer:'C손해보험', product:'실손의료비 5세대', premium:10, renew:true}
  ];
  BojangApp.analyze();
  return 1;
}
"""

BUILD = """async (kind) => { const b = await BojangApp.buildPdfBlob(kind);
  const buf = await b.blob.arrayBuffer(); const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return { b64: btoa(s), pages: b.pages, overflow: b.overflow, size: buf.byteLength }; }"""

# 인쇄 매체에서 \"배경 위 글자 대비\"를 계산해 4.5:1 미만을 모읍니다
CONTRAST_AUDIT = """() => {
  const lum = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c || ''); if (!m) return null;
    const p = m[1].split(',').map(Number); if (p.length > 3 && p[3] === 0) return null;
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); };
  const ratio = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05); };
  const out = [];
  for (const el of document.querySelectorAll('body, body *')) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!ownText) continue;
    const fg = lum(cs.color);
    if (fg == null) continue;
    let node = el, bg = null;
    while (node && node !== document.documentElement) {
      const b = lum(getComputedStyle(node).backgroundColor);
      if (b != null) { bg = b; break; }
      node = node.parentElement;
    }
    if (bg == null) bg = 1;
    const r = ratio(fg, bg);
    if (r < 4.5) out.push({ el: el.tagName + '.' + String(el.className || '').slice(0, 20), color: cs.color, r: Math.round(r * 100) / 100 });
  }
  return out.slice(0, 12);
}"""

FOOTER_TOP = 813.0     # 꼬리말 글자(813.9pt 베이스라인 → bbox 814.5) 위 여유를 둔 경계
WATERMARK_TOP = 829.0  # 꼬리말 AI 면책(823.4~829.1) 아래 샘플 표식


def page_lines(doc, idx):
    out = []
    for blk in doc[idx].get_text("dict")["blocks"]:
        if blk.get("type") != 0:
            continue
        for ln in blk["lines"]:
            out.append((ln["bbox"][1], ln["bbox"][3], "".join(sp["text"] for sp in ln["spans"])))
    return out


def is_footer(t):
    return ("상담 플랜" in t and "설계사용" in t) or re.match(r"^\d\d\s*/\s*30$", t.strip()) is not None \
        or t.strip() in ("보장분석 라이프 리포", "보장분석 라이프 리포트")


def main():
    errors = []
    httpd, base = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            ctx = browser.new_context(viewport={"width": 1280, "height": 1000}, locale="ko-KR")
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append("console:" + m.text) if m.type == "error" else None)
            pg.goto(base + "/", wait_until="networkidle")
            pg.evaluate("() => { window.__base = JSON.parse(JSON.stringify(BojangApp.state)); }")

            VER = re.search(r"const APP_VERSION = '(v[\d.]+)'", open(os.path.join(ROOT, "version.js"), encoding="utf-8").read()).group(1)

            # ---------- A. 인쇄 고대비 ----------
            pg.evaluate(PROFILE_A)
            pg.emulate_media(media="print")
            colors = pg.evaluate("""() => {
              const g = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).color : null; };
              return { body: getComputedStyle(document.body).color, bg: getComputedStyle(document.body).backgroundColor,
                       h2: g('.prow-name strong') || g('h2'), foot: g('.app-foot') };
            }""")
            check("A. 인쇄 body 글자색 = rgb(17, 24, 39) (다크테마 잔존 없음)", colors["body"] == "rgb(17, 24, 39)", colors["body"])
            check("A. 인쇄 body 배경 = 흰색", colors["bg"] == "rgb(255, 255, 255)", colors["bg"])
            low = pg.evaluate(CONTRAST_AUDIT)
            check("A. 인쇄 화면 전체 텍스트 대비 4.5:1 이상", not low, low)

            pg.evaluate("() => { BojangDeck.show(BojangApp.state); }")
            pg.wait_for_timeout(300)
            deck_low = []
            for no in (1, 3, 12, 30):
                pg.evaluate("(n) => BojangDeck.goTo(n)", no)
                pg.wait_for_timeout(200)
                deck_low += [(no, x) for x in pg.evaluate(CONTRAST_AUDIT)]
            check("A. 덱 슬라이드(1·3·12·30) 인쇄 대비 4.5:1 이상", not deck_low, deck_low[:6])
            pg.emulate_media(media="screen")
            pg.evaluate("() => BojangDeck.hide()")

            # ---------- B. .no-print ----------
            css = open(os.path.join(ROOT, "styles.css"), encoding="utf-8").read()
            check("B. styles.css에 .no-print 규칙(인쇄 숨김)", re.search(r"\.no-print\{display:none !important;", css) is not None, "")
            pg.emulate_media(media="print")
            hidden = pg.evaluate("""() => {
              const sels = ['#wizard', '.view-homebar', '#pdf-panel', '#save-bar', '#next-action', '#memo-fill'];
              return sels.map((s) => { const el = document.querySelector(s); return [s, el ? getComputedStyle(el).display : 'none']; });
            }""")
            check("B. 인쇄에서 입력·버튼 컨트롤 숨김", all(v == "none" for _, v in hidden), hidden)
            pg.emulate_media(media="screen")
            shown = pg.evaluate("""() => { const el = document.querySelector('.view-homebar'); return el ? getComputedStyle(el).display : 'none'; }""")
            check("B. 화면(screen)에서는 숨기지 않음", shown != "none", shown)

            # ---------- C. \"보완 후보\" 범위 병기 ----------
            summ = pg.evaluate(BUILD, "summary")
            open(os.path.join(SHOTS, "summary-A.pdf"), "wb").write(base64.b64decode(summ["b64"]))
            sdoc = pymupdf.open(os.path.join(SHOTS, "summary-A.pdf"))
            s1 = sdoc[0].get_text().replace("\n", " ")
            m_scope = re.search(r"1차 보완 ([\d,]+)만원", s1)
            m_axis = re.search(r"축 전체 ([\d,]+)만원", s1)
            check("C. 1장 PDF에 '1차 보완 X만원'과 '축 전체 Y만원' 병기", bool(m_scope and m_axis), (m_scope.group(0) if m_scope else None, m_axis.group(0) if m_axis else None))
            check("C. 1장 PDF 열 이름 '보완 후보(축 전체)'", "보완 후보(축 전체)" in s1, "")
            if m_scope and m_axis:
                check("C. 1차 ≤ 축 전체 (범위 관계 맞음)",
                      float(m_scope.group(1).replace(",", "")) <= float(m_axis.group(1).replace(",", "")),
                      (m_scope.group(1), m_axis.group(1)))

            adv = pg.evaluate(BUILD, "advisor")
            adv_path = os.path.join(SHOTS, "advisor-A.pdf")
            open(adv_path, "wb").write(base64.b64decode(adv["b64"]))
            adoc = pymupdf.open(adv_path)
            p3 = adoc[2].get_text().replace("\n", " ")
            check("C. 30장 p03에 '축 전체' 병기", "축 전체" in p3, p3[:80])
            deck3 = pg.evaluate("""() => { BojangDeck.show(BojangApp.state);
              const el = document.querySelector('#deck .slide[data-no="3"] .first-call');
              return el ? el.innerText.replace(/\\s+/g, ' ').trim() : ''; }""")
            check("C. 덱 3번 1순위 카드에 '1차 보완 …(축 전체 …)'",
                  bool(re.search(r"1차 보완 [\d,]+만원", deck3)) and "축 전체" in deck3, deck3[:80])

            # ---------- D. 가림 모드 제안 ----------
            pg.evaluate("() => BojangDeck.hide()")
            pg.evaluate("""() => { try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {}
              BojangSmartKey.privacy.apply(false); }""")
            st = pg.evaluate("""() => { BojangDeck.show(BojangApp.state);
              const el = document.querySelector('#deck-privacy-hint');
              const r = el.getBoundingClientRect();
              return { hidden: el.hidden, w: r.width, h: r.height, privacy: BojangSmartKey.privacy.enabled() }; }""")
            check("D. 가림 OFF 상태에서 덱 첫 진입 — 제안 배너 노출", (not st["hidden"]) and st["w"] > 0 and st["h"] > 0 and not st["privacy"], st)
            pg.evaluate("() => document.querySelector('#deck-privacy-no').click()")
            pg.wait_for_timeout(100)
            closed = pg.evaluate("""() => ({ hidden: document.querySelector('#deck-privacy-hint').hidden,
              flag: (() => { try { return localStorage.getItem('bojang.privacyHint.v1'); } catch (e) { return null; } })() })""")
            check("D. '닫기' 1회로 사라지고 다시 뜨지 않음", closed["hidden"] and closed["flag"] == "1", closed)
            again = pg.evaluate("""() => { BojangDeck.hide(); BojangDeck.show(BojangApp.state);
              return document.querySelector('#deck-privacy-hint').hidden; }""")
            check("D. 재진입해도 다시 뜨지 않음", again is True, again)

            on = pg.evaluate("""() => { try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {}
              BojangDeck.hide(); BojangDeck.show(BojangApp.state);
              const shown = !document.querySelector('#deck-privacy-hint').hidden;
              document.querySelector('#deck-privacy-yes').click();
              return new Promise((res) => setTimeout(() => res({
                shown, hidden: document.querySelector('#deck-privacy-hint').hidden,
                privacy: BojangSmartKey.privacy.enabled(),
                modal: !document.querySelector('#ask-modal').hidden }), 300)); }""")
            check("D. '켜기' → 가림 모드 즉시 적용·배너 종료(확인 모달 재요구 없음)",
                  on["shown"] and on["hidden"] and on["privacy"] and not on["modal"], on)
            pg.screenshot(path=os.path.join(SHOTS, "deck-privacy-hint.png"))
            pg.evaluate("""() => { BojangDeck.hide(); BojangSmartKey.privacy.apply(false);
              try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {} }""")

            # ---------- E. 조사(josa) ----------
            pdf_all = " ".join(pg.get_text() if False else adoc[i].get_text() for i in range(len(adoc))).replace("\n", " ")
            bad = [w for w in ("뇌은", "간병비은", "수술비은", "암은은") if w in pdf_all]
            check("E. 30장 PDF에 '뇌은·간병비은·수술비은' 없음", not bad, bad)
            good = [w for w in ("뇌는", "간병비는", "수술비는") if w in pdf_all]
            check("E. 30장 PDF에 올바른 조사(뇌는·간병비는·수술비는) 노출", len(good) >= 2, good)
            src_report = open(os.path.join(ROOT, "report.js"), encoding="utf-8").read()
            check("E. report.js에 `${e.name}은/는` 직접 결합 없음", not re.search(r"\$\{e\.name\}[은는이가을를]", src_report), "")

            # ---------- F. p03 각주·꼬리말 겹침 0 ----------
            for tag, js in (("A", PROFILE_A), ("B", PROFILE_B), ("H", PROFILE_H)):
                pg.evaluate(js)
                out = pg.evaluate(BUILD, "advisor")
                path = os.path.join(SHOTS, "advisor-%s.pdf" % tag)
                open(path, "wb").write(base64.b64decode(out["b64"]))
                doc = pymupdf.open(path)
                lines = page_lines(doc, 2)
                body = [(y0, y1, t) for (y0, y1, t) in lines if not is_footer(t) and "본 자료는 상담 이해를" not in t and "샘플 데이터(가상)" not in t]
                lowest = max((y1 for _, y1, _ in body), default=0)
                # 본문·각주가 꼬리말 구역(813pt)이나 꼬리말 면책대(823~829pt)를 침범하는지
                overlap = [(round(y0, 1), round(y1, 1), t[:24]) for (y0, y1, t) in body
                           if y0 < WATERMARK_TOP and y1 > FOOTER_TOP]
                wm = [(y0, y1) for (y0, y1, t) in lines if "샘플 데이터(가상)" in t]
                check("%s. 30장 p03 본문·각주 최저선 y=%.1f ≤ 803 (넘침 없음)" % (tag, lowest), lowest <= 803.0, lowest)
                check("%s. 30장 p03 꼬리말 구역(813pt) 겹침 0" % tag, not overlap, overlap[:3])
                check("%s. 샘플 표식은 꼬리말 면책 아래(y≥829)" % tag, bool(wm) and min(y0 for y0, _ in wm) >= WATERMARK_TOP, wm)
                check("%s. 30장 넘침 0" % tag, not out["overflow"], out["overflow"])

            # ---------- G. 버전 일원화 ----------
            pg.evaluate(PROFILE_A)
            ver = pg.evaluate("() => ({ app: window.APP_VERSION, doc: document.title, meta: (document.querySelector('meta[name=app-version]')||{}).content, badge: (document.querySelector('[data-app-version-label]')||{}).textContent, eyebrow: (document.querySelector('.hh-eyebrow')||{}).textContent })")
            check("G. version·title·meta·배지 = %s" % VER,
                  ver["app"] == VER and VER in ver["doc"] and ver["meta"] == VER and VER in (ver["badge"] or ""), ver)
            check("G. 헤더 eyebrow에 정적 BETA V7.5.1 없음", "V7.5.1" not in (ver["eyebrow"] or "") and "V7.5.2" not in (ver["eyebrow"] or ""), ver["eyebrow"])
            srcs = {f: open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ("index.html", "manifest.json", "sw.js")}
            check("G. index/manifest/sw에 v7.5.1·v7.5.2 없음", not [f for f, t in srcs.items() if "v7.5.1" in t or "v7.5.2" in t], "")
            check("G. sw 캐시 bojang-guide-%s" % VER, ("bojang-guide-" + VER) in srcs["sw.js"], "")
            check("G. manifest name %s" % VER, VER in json.loads(srcs["manifest.json"])["name"], "")

            subprocess.run([sys.executable, "build_single.py"], cwd=ROOT, check=True, capture_output=True)
            single = os.path.join(ROOT, "dist", "bojang-guide.single.html")
            html = open(single, encoding="utf-8").read()
            check("G. 단일 HTML head에 %s" % VER, VER in html[:4000], "")
            sp = ctx.new_page()
            serr = []
            sp.on("pageerror", lambda e: serr.append(str(e)))
            sp.goto("file://" + single, wait_until="load")
            sp.wait_for_timeout(600)
            check("G. 단일 HTML 실행 — APP_VERSION %s" % VER, sp.evaluate("() => window.APP_VERSION") == VER, serr[:2])

            check("오류 0", not errors, errors[:4])
            browser.close()
    finally:
        httpd.shutdown()

    passed = sum(1 for _, ok, _ in results if ok)
    print("\n=== v7.5.4 테스트 %d/%d 통과 ===" % (passed, len(results)))
    if passed != len(results):
        print("실패:", [n for n, ok, _ in results if not ok])
        sys.exit(1)


if __name__ == "__main__":
    main()
