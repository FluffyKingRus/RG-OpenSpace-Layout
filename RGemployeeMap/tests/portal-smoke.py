from playwright.sync_api import sync_playwright,expect
import json,urllib.request,os,time,socket,tempfile,subprocess,sys
from urllib.parse import urlparse,parse_qs
from pathlib import Path
# The test only uses the repository's seed layout and a temporary directory.
ROOT=Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
origin=f'http://127.0.0.1:{port}'; BASE=origin+'/RGemployeeMap/'
work=tempfile.TemporaryDirectory(prefix='rg73-ui-'); out=Path(os.environ.get('RG_MAP_SCREENSHOTS',work.name));out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(ROOT/'server.cjs')],cwd=ROOT,env={**os.environ,'RG_MAP_DATA_DIR':work.name,'RG_MAP_ADMIN_PASSWORD':'test-rg73-password','RG_MAP_ORIGIN':origin,'RG_MAP_PORT':str(port)})
import atexit
@atexit.register
def cleanup():
    server.terminate();server.wait(timeout=5);work.cleanup()
for _ in range(100):
    try:
        urllib.request.urlopen(BASE+'api/layout/version',timeout=.5).close();break
    except OSError:time.sleep(.05)
else:raise RuntimeError('Test server unavailable')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 ctx=b.new_context(viewport={'width':1366,'height':768}); page=ctx.new_page(); errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(BASE+'portal-demo.html');page.locator('.link').first.click();f=page.frame_locator('iframe');expect(f.locator('#windowBar')).to_be_visible();expect(f.locator('#rgDataNotice')).to_be_hidden(timeout=15000)
 # Verify fixed controls remain at top while scrolling inside the iframe.
 f.locator('#employeeSearch').fill('?admin=1');f.locator('#searchForm button[type=submit]').click();expect(f.locator('#adminLogin')).to_be_visible();expect(f.locator('#loginDemoNote')).to_be_hidden();page.frames[1].evaluate('window.scrollTo(0,0)');page.screenshot(path=str(out/'rg73-login.png'));header=f.locator('#windowBar'); prior=header.bounding_box(); iframe=page.frames[1]; iframe.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)');page.wait_for_timeout(200);after=header.bounding_box();assert abs(prior['y']-after['y'])<2,(prior,after)
 f.locator('#adminPassword').fill('wrong-password');f.locator('#loginSubmit').click();expect(f.locator('#loginError')).to_contain_text('Неверный пароль')
 f.locator('#adminPassword').fill('test-rg73-password');f.locator('#loginSubmit').click();expect(f.locator('#adminPanel')).to_be_visible();expect(f.locator('#adminConnection')).to_contain_text('Сервер · v1');expect(f.locator('#adminStatsPanel')).to_be_hidden()
 page.frames[1].evaluate('window.scrollTo(0,0)');page.screenshot(path=str(out/'rg73-admin.png')); f.locator('#adminStatsOpen').click();expect(f.locator('#adminStatsPanel')).to_be_visible();expect(f.locator('#statOccupied')).to_have_text('—');assert f.locator('#reportsOpen').count()==0;f.locator('#adminStatsOpen').click()
 # Independent browser opens a synthetic draft; intercept it before external HTTP.
 gctx=b.new_context(viewport={'width':1150,'height':720});gctx.route('https://e.mail.ru/compose**',lambda route:route.fulfill(status=200,content_type='text/html',body='<title>Mock compose</title>'));guest=gctx.new_page();guest.on('pageerror',lambda e:errs.append(str(e)));guest.goto(BASE+'RGmap.html?seat=6.82');expect(guest.locator('#rgDataNotice')).to_be_hidden(timeout=15000)
 guest.locator('#reportOpen').click();expect(guest.locator('#reportMode')).to_contain_text('VK Почте');guest.locator('#reportSend').click();expect(guest.locator('#reportStatus')).to_contain_text('Добавьте комментарий');guest.locator('#reportWrong').fill('6.82');guest.locator('#reportRight').fill('6.83');guest.locator('#reportSeatComment').fill('Проверка + & #\nСтрока 2')
 with gctx.expect_page() as opened:guest.locator('#reportSend').click()
 mail=opened.value;mail.wait_for_load_state();q=parse_qs(urlparse(mail.url).query);assert q['To']==['nsd@rushydro.ru'];assert 'Неправильный номер' in q['Subject'][0];assert '6.82' in q['Body'][0] and '6.83' in q['Body'][0] and 'Проверка + & #\nСтрока 2' in q['Body'][0];assert mail.evaluate('window.opener === null');mail.close();expect(guest.locator('#reportCopy')).to_be_visible();expect(guest.locator('#reportSeatComment')).to_have_value('Проверка + & #\nСтрока 2');assert not (Path(work.name)/'reports.json').exists();guest.locator('#reportCancel').click()
 # Save real UI edit through the editor, and wait for other open client's version poll.
 f.locator('#ed-label-open').click();expect(f.locator('#ed-bar')).to_be_visible();f.locator('#ed-ladd').click();
 # choose the mapped first visible desk group within the edited view.
 frame=page.frames[1]; coord=frame.evaluate('''() => { const s=document.getElementById('map'); const r=s.getBoundingClientRect();const el=[...s.querySelectorAll('[data-seat-code]')].map(e=>e.getBoundingClientRect()).find(x=>x.width>0&&x.height>0&&x.left>r.left+10&&x.right<r.right-10&&x.top>r.top+10&&x.bottom<r.bottom-10);return el?{x:(el.left+el.right)/2-r.left,y:(el.top+el.bottom)/2-r.top}:null}''');assert coord, 'no visible desk';f.locator('#map').click(position=coord);expect(f.locator('#ed-ltext')).to_be_visible();f.locator('#ed-ltext').fill('RG73 TEST LABEL');f.locator('#ed-ltext-save').click();f.locator('#ed-save').click();expect(f.locator('#adminPanel')).to_be_visible(timeout=15000);expect(f.locator('#adminConnection')).to_contain_text('v2');
 state=json.load(urllib.request.urlopen(BASE+'api/layout'));assert state['version']==2 and any(o['name']=='RG73 TEST LABEL' for m in state['layout']['floors'] for o in m.get('editorFreeLabels',[])), 'label not persisted'
 # guest map already open, must reload changed layout automatically without manual refresh
 guest.wait_for_function("typeof rgLayout!=='undefined' && rgLayout.version===2",timeout=25000);assert guest.evaluate('rgLayout.version')==2
 expect(guest.locator('#rgDataNotice')).to_be_hidden();assert not errs,errs
 page.screenshot(path=str(out/'rg73-admin-saved.png'))
 # A renamed/re-written HTML URL must still use the server API, rather than silently fall into demo.
 alias=gctx.new_page(); alias.route('**/SiteAssets/Map.aspx*',lambda route:route.fulfill(status=200,content_type='text/html',body=(ROOT/'RGmap.html').read_text())); alias.goto(origin+'/SiteAssets/Map.aspx?seat=6.82'); expect(alias.locator('#rgDataNotice')).to_be_hidden(timeout=15000); assert alias.evaluate('RG_FILE_SERVER && rgLayout.version === 2')
 # An inaccessible API is a clearly marked failure, never a successful local submission.
 offline=gctx.new_page();offline.route('**/RGemployeeMap/api/**',lambda route:route.abort());offline.goto(BASE+'RGmap.html');expect(offline.locator('#rgDataNotice')).to_contain_text('Серверное хранилище недоступно');assert offline.evaluate('RG_FILE_SERVER && !rgLayout.ready');offline.locator('#reportOpen').click();offline.locator('#reportSeatComment').fill('offline test');withdraft=offline.evaluate('supportDraft()');assert 'offline test' in withdraft['body'];expect(offline.locator('#reportSeatComment')).to_have_value('offline test');offline.close();alias.close()
 page.close();guest.close();b.close();print('PASS: fixed header; secure login; collapsed stats; support compose without server queue; real label edit; live refresh to v2; renamed URL; offline fail-closed; no console exceptions')
