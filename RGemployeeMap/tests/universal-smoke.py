"""Browser integration for both host modes, using fake SDK and validator only."""
from pathlib import Path
import atexit,json,os,subprocess
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[2]
server=subprocess.Popen(['node',str(Path(__file__).with_name('universal-server.cjs'))],stdout=subprocess.PIPE,text=True,cwd=ROOT)
@atexit.register
def cleanup():
    server.terminate();server.wait(timeout=10)
config=json.loads(server.stdout.readline())
origin,portal=config['widgetOrigin'],config['portalOrigin']
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(viewport={'width':1400,'height':1000})
    ctx.route('https://e.mail.ru/compose**',lambda route:route.fulfill(status=200,content_type='text/html',body='<title>Mock compose</title>'))
    errors=[]
    ctx.on('page',lambda pg:pg.on('pageerror',lambda e:errors.append(str(e))))
    def open_frame(mode,role='user',admin=False):
        page=ctx.new_page()
        page.goto(portal+'/?mode='+mode+'&role='+role+('&admin=1' if admin else ''))
        frame=page.frame_locator('#mapframe')
        expect(frame.locator('#windowBar')).to_be_visible(timeout=15000)
        expect(frame.locator('#rgDataNotice')).to_be_hidden(timeout=15000)
        page.frames[1].wait_for_function("typeof selectedCode!=='undefined' && selectedCode==='6.167'")
        return page,frame
    def measure(f):
        return f.evaluate("""() => {const e=document.getElementById('map'),r=e.getBoundingClientRect();return {width:r.width,height:r.height,w:innerWidth,h:innerHeight,horizontal:document.documentElement.scrollWidth>innerWidth+1,selected:selectedCode,floor,zoom:document.getElementById('zoom').textContent,view:e.getAttribute('viewBox')}}""")
    def resize_frame(page,w,h):
        page.locator('#mapframe').evaluate("(frame,size)=>{frame.style.width=size.w+'px';frame.style.height=size.h+'px'}",{'w':w,'h':h})
        page.wait_for_timeout(550)
    # Legacy fixed frame (not the modal): exact cross-origin host dimensions.
    old,f=open_frame('legacy');oldframe=old.frames[1];small=measure(oldframe)
    assert small['w']==720 and small['h']==420 and not small['horizontal'] and small['selected']=='6.167',small
    expect(f.locator('#windowClose')).to_be_hidden()
    resize_frame(old,1120,790);large=measure(oldframe)
    assert large['width']>small['width'] and large['height']>small['height'] and large['selected']=='6.167' and not large['horizontal'],(small,large)
    resize_frame(old,390,300);short=measure(oldframe)
    assert not short['horizontal'] and short['height']>=160 and short['selected']=='6.167',short
    print('Legacy fixed frame:',small,large,short,flush=True)
    # Standalone legacy URL also fills the tab and retains focus after resize.
    tab=ctx.new_page();tab.goto(origin+'/RGemployeeMap/RGmap.html?seat=6.167');expect(tab.locator('#rgDataNotice')).to_be_hidden();tab.wait_for_function("selectedCode==='6.167'")
    a=measure(tab);tab.set_viewport_size({'width':650,'height':480});tab.wait_for_timeout(500);b=measure(tab)
    assert a['height']>b['height'] and a['width']>b['width'] and b['selected']=='6.167' and not b['horizontal'],(a,b)
    # VK real HTTP auth with simulated SDK; direct URL cannot bypass via query flags.
    direct=ctx.new_page();direct.goto(origin+'/RGemployeeMapVK/RGmap.html?seat=6.167&demo=1&admin=1')
    expect(direct.locator('#vk-status')).to_contain_text('Откройте виджет из корпоративного портала')
    assert direct.locator('#map').count()==0
    vkpage,vf=open_frame('vk-alias');vframe=vkpage.frames[1]
    assert vframe.evaluate("RG_VK && RG_FILE_SERVER && !RG_LOCAL_DEMO && !rgState.isAdmin")
    expect(vf.locator('#adminLogin')).to_be_hidden()
    vf.locator('#employeeSearch').fill('?admin=1');vf.locator('#searchForm button[type=submit]').click();expect(vf.locator('#status')).to_contain_text('Нет прав администратора')
    expect(vf.locator('#adminPanel')).to_be_hidden()
    vf.locator('#employeeSearch').fill('6.167');vf.locator('#searchForm button[type=submit]').click()
    resize_frame(vkpage,1180,820);vlarge=measure(vframe)
    resize_frame(vkpage,450,360);vsmall=measure(vframe)
    assert vlarge['width']>vsmall['width'] and vlarge['height']>vsmall['height'] and not vsmall['horizontal'] and vsmall['selected']=='6.167',(vlarge,vsmall)
    print('VK fixed frame:',vlarge,vsmall,flush=True)
    # Authenticated popup, where the parent is the already authenticated same-origin widget.
    with ctx.expect_page(timeout=10000) as opened:
        vf.locator('#windowNewTab').click()
    popup=opened.value
    expect(popup.locator('#windowBar')).to_be_visible(timeout=15000)
    expect(popup.locator('#rgDataNotice')).to_be_hidden(timeout=15000)
    popup.wait_for_function("selectedCode==='6.167'")
    assert popup.evaluate("RG_VK && window.opener===null && !rgState.isAdmin && !location.search.includes('testsignature')")
    assert 'rgTab=1' in popup.url and 'seat=6.167' in popup.url
    plarge=measure(popup);popup.set_viewport_size({'width':480,'height':440});popup.wait_for_timeout(600);psmall=measure(popup)
    assert plarge['height']>psmall['height'] and psmall['selected']=='6.167' and not psmall['horizontal'],(plarge,psmall)
    print('VK new tab:',plarge,psmall,flush=True)
    # Both embedded modes open real new browser tabs with synthetic compose URLs.
    for frame,comment in [(old.frame_locator('#mapframe'),'Synthetic legacy'),(vf,'Проверка VK')]:
        frame.locator('#reportOpen').click();frame.locator('#reportTabStaff').click();frame.locator('#reportStaffCode').fill('6.167');frame.locator('#reportStaffComment').fill(comment)
        with ctx.expect_page() as opened:frame.locator('#reportSend').click()
        mail=opened.value;mail.wait_for_load_state();q=parse_qs(urlparse(mail.url).query);assert q['To']==['nsd@rushydro.ru'] and comment in q['Body'][0] and '6.167' in q['Body'][0] and 'Новый сотрудник' in q['Subject'][0];assert mail.evaluate('window.opener === null');assert 'testsignature' not in mail.url;mail.close();expect(frame.locator('#reportCopy')).to_be_visible();frame.locator('#reportCancel').click()
    ad,af=open_frame('vk','admin',True);expect(af.locator('#adminPanel')).to_be_visible();expect(af.locator('#adminStatsPanel')).to_be_hidden()
    af.locator('#adminStatsOpen').click();expect(af.locator('#adminStatsPanel')).to_be_visible();expect(af.locator('#statOccupied')).to_have_text('—');assert af.locator('#reportsOpen').count()==0;af.locator('#adminStatsOpen').click()
    # Perform an actual VK author-authorized editor save; the open legacy
    # iframe must receive the new version without reloading the document.
    resize_frame(ad,1180,820)
    af.locator('#ed-label-open').click();expect(af.locator('#ed-bar')).to_be_visible();af.locator('#ed-ladd').click()
    coord=ad.frames[1].evaluate('''() => {const s=document.getElementById('map');const r=s.getBoundingClientRect();const el=[...s.querySelectorAll('[data-seat-code]')].map(e=>e.getBoundingClientRect()).find(x=>x.width>0&&x.height>0&&x.left>r.left+10&&x.right<r.right-10&&x.top>r.top+10&&x.bottom<r.bottom-10);return el?{x:(el.left+el.right)/2-r.left,y:(el.top+el.bottom)/2-r.top}:null}''')
    assert coord,'No visible desk in edit viewport'
    af.locator('#map').click(position=coord);expect(af.locator('#ed-ltext')).to_be_visible()
    af.locator('#ed-ltext').fill('RG75 cross-portal test');af.locator('#ed-ltext-save').click();af.locator('#ed-save').click()
    expect(af.locator('#adminPanel')).to_be_visible(timeout=15000);expect(af.locator('#adminConnection')).to_contain_text('v2')
    oldframe.wait_for_function('rgLayout.version===2',timeout=25000)
    print('VK edit propagated to the already-open legacy iframe (version 2)',flush=True)
    af.locator('#closeAdmin').click();expect(af.locator('#adminPanel')).to_be_hidden();assert ad.frames[1].evaluate("rgState.isAdmin && !!rgFile.token")
    # Revocation fails closed. Revalidate on explicit focus/refresh.
    ctx.request.get(origin+'/test/revoke');ad.frames[1].evaluate('refreshFileLayout()');expect(af.locator('#vk-session-lock')).to_be_visible(timeout=15000);assert ad.frames[1].evaluate("!rgFile.token && !rgState.isAdmin")
    assert not errors,errors
    browser.close();print('PASS: responsive legacy and VK frames/tabs; authenticated popup; direct launch fails closed; support compose in both frames, no inbox, and token revocation.',flush=True)
