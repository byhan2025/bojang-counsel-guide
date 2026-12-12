#!/usr/bin/env python3
"""보장분석 상담 가이드 v7.5.6 — 닥터총괄 p03·p06 표현 2건 + 한대리 P3 1건(#sample-bar) 검증

실행: LD_LIBRARY_PATH=<chrome libs> python3 tests/test_v7_5_6.py
환경: BOJANG_SHOTS (스크린샷·PDF 경로)

검증 항목 (텔레그램 회의실 닥터총괄 6라운드 지적 + 한대리 P3)
  A. p03 상단 결론 — '보장이 X%로 가장 비어 있습니다'(충족도 최저 축과 충돌) → '{축} 충족도는 X%이며,
     상담 우선순위는 1위입니다' 문형. 1순위 축과 충족도 최저 축이 다른 프로파일에서 실측.
  B. p06 산정특례 — '30일 안에 등록되면 20%→7%' 혼합 표기 제거, '적용 대상 급여 본인부담률 7%' +
     신청 시점 기준(고시 제7조) 별도 안내. 꼬리말 겹침 0 회귀.
  C. #sample-bar 배지 — 가림 모드 ON→OFF에서 새로고침 없이 '가상 고객 김서연'으로 즉시 복원(3회).
  D. 버전 v7.5.6 일원화 + v7.5.5 잔존 0건(런타임 소스·단일 HTML).
  E. 코드 회귀 가드 — 복원 범위·문형·문구가 소스에 남아 있음.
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
SHOTS = os.environ.get("BOJANG_SHOTS") or "/workspace/reports/bojang-guide/v7.5.6"
os.makedirs(SHOTS, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_v7_5 import start_server, PROFILE_A, PROFILE_B  # noqa: E402
from test_v7_5_5 import PROFILE_C  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" · " + str(detail)) if detail != "" else ""))
    return ok


BUILD = """async (kind) => { const b = await BojangApp.buildPdfBlob(kind);
  const buf = await b.blob.arrayBuffer(); const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return { b64: btoa(s), pages: b.pages, overflow: b.overflow, size: buf.byteLength }; }"""

FIRST_INFO = """() => { const m = BojangModel.full(BojangApp.state);
  const f = m.first || {}; const th = m.thinnest || {};
  const item = f.item || {}; const titem = th.item || {};
  return { first: f.name || item.name || '', firstPct: f.pct, firstCode: (f.touch && f.touch.code) || '',
           thin: th.name || titem.name || '', thinPct: th.pct }; }"""

BAR_STATE = """() => { const bar = document.querySelector('#sample-bar');
  const n = bar ? bar.querySelector('.sb-name') : null; const bd = bar ? bar.querySelector('.sb-badge') : null;
  return { hidden: !bar || bar.hidden, name: n ? n.textContent : 'missing', badge: bd ? bd.textContent : 'missing' }; }"""

DECK_HEAD1 = """() => {
  const el = document.querySelector('#deck .slide[data-no="1"]');
  const t = el ? el.innerText.replace(/\\s+/g, ' ').trim() : '';
  return { text: t, stars: (t.match(/\\*/g) || []).length, dday: /상령일 \\d{4}-\\d{2}-\\d{2} \\(D-\\d+\\)/.test(t) };
}"""

FOOTER_TOP = 803.0


def page_lines(doc, idx):
    out = []
    for blk in doc[idx].get_text("dict")["blocks"]:
        if blk.get("type") != 0:
            continue
        for ln in blk["lines"]:
            out.append((round(ln["bbox"][1], 1), round(ln["bbox"][3], 1),
                        "".join(sp["text"] for sp in ln["spans"])))
    return out


def body_lines(doc, idx):
    return [(y0, y1, t) for (y0, y1, t) in page_lines(doc, idx)
            if "상담 플랜" not in t and "/ 30" not in t and "보장분석 라이프 리포" not in t
            and "본 자료는 상담 이해를" not in t and "샘플 데이터(가상)" not in t]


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

            # ================= A. p03 상단 결론 문형 =================
            cases = []
            for tag, js in (("A", PROFILE_A), ("C", PROFILE_C), ("B", PROFILE_B)):
                pg.evaluate(js)
                info = pg.evaluate(FIRST_INFO)
                out = pg.evaluate(BUILD, "advisor")
                path = os.path.join(SHOTS, "advisor-%s-wording.pdf" % tag)
                open(path, "wb").write(base64.b64decode(out["b64"]))
                doc = pymupdf.open(path)
                p3 = doc[2].get_text().replace("\n", " ")
                want = "%s 충족도는 %s%%이며, 상담 우선순위는 1위입니다" % (info["first"], info["firstPct"])
                ok_start = "가장 비어 있습니다" not in p3 and "로 가장 비어" not in p3
                ok_want = want in p3
                cases.append((tag, info, ok_start and ok_want, p3[:80], out["overflow"]))
                check("%s. p03 상단 결론 = '%s'" % (tag, want), ok_want, p3[p3.find(info["first"] + " 충족도"):][:60] if ok_want else p3[:100])
                check("%s. p03에 '가장 비어 있습니다' 없음(충족도 최저 축과의 충돌 제거)" % tag, ok_start, "")
                check("%s. 30장 넘침 0" % tag, not out["overflow"], out["overflow"])
                p3low = max((y1 for _, y1, _ in body_lines(doc, 2)), default=0)
                check("%s. p03 본문 최저선 y=%.1f ≤ %.0f" % (tag, p3low, FOOTER_TOP), p3low <= FOOTER_TOP, p3low)
            # 문형이 실제로 의미 있는지: 1순위 축과 충족도 최저 축이 다른 프로파일이 포함돼야 함
            mismatch = [c for c in cases if c[1]["first"] != c[1]["thin"]]
            check("A. 1순위 축 ≠ 충족도 최저 축 프로파일에서 실측(닥터총괄 재현 조건)",
                  bool(mismatch), [(c[0], c[1]["first"], c[1]["firstPct"], c[1]["thin"], c[1]["thinPct"]) for c in mismatch])

            # ================= B. p06 산정특례 기준·효과 분리 =================
            for tag, js in (("A", PROFILE_A), ("C", PROFILE_C)):
                pg.evaluate(js)
                out = pg.evaluate(BUILD, "advisor")
                path = os.path.join(SHOTS, "advisor-%s-system.pdf" % tag)
                open(path, "wb").write(base64.b64decode(out["b64"]))
                doc = pymupdf.open(path)
                p6 = doc[5].get_text().replace("\n", " ")
                check("%s. p06 '적용 대상 급여의 본인부담률은 7%%'" % tag, "본인부담률은 7%" in p6, "")
                check("%s. p06 '적용 대상 급여의 본인부담률은 5%%'" % tag, "본인부담률은 5%" in p6, "")
                check("%s. p06 일률 20%% 비교('20%% →') 없음" % tag, "20% →" not in p6 and "20%→" not in p6, "")
                check("%s. p06 고시 제7조 별도 안내(30일 이내 신청·소급·신청일부터·예외)" % tag,
                      "고시 제7조" in p6 and "확진일로부터 30일 이내" in p6 and "신청일부터" in p6 and "예외" in p6, "")
                check("%s. p06 희귀·중증난치 7%% · 2026-12-01 표기 유지(회귀)" % tag,
                      "희귀·중증난치" in p6 and "7%" in p6 and "2026-12-01" in p6, "")
                p6low = max((y1 for _, y1, _ in body_lines(doc, 5)), default=0)
                check("%s. p06 본문 최저선 y=%.1f ≤ %.0f (꼬리말 겹침 0)" % (tag, p6low, FOOTER_TOP), p6low <= FOOTER_TOP, p6low)
                check("%s. 30장 넘침 0" % tag, not out["overflow"], out["overflow"])

            # ================= C. #sample-bar 배지 복원 =================
            pg.reload(wait_until="networkidle")
            pg.evaluate("() => { window.__base = JSON.parse(JSON.stringify(BojangApp.state)); }")
            pg.evaluate("() => { try { localStorage.removeItem('bojang.privacyHint.v1'); } catch (e) {} BojangApp.openSampleDemo(); }")
            pg.wait_for_timeout(600)
            start = pg.evaluate(BAR_STATE)
            check("C. 샘플 체험 — #sample-bar 배지 '가상 고객 김서연'", "김서연" in start["name"] and not start["hidden"], start)

            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(350)
            on = pg.evaluate(BAR_STATE)
            check("C. 가림 ON — 배지가 '가상 고객 김*연'으로 가려짐", "김*연" in on["name"], on["name"])

            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(350)
            off = pg.evaluate(BAR_STATE)
            check("C. 가림 OFF — 새로고침 없이 '가상 고객 김서연' 즉시 복원",
                  "김서연" in off["name"] and "김*연" not in off["name"], off["name"])
            check("C. 가림 OFF — 배지 문구(샘플 체험 모드) 유지", off["badge"] == start["badge"], off["badge"])
            check("C. 칩 표기 OFF · 가림 상태 아님",
                  pg.evaluate("() => BojangSmartKey.privacy.enabled()") is False
                  and "OFF" in pg.evaluate("() => document.querySelector('#sk-privacy-chip').textContent"), "")

            cycles = []
            for _ in range(3):
                pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
                pg.wait_for_timeout(300)
                mid = pg.evaluate(BAR_STATE)
                pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
                pg.wait_for_timeout(300)
                end = pg.evaluate(BAR_STATE)
                cycles.append({"on": "김*연" in mid["name"], "off": "김서연" in end["name"] and "김*연" not in end["name"]})
            check("C. ON→OFF 3회 반복 — 매 회 배지 복원(3/3)", all(c["on"] and c["off"] for c in cycles), cycles)

            # 덱 복원 회귀 — v7.5.5에서 고친 경로가 이번 수정으로 깨지지 않았는지
            pg.evaluate("() => BojangDeck.goTo(1, true)")
            pg.wait_for_timeout(200)
            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(300)
            deck_on = pg.evaluate(DECK_HEAD1)
            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(400)
            deck_off = pg.evaluate(DECK_HEAD1)
            check("C. 덱 1장 — ON이면 김*연 · OFF면 김서연 복원(회귀)", "김*연" in deck_on["text"] and "김서연" in deck_off["text"] and deck_off["stars"] == 0,
                  {"on": deck_on["text"][:40], "off": deck_off["text"][:40]})

            # 인쇄 숨김·상담자 화면 복원 회귀
            pg.evaluate("() => BojangApp.exitSampleDemo()")
            pg.wait_for_timeout(300)
            pg.evaluate(PROFILE_A)
            pg.evaluate("() => BojangSmartKey.privacy.apply(true)")
            pg.wait_for_timeout(250)
            adv_on = pg.evaluate("() => { const el = document.querySelector('#ph-client'); return el ? el.textContent.replace(/\\s+/g,' ').trim() : ''; }")
            pg.evaluate("() => BojangSmartKey.privacy.apply(false)")
            pg.wait_for_timeout(250)
            adv_off = pg.evaluate("() => { const el = document.querySelector('#ph-client'); return el ? el.textContent.replace(/\\s+/g,' ').trim() : ''; }")
            check("C. 상담자 화면 — ON이면 가림 · OFF면 복원(회귀)", "김*수" in adv_on and "김민수" in adv_off, (adv_on, adv_off))

            # ================= D. 버전 일원화 =================
            ver = pg.evaluate("() => ({ app: window.APP_VERSION, doc: document.title, meta: (document.querySelector('meta[name=app-version]')||{}).content, badge: (document.querySelector('[data-app-version-label]')||{}).textContent, foot: (document.querySelector('.app-foot')||{}).textContent, legal: (document.querySelector('.app-legal em[data-app-version]')||{}).textContent })")
            check("D. version·title·meta·배지·foot·법적고지 = %s" % VER,
                  ver["app"] == VER and VER in ver["doc"] and ver["meta"] == VER and VER in (ver["badge"] or "")
                  and VER in (ver["foot"] or "") and (ver["legal"] or "").strip() == VER, ver["app"])
            srcs = {f: open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ("index.html", "manifest.json", "sw.js", "version.js")}
            check("D. 진입 소스(index·manifest·sw·version)에 v7.5.5 없음", not [f for f, t in srcs.items() if "v7.5.5" in t], "")
            check("D. sw 캐시 bojang-guide-%s" % VER, ("bojang-guide-" + VER) in srcs["sw.js"], "")
            check("D. manifest name %s" % VER, VER in json.loads(srcs["manifest.json"])["name"], "")
            runtime = ["client.js", "report.js", "app.js", "smartkey.js", "pdfkit.js", "styles.css", "index.html",
                       "manifest.json", "sw.js", "version.js", "content-evidence.js", "live.js", "priority.js", "model.js"]
            stale = [f for f in runtime if "v7.5.5" in open(os.path.join(ROOT, f), encoding="utf-8").read()]
            check("D. 런타임 소스에 v7.5.5 잔존 0건", not stale, stale)

            subprocess.run([sys.executable, "build_single.py"], cwd=ROOT, check=True, capture_output=True)
            single = os.path.join(ROOT, "dist", "bojang-guide.single.html")
            html = open(single, encoding="utf-8").read()
            check("D. 단일 HTML에 %s · v7.5.5 0건" % VER, VER in html[:4000] and "v7.5.5" not in html,
                  {"head": VER in html[:4000], "stale": html.count("v7.5.5")})
            check("D. 단일 HTML 외부 참조 0", "src=\"http" not in html[:4000] and "href=\"http" not in html[:4000], "")
            sp = ctx.new_page()
            serr = []
            sp.on("pageerror", lambda e: serr.append(str(e)))
            sp.goto("file://" + single, wait_until="load")
            sp.wait_for_timeout(700)
            check("D. 단일 HTML 실행 — APP_VERSION %s" % VER, sp.evaluate("() => window.APP_VERSION") == VER, serr[:2])

            # ================= E. 코드 회귀 가드 =================
            src_sk = open(os.path.join(ROOT, "smartkey.js"), encoding="utf-8").read()
            src_rp = open(os.path.join(ROOT, "report.js"), encoding="utf-8").read()
            src_ev = open(os.path.join(ROOT, "content-evidence.js"), encoding="utf-8").read()
            check("E. smartkey.js — 복원 targets에 #sample-bar", "#sample-bar'" in src_sk and "복원 대상" in src_sk, "")
            check("E. smartkey.js — 끄는 경로에서 본문 전체 원문 복원", re.search(r"if \(!on && this\.originals", src_sk) is not None, "")
            check("E. report.js — p03 결론이 '충족도는 …%이며, 상담 우선순위는 1위입니다'",
                  "충족도는 ${first.pct}%이며, 상담 우선순위는 1위입니다" in src_rp, "")
            check("E. report.js — p03 '가장 비어 있습니다' 0건", "가장 비어 있습니다" not in src_rp, "")
            check("E. content-evidence.js — 산정특례 카드에 '20% →' 비교 0건", "20% →" not in src_ev and "20%→" not in src_ev, "")
            check("E. content-evidence.js — '적용 대상 급여의 본인부담률' 표기", src_ev.count("적용 대상 급여의 본인부담률") >= 2, src_ev.count("적용 대상 급여의 본인부담률"))
            check("E. report.js — p06 고시 제7조 별도 안내 줄", "고시 제7조" in src_rp and "신청일부터 적용" in src_rp, "")

            check("오류 0", not errors, errors[:4])
            browser.close()
    finally:
        httpd.shutdown()

    passed = sum(1 for _, ok, _ in results if ok)
    print("\n=== v7.5.6 테스트 %d/%d 통과 ===" % (passed, len(results)))
    if passed != len(results):
        print("실패:", [n for n, ok, _ in results if not ok])
        sys.exit(1)


if __name__ == "__main__":
    main()
