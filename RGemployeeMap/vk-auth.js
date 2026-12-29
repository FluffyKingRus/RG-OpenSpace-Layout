import * as SDK from '@vk-hr-tek/external-sdk';
// Confirm the actual export shape with the agreed private SDK package.
const VKHRTekSDK=SDK.VKHRTekSDK??SDK.default?.VKHRTekSDK??SDK.default;
const status=document.getElementById('vk-status'),retry=document.getElementById('vk-retry');
retry.onclick=()=>location.reload();
async function request(path,token){
 const response=await fetch(new URL(path,location.href),{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token,'X-RG-Map':'1'}:{})},signal:AbortSignal.timeout(30000)});
 if(!response.ok){const err=await response.json().catch(()=>({}));throw Error(err.error||'HTTP '+response.status)}
 return response.json();
}
const params=new URLSearchParams(location.search);
// A direct top-level visit has no documented VK SDK parent. Only a new tab
// explicitly opened by our authenticated same-origin iframe can receive its
// already validated credential. No JWT in URLs, cookies, or storage.
function receiveTabToken(){
 if(params.get('rgTab')!=='1'||!window.opener)throw Error('Откройте виджет из корпоративного портала VK HR Tek. Для отдельной вкладки используйте кнопку в виджете.');
 const opener=window.opener,nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 return new Promise((resolve,reject)=>{
  const finish=(err,token)=>{clearTimeout(timer);window.removeEventListener('message',onMessage);if(err)reject(err);else{window.opener=null;resolve(token)}};
  const onMessage=e=>{
   if(e.origin!==location.origin||e.source!==opener||e.data?.type!=='rg-vk-tab-token'||e.data?.nonce!==nonce||typeof e.data?.token!=='string')return;
   finish(null,e.data.token);
  };
  const timer=setTimeout(()=>finish(Error('Сессия новой вкладки не получена. Снова откройте карту из портала.')),15000);
  window.addEventListener('message',onMessage);
  opener.postMessage({type:'rg-vk-tab-ready',nonce},location.origin);
 });
}
function openAuthenticatedTab(seat,token){
 const url=new URL(location.pathname,location.origin);
 if(seat)url.searchParams.set('seat',seat);
 url.searchParams.set('rgTab','1');
 const child=window.open(url.href,'_blank');
 if(!child)throw Error('Браузер или портал запретил открытие новой вкладки.');
 const clean=()=>{clearTimeout(timer);window.removeEventListener('message',onMessage)};
 const onMessage=e=>{
  if(e.origin!==location.origin||e.source!==child||e.data?.type!=='rg-vk-tab-ready'||!/^[a-f0-9]{32}$/.test(e.data?.nonce||''))return;
  child.postMessage({type:'rg-vk-tab-token',nonce:e.data.nonce,token},location.origin);
  clean();
 };
 const timer=setTimeout(clean,20000);
 window.addEventListener('message',onMessage);
}
async function boot(){
 let token;
 if(window.parent===window)token=await receiveTabToken();
 else{
  if(typeof VKHRTekSDK!=='function')throw Error('Не удалось загрузить WidgetSDK. Проверьте согласованную версию пакета.');
  const config=await request('./config');
  const sdk=new VKHRTekSDK({clientId:config.clientId,origin:config.portalOrigin});
  let timeout;
  const result=await Promise.race([sdk.init(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('VK HR Tek не передал токен. Проверьте регистрацию виджета.')),20000)})]).finally(()=>clearTimeout(timeout));
  token=result?.accessToken;
 }
 if(typeof token!=='string'||!token)throw Error('WidgetSDK не вернул accessToken.');
 status.textContent='Проверяем доступ…';
 const identity=await request('./api/session',token);
 const payload=await request('./api/map',token);
 if(typeof payload.html!=='string')throw Error('Сервер не вернул интерфейс карты.');
 const parsed=new DOMParser().parseFromString(payload.html,'text/html');
 const scripts=parsed.querySelectorAll('script');
 if(scripts.length!==1||scripts[0].src)throw Error('Неверный формат интерфейса карты.');
 const source=scripts[0].textContent;scripts[0].remove();
 window.__RG_VK_BOOT={token,identity,openTab:seat=>openAuthenticatedTab(seat,token)};
 document.documentElement.lang=parsed.documentElement.lang||'ru';
 document.head.replaceWith(document.importNode(parsed.head,true));
 document.body.replaceWith(document.importNode(parsed.body,true));
 const script=document.createElement('script');script.textContent=source;document.body.append(script);
}
boot().catch(err=>{status.textContent=err.message||'Не удалось подключиться к VK HR Tek.';retry.hidden=false;});
// The top-level page validates the handed-off token again against the backend.
