"""Exercise only the staged build or its exact hosted counterpart."""
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile
import threading

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, get, stage

SLUG = "crateorbit"


@contextmanager
def website(live):
    if live:
        yield f"https://loaff123.github.io/{SLUG}/"
        return
    with tempfile.TemporaryDirectory() as d:
        stage(Path(d)/SLUG)
        handler = partial(SimpleHTTPRequestHandler, directory=d)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                yield f"http://127.0.0.1:{server.server_port}/{SLUG}/"
            finally:
                server.shutdown()
                t.join()


def exercise(browser, url, dest, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, accept_downloads=True)
    page = ctx.new_page()
    page.set_default_timeout(6000)
    loc = page.locator
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type in ('warning','error') else None)
    ctx.on('request', lambda r: requests.append((r.method,r.url)))
    ctx.on('requestfailed', lambda r: errors.append(r.url))
    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)

    def size():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
        assert not page.evaluate("""()=>[...document.querySelectorAll('button,select,input,textarea')]
          .filter(e=>e.getClientRects().length && !(e.textContent.trim() || e.getAttribute('aria-label') || e.labels?.length))
          .map(e=>e.outerHTML)""")

    def shot(lang):
        size()
        page.mouse.move(1,1)
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=dest/f"{lang}-{width}.png",full_page=True)

    page.goto(url)
    expect(loc('#fleet')).to_have_text('110')
    page.reload()
    expect(loc('#total')).to_have_text('1,679')
    expect(loc('#plans .active')).to_contain_text('110 crates')
    expect(loc('#bars button')).to_have_count(7)
    expect(loc('#rows tr')).to_have_count(10)
    shot('en')
    loc('#lang').click()
    expect(loc('html')).to_have_attribute('lang','zh-Hans')
    expect(loc('#delta')).to_contain_text('98 箱')
    shot('zh')
    loc('#lang').click()
    count=len(requests)
    ctx.set_offline(True)
    for file in ['calendar.json','inventory.json','schedule.csv','proof.json']:
        with page.expect_download() as saved:
            loc('#'+file.split('.')[0]).click()
        d=saved.value
        assert d.suggested_filename==file
        assert Path(d.path()).read_bytes()==(dest/'cli'/file).read_bytes()
    loc('#start summary').click()
    expect(loc('#carry')).to_contain_text('16 are due later')
    expect(loc('#initial')).to_contain_text('Orchard · clean 26 · dirty 8')
    size()
    loc('#start summary').click()
    loc('#slider').focus()
    page.keyboard.press('ArrowRight')
    expect(loc('#fleet')).to_have_text('100')
    loc('#price').fill('16')
    loc('#price').press('Tab')
    expect(loc('#fleet')).to_have_text('98')
    loc('#bars button').nth(3).focus()
    page.keyboard.press('Enter')
    expect(loc('#dayHeading')).to_contain_text('Day 4')
    loc('#prev').click()
    expect(loc('#dayHeading')).to_contain_text('Day 3')
    loc('#sample').select_option('short')
    expect(loc('#reason')).to_contain_text('cycle · 3.')
    expect(loc("#gap")).to_contain_text("10 − outgoing capacity 7 = 3")
    expect(loc('#check')).to_have_text('Repair scenario')
    loc('#warning summary').click()
    expect(loc('#cut')).to_contain_text('Central')
    size()
    loc('#applyRepair').click()
    expect(loc('#warning')).to_be_hidden()
    expect(loc('#fleet')).to_have_text('14')
    loc('#prev').click()
    expect(loc('#limit')).to_have_value('4')
    loc('#limit').fill('3')
    loc('#replan').click()
    expect(loc('#reason')).to_contain_text('cycle · 1.')
    loc('#lang').click()
    expect(loc('#advice')).to_contain_text('最少需增加清洗量')
    loc('#lang').click()
    loc('#sample').select_option('stranded')
    expect(loc('#advice')).to_contain_text('unlimited')
    expect(loc("#gap")).to_contain_text("4 − outgoing capacity 0 = 4")
    expect(loc('#dashboard')).to_be_hidden()
    expect(loc('#operations')).to_be_hidden()
    size()
    loc('#sample').select_option('overnight')
    expect(loc('#fleet')).to_have_text('30')
    expect(loc('#dashboard')).to_be_visible()
    expect(loc('#rows')).to_contain_text('(+2)')
    loc('#edit').click()
    size()
    page.keyboard.press('Escape')
    expect(loc('#editor')).to_be_hidden()
    loc('#edit').click()
    loc('#raw').fill('{}')
    loc('#apply').click()
    expect(loc('#error')).to_contain_text('fields')
    loc('#file').set_input_files(dict(name='huge.json',mimeType='application/json',buffer=b' '*131073))
    expect(loc('#error')).to_contain_text('128 KiB')
    expect(loc('#apply')).to_be_disabled()
    loc('#file').set_input_files(ROOT/'examples'/'orchard.json')
    expect(loc('#raw')).to_have_value(get('examples/orchard.json').decode())
    loc('#apply').click()
    expect(loc('#fleet')).to_have_text('98')
    loc('#price').fill('8')
    loc('#price').press('Tab')
    expect(loc('#total')).to_have_text('1,679')
    assert len(requests)==count
    ctx.set_offline(False)
    assert all(m=='GET' and u.startswith(url) and u[len(url):] in WEB+[''] for m,u in requests),requests
    assert not errors,errors
    if width==1366:
        # Use the same browser network stack for verification. A separate
        # APIRequestContext can have different DNS and proxy routing.
        assets=ctx.new_page()
        for name in WEB:
            if name=='.nojekyll':
                continue
            resp=assets.goto(url+('' if name=='index.html' else name),wait_until='load')
            assert resp.ok and sha256(resp.body()).digest()==sha256(get(name)).digest(),name
        assets.close()
        assert not errors,errors
    ctx.close()
    print('PASS',width,height,'assets, layout, keyboard, both languages, price, repair, infeasibility, local import, downloads',flush=True)


if __name__=='__main__':
    if not __debug__:
        sys.exit('Assertions required')
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir()
    subprocess.run(['node','cli.mjs','export','examples/orchard.json','8',dest/'cli'],
                   cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    with website('--live' in sys.argv) as url, sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'))
        print(url,browser.version,flush=True)
        for dims in [(1366,900),(390,844),(320,720),(768,1024)]:
            exercise(browser,url,dest,*dims)
        browser.close()
