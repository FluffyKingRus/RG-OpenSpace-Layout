import * as SDK from '@vk-hr-tek/external-sdk';
// The documentation specifies VKHRTekSDK({clientId, origin}). Actual export shape must be checked against the supplied package.
const VKHRTekSDK=SDK.VKHRTekSDK??SDK.default?.VKHRTekSDK??SDK.default;
const status=document.getElementById('vk-status'),retry=document.getElementById('vk-retry');
retry.onclick=()=>location.reload();
async function request(path,token){
 const response=await fetch(new URL(path,location.href),{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token,'X-RG-Map':'1'}:{})},signal:AbortSignal.timeout(30000)});
 if(!response.ok){const err=await response.json().catch(()=>({}));throw Error(err.error||'HTTP '+response.status)}
 return response.json();
}
async function boot(){
 if(window.parent===window)throw Error('Откройте виджет из корпоративного портала VK HR Tek.');
 if(typeof VKHRTekSDK!=='function')throw Error('Не удалось загрузить WidgetSDK. Проверьте согласованную версию пакета.');
 const config=await request('./config');
 const sdk=new VKHRTekSDK({clientId:config.clientId,origin:config.portalOrigin});
 let timeout;
 const result=await Promise.race([sdk.init(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('VK HR Tek не передал токен. Проверьте регистрацию виджета.')),20000)})]).finally(()=>clearTimeout(timeout));
 const token=result?.accessToken;
 if(typeof token!=='string'||!token)throw Error('WidgetSDK не вернул accessToken.');
 status.textContent='Проверяем доступ…';
 const identity=await request('./api/session',token);
 const payload=await request('./api/map',token);
 if(typeof payload.html!=='string')throw Error('Сервер не вернул интерфейс карты.');
 const parsed=new DOMParser().parseFromString(payload.html,'text/html');
 const scripts=parsed.querySelectorAll('script');
 if(scripts.length!==1||scripts[0].src)throw Error('Неверный формат интерфейса карты.');
 const source=scripts[0].textContent;scripts[0].remove();
 window.__RG_VK_BOOT={token,identity};
 document.documentElement.lang=parsed.documentElement.lang||'ru';
 document.head.replaceWith(document.importNode(parsed.head,true));
 document.body.replaceWith(document.importNode(parsed.body,true));
 const script=document.createElement('script');script.textContent=source;document.body.append(script);
}
boot().catch(err=>{status.textContent=err.message||'Не удалось подключиться к VK HR Tek.';retry.hidden=false;});
// No token in URL, cookies, localStorage or logs. Reload re-initializes WidgetSDK.