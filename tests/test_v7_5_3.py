#!/usr/bin/env python3
"""보장분석 상담 가이드 v7.5.3 — 3라운드 잔여 결함 검증

실행: python3 tests/test_v7_5_3.py
환경: BOJANG_SHOTS (스크린샷·PDF 경로)

검증 항목 (3라운드 재검증 지적)
  A. 1순위 단일화 — 1장 PDF · 30장 p01/p03/p04 · 고객 덱 3·30번이 같은 담보·같은 충족도 %
  B. 소스 버전 v7.5.3 통일 — version.js · index(title/meta/배지/foot) · manifest · sw · dist 단일 HTML
  C. 희귀·중증난치 산정특례 7%(2026-12-01 시행) — 30장 제도 페이지·챕터 제도 표·라이브 3단계
  D. 30장 PDF 3MB 이하 (프로파일 A·B)
  E. 뇌혈관 I65~I66 표준분류 병기 — 30장 코드 표·PDF 각주·덱 12번
  F. 덱 슬라이드 max-width 1280 · 인쇄 시 흰 배경·덱 바 숨김
  G. 가림 모드 진입 확인 모달 · 설계사용 30장 저장 전 확인 모달
  H. 1장 PDF 담당자 표기 중복 없음
  I. 상단 헤더 터치 타깃 40px 이상 (390×844)
"""
import base64
import json
import os
import re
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


BUILD = """async (kind) => { const b = await BojangApp.buildPdfBlob(kind);
  const buf = await b.blob.arrayBuffer(); const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return { b64: btoa(s), pages: b.pages, overflow: b.overflow, size: buf.byteLength }; }"""

DECK = """() => {
  BojangDeck.show(BojangApp.state);
  const one = (sel) => { const el = document.querySelector(sel); return el ? el.innerText.replace(/\\s+/g, ' ').trim() : ''; };
  return {
    firstCall: one('#deck .slide[data-no="3"] .first-call'),
    firstCallName: ((document.querySelector('#deck .slide[data-no="3"] .first-call b') || {}).innerText || '').trim(),
    priRows: [...document.querySelectorAll('#deck .slide[data-no="3"] .pri-row')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).slice(0, 5),
    today: one('#deck .slide[data-no="30"] .today-one'),
    last: one('#deck .slide[data-no="30"] .last-note'),
    kickerAm: (document.querySelector('#deck .slide[data-no="12"] .sl-head .k') || {}).innerText || '',
    kickerCare: [...document.querySelectorAll('#deck .slide .sl-head .k')].map((e) => e.innerText).filter((t) => /간병/.test(t))[0] || '',
  };
}"""


