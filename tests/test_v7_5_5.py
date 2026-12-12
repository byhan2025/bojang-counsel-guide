#!/usr/bin/env python3
"""보장분석 상담 가이드 v7.5.5 — 5라운드 잔여 2건(P2/P3) + 부수 P3 2건 검증

실행: LD_LIBRARY_PATH=<chrome libs> python3 tests/test_v7_5_5.py
환경: BOJANG_SHOTS (스크린샷·PDF 경로)

검증 항목 (한대리 5라운드 실측 97.6점 → 98점 돌파용 최소 수정 4건)
  A. 가림 모드 ON→OFF 복원 — 고객 화면 덱의 이름·상령일(D-day)이 원본으로 돌아옴(4회 반복), 보던 장 유지,
     상담자 화면·PDF도 복원, 코드 회귀 가드(사본 가림·렌더 서명 갱신)
  B. 30장 C(전 항목 고보장) p03 꼬리말 겹침 0 — 4개 프로파일 + 가드 동작(자리가 없으면 생략)
  C. 인쇄 시 #sample-bar·#sk-lock-fab 숨김
  D. 30장 p03 '오늘의 한 칸(축 전체 …)' → '1차 보완 X만원(축 전체 Y만원)' 문형 통일
  E. 버전 v7.5.5 일원화 + v7.5.4 잔존 0건(런타임 소스·단일 HTML)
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
SHOTS = os.environ.get("BOJANG_SHOTS") or "/workspace/reports/bojang-guide/v7.5.5"
os.makedirs(SHOTS, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_v7_5 import start_server, PROFILE_A, PROFILE_B  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" · " + str(detail)) if detail != "" else ""))
    return ok


BUILD = """async (kind) => { const b = await BojangApp.buildPdfBlob(kind);
  const buf = await b.blob.arrayBuffer(); const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return { b64: btoa(s), pages: b.pages, overflow: b.overflow, size: buf.byteLength }; }"""

# 고보장 프로파일 3종 — p03 각주가 가장 아래까지 내려오는 경우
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

# 한대리 5라운드가 지목한 "C(전 항목 고보장)" 성격의 프로파일
PROFILE_C = """
() => {
  const S = BojangApp.state;
  Object.assign(S, JSON.parse(JSON.stringify(window.__base)));
  S.client = { name:'최영자', birth:'1968-02-14', consultant:'김한기', dateLabel:'2026년 12월 12일' };
  S.age='58'; S.gender='여'; S.job='1'; S.silson='5'; S.premium=48;
  S.cov.cancer.general = 30000; S.cov.cancer.similar = 5000; S.cov.cancer.recur = true;
  S.cov.cancer.treatment = { surgery: 5000, drug: 4000, radio: 3000, icu: 2000, extra: 2000 };
  S.cov.brain.dx = { vascular: 8000, stroke: 8000, bleed: 8000 };
  S.cov.heart.dx = { ischemic: 8000, ami: 8000 };
  S.cov.brain.main = 8000; S.cov.brain.mainShared = true;
  S.cov.surgery.disease = 500; S.cov.surgery.diseaseNdae = 700; S.cov.surgery.diseaseNonPay = 500;
  S.cov.surgery.disease15Tiers = { '1': 700, '2': 700, '3': 700, '4': 700, '5': 700 };
  S.cov.surgery.injury = 500; S.cov.surgery.injury15Tiers = { '1': 700, '2': 700, '3': 700, '4': 700, '5': 700 };
  S.cov.care.daily = 120; S.cov.care.nursing = true; S.cov.care.ltc = true;
  S.flags = { savings: true, renew: false, manyRiders: false };
  S.family = ['cancer', 'brain'];
  S.disc = { hospitalization: true };
  S.contracts = [
    {insurer:'A생명', product:'종합건강보장 (비갱신)', premium:22, renew:false},
    {insurer:'B손해보험', product:'간병·요양보험', premium:14, renew:false},
    {insurer:'C손해보험', product:'실손의료비 5세대', premium:12, renew:true}
  ];
  BojangApp.analyze();
  return 1;
}
"""

# 암 축만 비어 있고 나머지는 기준선 위 — 상단 결론·카드가 달라지는 조합
PROFILE_E = """
() => {
  const S = BojangApp.state;
  Object.assign(S, JSON.parse(JSON.stringify(window.__base)));
  S.client = { name:'한지우', birth:'1979-07-21', consultant:'김한기', dateLabel:'2026년 12월 12일' };
  S.age='47'; S.gender='여'; S.job='1'; S.silson='5'; S.premium=41;
  S.cov.cancer.general = 2000; S.cov.cancer.similar = 0; S.cov.cancer.recur = false;
  S.cov.cancer.treatment = { surgery: 0, drug: 0, radio: 0, icu: 0, extra: 0 };
  S.cov.brain.dx = { vascular: 5000, stroke: 5000, bleed: 5000 };
  S.cov.heart.dx = { ischemic: 5000, ami: 5000 };
  S.cov.brain.main = 5000; S.cov.brain.mainShared = true;
  S.cov.surgery.disease = 300; S.cov.surgery.diseaseNdae = 500; S.cov.surgery.diseaseNonPay = 300;
  S.cov.surgery.disease15Tiers = { '1': 500, '2': 500, '3': 500, '4': 500, '5': 500 };
  S.cov.surgery.injury = 300; S.cov.surgery.injury15Tiers = { '1': 500, '2': 500, '3': 500, '4': 500, '5': 500 };
  S.cov.care.daily = 100; S.cov.care.nursing = true; S.cov.care.ltc = true;
  S.flags = { savings: false, renew: true, manyRiders: true };
  S.contracts = [
    {insurer:'A생명', product:'무배당 종합보장보험 (갱신형)', premium:18, renew:true},
    {insurer:'B손해보험', product:'실손의료비 5세대', premium:13, renew:true},
    {insurer:'C생명', product:'간병·요양보험', premium:10, renew:false}
  ];
  BojangApp.analyze();
  return 1;
}
"""

FOOTER_TOP = 803.0     # 본문·각주가 넘으면 안 되는 선(꼬리말 구분선 809.9pt 위 여유)
FOOTER_LINE = 813.0    # 꼬리말 글자(813.9pt 베이스라인)
WATERMARK_TOP = 829.0  # 샘플 표식은 꼬리말 면책(823.4~829.1) 아래


def page_lines(doc, idx):
    out = []
    for blk in doc[idx].get_text("dict")["blocks"]:
        if blk.get("type") != 0:
            continue
        for ln in blk["lines"]:
            out.append((round(ln["bbox"][1], 1), round(ln["bbox"][3], 1), "".join(sp["text"] for sp in ln["spans"])))
    return out


def is_footer(t):
    return ("상담 플랜" in t and "설계사용" in t) or re.match(r"^\d\d\s*/\s*30$", t.strip()) is not None \
        or t.strip() in ("보장분석 라이프 리포", "보장분석 라이프 리포트")


DECK_TEXT = """(n) => { BojangDeck.goTo(n, true);
  const el = document.querySelector('#deck .slide[data-no="' + n + '"]');
  return el ? el.innerText.replace(/\\s+/g, ' ').trim() : ''; }"""

DECK_HEAD1 = """() => {
  const el = document.querySelector('#deck .slide[data-no="1"]');
  const t = el ? el.innerText.replace(/\\s+/g, ' ').trim() : '';
  return { text: t, cur: document.querySelector('#deck .slide.is-current') ? Number(document.querySelector('#deck .slide.is-current').dataset.no) : 0,
           stars: (t.match(/\\*/g) || []).length, gareem: (t.match(/가림/g) || []).length,
           dday: /상령일 \\d{4}-\\d{2}-\\d{2} \\(D-\\d+\\)/.test(t) };
}"""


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

            # ================= A. 가림 모드 ON→OFF 복원 =================
            pg.reload(wait_until="networkidle")
            pg.evaluate("() => { window.__base = JSON.parse(JSON.stringify(BojangApp.state)); }")
            pg.evaluate("() => { try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {} BojangApp.openSampleDemo(); }")
            pg.wait_for_timeout(600)
            pg.evaluate("() => BojangDeck.goTo(1, true)")
            pg.wait_for_timeout(200)
            start = pg.evaluate(DECK_HEAD1)
            check("A. 샘플 체험(고객 화면) 진입 — 실명·상령일(D-day) 표시", "김서연" in start["text"] and start["dday"], start["text"][:60])

            banner = pg.evaluate("() => !document.querySelector('#deck-privacy-hint').hidden")
            pg.evaluate("() => document.querySelector('#deck-privacy-yes').click()")
            pg.wait_for_timeout(600)
            on = pg.evaluate(DECK_HEAD1)
            check("A. 배너 '켜기' → 덱 1장이 가림(김*연·가림 모드)로 바뀜",
                  banner and "김*연" in on["text"] and "가림 모드" in on["text"] and not on["dday"], on["text"][:80])

            pg.evaluate("() => document.querySelector('#sk-privacy-chip').click()")
            pg.wait_for_timeout(700)
            off = pg.evaluate(DECK_HEAD1)
            check("A. 칩 OFF → 덱 1장 실명·상령일 즉시 복원(새로고침 없이)",
                  "김서연" in off["text"] and off["dday"] and off["stars"] == 0 and off["gareem"] == 0,
                  {"stars": off["stars"], "gareem": off["gareem"], "dday": off["dday"]})
            check("A. 칩 표기 = OFF · 가림 상태 아님", pg.evaluate("() => BojangSmartKey.privacy.enabled()") is False
                  and "OFF" in pg.evaluate("() => document.querySelector('#sk-privacy-chip').textContent"), "")

            # 4회 반복 — 한대리 "재현 4/4"에 대응: 4/4 복원
            cycles = []
            for i in range(4):
                pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
                pg.wait_for_timeout(320)
                mid = pg.evaluate(DECK_HEAD1)
                pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
                pg.wait_for_timeout(320)
                end = pg.evaluate(DECK_HEAD1)
                cycles.append({"on_masked": ("김*연" in mid["text"] and not mid["dday"]),
                               "off_restored": ("김서연" in end["text"] and end["dday"] and end["stars"] == 0)})
            check("A. ON→OFF 4회 반복 — 매 회 가림 적용 후 복원(4/4)",
                  all(c["on_masked"] and c["off_restored"] for c in cycles), cycles)

            # 보던 장 유지 — 12장에서 ON→OFF
            pg.evaluate("() => BojangDeck.goTo(12, true)")
            pg.wait_for_timeout(200)
            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(400)
            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(400)
            keep = pg.evaluate(DECK_HEAD1)
            check("A. 12장에서 ON→OFF — 보던 장 유지(1장으로 튀지 않음)", keep["cur"] == 12, keep["cur"])

            # 샘플 체험 종료 → 상담자 화면 입력·히어로의 고객명 복원
            pg.evaluate("() => { BojangApp.exitSampleDemo(); }")
            pg.wait_for_timeout(400)
            pg.evaluate(PROFILE_A)
            pg.wait_for_timeout(200)
            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(300)
            adv_on = pg.evaluate("""() => { const q = (s) => { const el = document.querySelector(s); return el ? el.textContent.replace(/\\s+/g,' ').trim() : ''; };
              return { ph: q('#ph-client'), hero: q('#hero-input'), name: q('#cs-name') }; }""")
            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(300)
            adv_off = pg.evaluate("""() => { const q = (s) => { const el = document.querySelector(s); return el ? el.textContent.replace(/\\s+/g,' ').trim() : ''; };
              return { ph: q('#ph-client'), hero: q('#hero-input'), name: q('#cs-name') }; }""")
            check("A. 상담자 화면 — ON이면 고객명 가림",
                  "김*수" in adv_on["ph"] and "김민수" not in adv_on["ph"], adv_on["ph"])
            check("A. 상담자 화면 — OFF면 고객명 복원",
                  "김민수" in adv_off["ph"] and "김*수" not in adv_off["ph"], adv_off["ph"])

            # PDF — 가림 ON/OFF
            pg.evaluate(PROFILE_A)
            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(200)
            on_pdf = pg.evaluate(BUILD, "summary")
            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(200)
            off_pdf = pg.evaluate(BUILD, "summary")
            for tag, out in (("ON", on_pdf), ("OFF", off_pdf)):
                path = os.path.join(SHOTS, "summary-mask-%s.pdf" % tag)
                open(path, "wb").write(base64.b64decode(out["b64"]))
            on_txt = pymupdf.open(os.path.join(SHOTS, "summary-mask-ON.pdf"))[0].get_text().replace("\n", " ")
            off_txt = pymupdf.open(os.path.join(SHOTS, "summary-mask-OFF.pdf"))[0].get_text().replace("\n", " ")
            check("A. 가림 ON PDF — 실명 없음(김*수)", "김민수" not in on_txt and "김*수" in on_txt, on_txt[:60])
            check("A. 가림 OFF PDF — 실명 복원(김민수)", "김민수" in off_txt and "김*수" not in off_txt, off_txt[:60])

            # 코드 회귀 가드
            src_client = open(os.path.join(ROOT, "client.js"), encoding="utf-8").read()
            src_report = open(os.path.join(ROOT, "report.js"), encoding="utf-8").read()
            check("A. client.js — 가림을 모델 사본에 적용(maskModelClient 반환값 사용)",
                  re.search(r"m = P\.maskModelClient\(Object\.assign\(\{\}, m\)\)", src_client) is not None, "")
            check("A. client.js — 다시 그린 뒤 렌더 서명(lastSig) 갱신",
                  re.search(r"lastSig = sig;\s*\n\s*render\(state\);", src_client) is not None, "")
            check("A. report.js — maskModelClient가 입력을 고치지 않고 사본 반환",
                  "const out = Object.assign({}, m);" in src_report and "out.client = next;" in src_report, "")

            # ================= B. 30장 p03 꼬리말 겹침 0 =================
            for tag, js in (("A", PROFILE_A), ("B", PROFILE_B), ("H", PROFILE_H), ("C", PROFILE_C), ("E", PROFILE_E)):
                pg.evaluate(js)
                out = pg.evaluate(BUILD, "advisor")
                path = os.path.join(SHOTS, "advisor-%s.pdf" % tag)
                open(path, "wb").write(base64.b64decode(out["b64"]))
                doc = pymupdf.open(path)
                lines = page_lines(doc, 2)
                body = [(y0, y1, t) for (y0, y1, t) in lines
                        if not is_footer(t) and "본 자료는 상담 이해를" not in t and "샘플 데이터(가상)" not in t]
                lowest = max((y1 for _, y1, _ in body), default=0)
                overlap = [(y0, y1, t[:26]) for (y0, y1, t) in body if y0 < WATERMARK_TOP and y1 > FOOTER_TOP]
                cross = [(y0, y1, t[:26]) for (y0, y1, t) in body if y1 > FOOTER_LINE]
                wm = [(y0, y1) for (y0, y1, t) in lines if "샘플 데이터(가상)" in t]
                check("%s. 30장 p03 본문·각주 최저선 y=%.1f ≤ 803" % (tag, lowest), lowest <= FOOTER_TOP, lowest)
                check("%s. 30장 p03 꼬리말 겹침 0" % tag, not overlap and not cross, (overlap[:2], cross[:2]))
                check("%s. 샘플 표식은 꼬리말 면책 아래(y≥829)" % tag, bool(wm) and min(y0 for y0, _ in wm) >= WATERMARK_TOP, wm)
                check("%s. 30장 넘침 0" % tag, not out["overflow"], out["overflow"])
                if tag == "C":
                    p3 = doc[2].get_text().replace("\n", " ")
                    check("C. p03에 각주 블록(출처·기준일) 존재", "출처 —" in p3 and "기준일 2026-11-17" in p3, p3[-100:])

            # 가드 동작 — 자리가 모자라면 그 문단은 생략되고 겹치지 않음
            pg.evaluate(PROFILE_C)
            pg.evaluate("""() => { const h = PDFKit.Sheet.prototype.height;
              PDFKit.Sheet.prototype.height = function (str, maxW, size, lh) {
                const v = h.apply(this, arguments);
                return (typeof str === 'string' && str.indexOf('고객용 3장 순위도') === 0) ? v + 60 : v; }; }""")
            guard_pdf = pg.evaluate(BUILD, "advisor")
            gpath = os.path.join(SHOTS, "advisor-C-guard.pdf")
            open(gpath, "wb").write(base64.b64decode(guard_pdf["b64"]))
            gdoc = pymupdf.open(gpath)
            gtxt = gdoc[2].get_text().replace("\n", " ")
            glines = page_lines(gdoc, 2)
            gbody = [(y0, y1, t) for (y0, y1, t) in glines
                     if not is_footer(t) and "본 자료는 상담 이해를" not in t and "샘플 데이터(가상)" not in t]
            gcross = [(y0, y1, t[:26]) for (y0, y1, t) in gbody if y1 > FOOTER_TOP]
            check("B. 가드 동작 — 자리가 없으면 '고객용 3장 순위도' 문단 생략",
                  "고객용 3장 순위도" not in gtxt, gtxt[-90:])
            check("B. 가드 동작 — 생략 후에도 꼬리말 겹침 0", not gcross, gcross[:2])
            pg.reload(wait_until="networkidle")
            pg.evaluate("() => { window.__base = JSON.parse(JSON.stringify(BojangApp.state)); }")

            # ================= C. 인쇄 시 컨트롤 숨김 =================
            pg.evaluate("""() => { try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {} BojangApp.openSampleDemo(); }""")
            pg.wait_for_timeout(500)
            pg.emulate_media(media="screen")
            screen_state = pg.evaluate("""() => {
              const s = document.querySelector('#sample-bar'), f = document.querySelector('#sk-lock-fab');
              return { bar: s ? getComputedStyle(s).display : 'missing', fab: f ? getComputedStyle(f).display : 'missing',
                       barNoPrint: !!(s && s.classList.contains('no-print')), fabNoPrint: !!(f && f.classList.contains('no-print')) };
            }""")
            pg.emulate_media(media="print")
            print_state = pg.evaluate("""() => {
              const s = document.querySelector('#sample-bar'), f = document.querySelector('#sk-lock-fab');
              return { bar: s ? getComputedStyle(s).display : 'missing', fab: f ? getComputedStyle(f).display : 'missing' };
            }""")
            check("C. 화면에서는 #sample-bar·#sk-lock-fab 보임", screen_state["bar"] != "none" and screen_state["fab"] != "none", screen_state)
            check("C. 인쇄에서는 #sample-bar 숨김", print_state["bar"] == "none", print_state)
            check("C. 인쇄에서는 #sk-lock-fab 숨김", print_state["fab"] == "none", print_state)
            check("C. 두 요소에 .no-print 클래스", screen_state["barNoPrint"] and screen_state["fabNoPrint"], "")
            pg.emulate_media(media="screen")
            pg.evaluate("() => BojangApp.exitSampleDemo()")
            pg.wait_for_timeout(300)

            # ================= D. p03 표기 통일 =================
            for tag, js, need_scope in (("A", PROFILE_A, True), ("C", PROFILE_C, False), ("E", PROFILE_E, True)):
                pg.evaluate(js)
                out = pg.evaluate(BUILD, "advisor")
                p = os.path.join(SHOTS, "advisor-%s-wording.pdf" % tag)
                open(p, "wb").write(base64.b64decode(out["b64"]))
                txt = pymupdf.open(p)[2].get_text().replace("\n", " ")
                check("%s. p03에 '오늘의 한 칸(축 전체 …)' 표기 없음" % tag, "오늘의 한 칸(축 전체" not in txt, "")
                if need_scope:
                    found = re.findall(r"1차 보완 [\d,]+만원\(축 전체 [\d,]+만원\)", txt)
                    check("%s. p03 1순위 카드가 '1차 보완 X만원(축 전체 Y만원)' 문형" % tag, bool(found), found[:2])
                else:
                    check("%s. p03 카드 표기 — '오늘의 한 칸' 또는 범위 병기 문형(문법 유지)" % tag,
                          ("오늘의 한 칸" in txt) or bool(re.search(r"1차 보완 [\d,]+만원\(축 전체", txt)), "")

            # ================= E. 버전 일원화 =================
            pg.evaluate(PROFILE_A)
            ver = pg.evaluate("() => ({ app: window.APP_VERSION, doc: document.title, meta: (document.querySelector('meta[name=app-version]')||{}).content, badge: (document.querySelector('[data-app-version-label]')||{}).textContent, foot: (document.querySelector('.app-foot')||{}).textContent, legal: (document.querySelector('.app-legal em[data-app-version]')||{}).textContent })")
            check("E. version·title·meta·배지·foot·법적고지 = %s" % VER,
                  ver["app"] == VER and VER in ver["doc"] and ver["meta"] == VER and VER in (ver["badge"] or "")
                  and VER in (ver["foot"] or "") and (ver["legal"] or "").strip() == VER, ver["app"])
            srcs = {f: open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ("index.html", "manifest.json", "sw.js", "version.js")}
            check("E. 진입 소스(index·manifest·sw·version)에 v7.5.4 없음",
                  not [f for f, t in srcs.items() if "v7.5.4" in t], "")
            check("E. sw 캐시 bojang-guide-%s" % VER, ("bojang-guide-" + VER) in srcs["sw.js"], "")
            check("E. manifest name %s" % VER, VER in json.loads(srcs["manifest.json"])["name"], "")
            runtime = ["client.js", "report.js", "app.js", "smartkey.js", "pdfkit.js", "styles.css", "index.html", "manifest.json", "sw.js", "version.js"]
            stale = [f for f in runtime if "v7.5.4" in open(os.path.join(ROOT, f), encoding="utf-8").read()]
            check("E. 런타임 소스에 v7.5.4 잔존 0건", not stale, stale)

            subprocess.run([sys.executable, "build_single.py"], cwd=ROOT, check=True, capture_output=True)
            single = os.path.join(ROOT, "dist", "bojang-guide.single.html")
            html = open(single, encoding="utf-8").read()
            check("E. 단일 HTML에 %s · v7.5.4 0건" % VER, VER in html[:4000] and "v7.5.4" not in html,
                  {"head": VER in html[:4000], "stale": html.count("v7.5.4")})
            sp = ctx.new_page()
            serr = []
            sp.on("pageerror", lambda e: serr.append(str(e)))
            sp.goto("file://" + single, wait_until="load")
            sp.wait_for_timeout(700)
            check("E. 단일 HTML 실행 — APP_VERSION %s" % VER, sp.evaluate("() => window.APP_VERSION") == VER, serr[:2])

            check("오류 0", not errors, errors[:4])
            browser.close()
    finally:
        httpd.shutdown()

    passed = sum(1 for _, ok, _ in results if ok)
    print("\n=== v7.5.5 테스트 %d/%d 통과 ===" % (passed, len(results)))
    if passed != len(results):
        print("실패:", [n for n, ok, _ in results if not ok])
        sys.exit(1)


if __name__ == "__main__":
    main()