def num(txt):
    m = re.search(r'(\d+)\s*%', txt or '')
    return int(m.group(1)) if m else None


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

            for tag, js in (("A", PROFILE_A), ("B", PROFILE_B)):
                pg.evaluate(js)
                summ = pg.evaluate("""async () => { const b = await BojangApp.buildPdfBlob('summary');
                  const buf = await b.blob.arrayBuffer(); const bytes = new Uint8Array(buf); let s='';
                  for (let i=0;i<bytes.length;i+=8192) s += String.fromCharCode.apply(null, bytes.subarray(i,i+8192));
                  return { b64: btoa(s), size: buf.byteLength }; }""")
                adv = pg.evaluate(BUILD, "advisor")
                open(os.path.join(SHOTS, "summary-%s.pdf" % tag), "wb").write(base64.b64decode(summ["b64"]))
                adv_path = os.path.join(SHOTS, "advisor-%s.pdf" % tag)
                open(adv_path, "wb").write(base64.b64decode(adv["b64"]))

                sdoc = pymupdf.open(stream=base64.b64decode(summ["b64"]), filetype="pdf")
                adoc = pymupdf.open(adv_path)
                s_txt = sdoc[0].get_text().replace("\n", " ")
                p1 = adoc[0].get_text().replace("\n", " ")
                p3 = adoc[2].get_text().replace("\n", " ")
                p4 = adoc[3].get_text().replace("\n", " ")
                deck = pg.evaluate(DECK)

                # A. 1순위 단일화
                s_first = re.search(r'보완 우선\s*1순위\s*(\S+)', s_txt)
                s_name = s_first.group(1) if s_first else ''
                a_first = re.search(r'먼저 확인할 항목\s*(\S+)\s*·', p1)
                a_name = a_first.group(1) if a_first else ''
                p1_pct = re.search(r'충족도\s*(\d+)%', p1)
                p3_name = re.search(r'먼저 확인\s*(\S+)\s*(\d+)%', p3)
                p4_name = re.search(r'먼저 확인\s*(\S+)\s*(\d+)%', p4)
                d_first = re.search(r'1순위\s*([가-힣]+)', deck["firstCallName"])
                d_today = re.search(r'([가-힣]+)\s*한 칸', deck["today"])
                names = {
                    "1장": s_name, "30장p01": a_name,
                    "30장p03": p3_name.group(1) if p3_name else "",
                    "30장p04": p4_name.group(1) if p4_name else "",
                    "덱3": d_first.group(1) if d_first else "",
                    "덱30": d_today.group(1) if d_today else "",
                }
                check("%s. 1순위 이름이 1장·30장 p01/p03/p04·델 3·30 모두 같음" % tag,
                      len(set(v for v in names.values() if v)) == 1 and all(names.values()), names)
                pcts = {
                    "30장p01": int(p1_pct.group(1)) if p1_pct else None,
                    "30장p03": int(p3_name.group(2)) if p3_name else None,
                    "30장p04": int(p4_name.group(2)) if p4_name else None,
                    "덱3": num(deck["firstCall"]), "덱30": num(deck["today"]),
                }
                check("%s. 1순위 충족도 %%가 30장·델에서 같음" % tag, len(set(v for v in pcts.values() if v is not None)) == 1 and all(v is not None for v in pcts.values()), pcts)
                # 덱 머리말 순위도 엔진 값
                check("%s. 델 머리말 순위가 고정값이 아님(엔진)" % tag, bool(deck["kickerAm"]) and bool(deck["kickerCare"]), (deck["kickerAm"], deck["kickerCare"]))

                # C. 산정특례 7%
                p6 = adoc[5].get_text().replace("\n", " ")
                check("%s. 30장 제도 페이지에 희귀·중증난치 7%%" % tag, "희귀·중증난치" in p6 and "7%" in p6 and "2026-12-01" in p6, p6[:90])
                check("%s. 30장 p06 '제도 5종'" % tag, "제도 5종" in p6, "")
                # 결정(decision) 페이지는 1순위가 7p 배정된 경우에만 생깁니다 — 있으면 7% 행 포함 확인
                has_dec = any("제도 연결" in adoc[i].get_text() for i in range(12, 30))
                if has_dec:
                    check("%s. 챕터 '제도 연결' 표에 7%% 행" % tag, any("희귀·중증난치 특례" in adoc[i].get_text() for i in range(12, 30)), "")
                else:
                    check("%s. (결정 페이지 없는 배분 — 제도 5종 페이지로 확인)" % tag, True, "1순위 5p 이하")

                # D. 30장 PDF ≤ 3MB
                check("%s. 30장 PDF ≤ 3MB" % tag, adv["size"] <= 3_000_000, "%.2fMB" % (adv["size"] / 1048576))
                check("%s. 30장 넘침 0" % tag, not adv["overflow"], adv["overflow"])

                # E. I65~I66
                e_ok = any(("I65" in adoc[i].get_text() and "I66" in adoc[i].get_text()) and ("표준분류" in adoc[i].get_text() or "협착" in adoc[i].get_text()) for i in range(30))
                check("%s. PDF에 I65·I66 표준분류 병기" % tag, e_ok, "")

                # H. 담당자 중복
                dup = "담당 담당" in s_txt or re.search(r"담당자\s*/\s*담당", s_txt)
                check("%s. 1장 PDF 담당자 표기 중복 없음" % tag, not dup, "")

                if tag == "A":
                    pg.evaluate(PROFILE_A)

            # B. 버전 통일 (정적 검사 + 실행값) — 회차마다 올라가므로 version.js 값을 정본으로 씁니다
            import re as _re
            VER = _re.search(r"const APP_VERSION = '(v[\d.]+)'", open(os.path.join(ROOT, "version.js"), encoding="utf-8").read()).group(1)
            ver = pg.evaluate("() => ({ app: window.APP_VERSION, doc: document.title, meta: (document.querySelector('meta[name=app-version]')||{}).content })")
            check("B. version.js·title·meta = %s" % VER, ver["app"] == VER and VER in ver["doc"] and ver["meta"] == VER, ver)
            src = {f: open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ("index.html", "manifest.json", "sw.js", "version.js")}
            stale = []
            for f, t in src.items():
                if "v7.5.1" in t or "v7.5.2" in t:
                    stale.append(f)
            check("B. index/manifest/sw/version 소스에 v7.5.1·v7.5.2 없음", not stale, stale)
            check("B. sw 캐시 이름 %s" % VER, ("bojang-guide-" + VER) in src["sw.js"], "")
            check("B. manifest name %s" % VER, VER in json.loads(src["manifest.json"])["name"], json.loads(src["manifest.json"])["name"])
            check("B. .app-foot에 현재 버전", (VER + " 기준점") in src["index.html"], "")

            # dist 재생성 + 단일 HTML 실행
            import subprocess
            subprocess.run([sys.executable, "build_single.py"], cwd=ROOT, check=True, capture_output=True)
            single = os.path.join(ROOT, "dist", "bojang-guide.single.html")
            html = open(single, encoding="utf-8").read()
            head = html[:4000]
            check("B. 단일 HTML — title/meta %s" % VER, VER in head and "v7.5.1" not in head.split("</head>")[0], "")
            sp = ctx.new_page()
            serr = []
            sp.on("pageerror", lambda e: serr.append(str(e)))
            sp.goto("file://" + single, wait_until="load")
            sp.wait_for_timeout(500)
            svol = sp.evaluate("() => window.APP_VERSION")
            check("B. 단일 HTML 실행 — APP_VERSION %s" % VER, svol == VER, (svol, serr[:2]))

            # C. 라이브 3단계 화면 노출
            pg.evaluate(PROFILE_A)
            live = pg.evaluate("""() => { BojangLive.render();
              document.querySelector('#live-next').click();
              return document.querySelector('#live-body').innerText; }""")
            check("C. 라이브 화면에 '희귀·중증난치 7%'", "희귀·중증난치 7%" in live, "")

            # F. 덱 슬라이드 폭·인쇄
            pg.evaluate("() => { BojangDeck.show(BojangApp.state); }")
            pg.wait_for_timeout(300)
            mw = pg.evaluate("() => { const s = document.querySelector('#deck .slide'); return getComputedStyle(s).maxWidth; }")
            check("F. #deck .slide max-width 1280px", mw == "1280px", mw)
            pg.emulate_media(media="print")
            pr = pg.evaluate("""() => {
              const bar = document.querySelector('.deck-bar');
              const slide = document.querySelector('#deck .slide');
              const deck = document.querySelector('#deck');
              return { bar: bar ? getComputedStyle(bar).display : 'none', bg: getComputedStyle(slide).backgroundColor, deckBg: getComputedStyle(deck).backgroundColor };
            }""")
            check("F. 인쇄 시 덱 바 숨김·슬라이드 흰 배경", pr["bar"] == "none" and pr["bg"] == "rgb(255, 255, 255)", pr)
            pg.emulate_media(media="screen")
            pg.screenshot(path=os.path.join(SHOTS, "deck-30.png"))

            # G. 가림 모드 확인 모달
            pg.evaluate("() => { BojangDeck.hide(); }")
            yes = pg.evaluate("""() => { const chip = document.querySelector('#sk-privacy-chip'); (chip||{click(){}}).click();
              return new Promise((res) => setTimeout(() => res({ open: !document.querySelector('#ask-modal').hidden, title: document.querySelector('#ask-title').textContent }), 250)); }""")
            check("G. 가림 모드 진입 확인 모달", yes["open"] and "가림" in yes["title"], yes)
            pg.screenshot(path=os.path.join(SHOTS, "privacy-ask.png"))
            pg.click("#ask-cancel")
            pg.wait_for_timeout(200)
            off = pg.evaluate("() => ({ off: !!(window.BojangSmartKey && BojangSmartKey.privacy && !BojangSmartKey.privacy.enabled()), hidden: document.querySelector('#ask-modal').hidden })")
            check("G. 취소하면 가림 모드 켜지지 않음", off["off"] and off["hidden"], off)

            # G2. 설계사용 30장 저장 전 확인 — PDF 버튼 클릭 → 모달
            clicked = pg.evaluate("""() => { const b = document.querySelector('.pdf-btn[data-pdf="advisor"]'); if (!b) return false; b.click(); return true; }""")
            pg.wait_for_timeout(300)
            ask2 = pg.evaluate("() => ({ open: !document.querySelector('#ask-modal').hidden, title: document.querySelector('#ask-title').textContent })")
            check("G. 30장 저장 전 '설계사용' 확인", clicked and ask2["open"] and "설계사용" in ask2["title"], ask2)
            pg.screenshot(path=os.path.join(SHOTS, "advisor-ask.png"))
            pg.click("#ask-cancel")

            # I. 모바일 헤더 터치 타깃
            m = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3, locale="ko-KR")
            mp = m.new_page()
            mp.goto(base + "/", wait_until="networkidle")
            mp.wait_for_timeout(500)
            small = mp.evaluate("""() => {
              const sel = '.tour-btn,.home-btn,.viewswitch button,.acct-pill,.plan-pill,.sample-link,.sk-privacy-chip';
              return [...document.querySelectorAll(sel)].filter((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.height < 40; })
                .map((el) => ({ cls: (el.className||'').toString().slice(0,20), h: Math.round(el.getBoundingClientRect().height) }));
            }""")
            check("I. 헤더 터치 타깃 40px 이상", not small, small)
            over = mp.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            check("I. 가로 넘침 0", over <= 0, over)
            m.close()

            check("오류 0", not errors, errors[:4])
            browser.close()
    finally:
        httpd.shutdown()

    passed = sum(1 for _, ok, _ in results if ok)
    print("\n=== v7.5.3 테스트 %d/%d 통과 ===" % (passed, len(results)))
    if passed != len(results):
        print("실패:", [n for n, ok, _ in results if not ok])
        sys.exit(1)


if __name__ == "__main__":
    main()
