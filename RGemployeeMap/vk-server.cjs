'use strict';
// VK HR Tek widget service: Node.js 20+, single writer, HTTPS reverse proxy.
const fs=require('node:fs'), path=require('node:path');
const prefix='/RGemployeeMapVK/', api=prefix+'api/';
const VALIDATE_URL='https://ui.vkdoc.mail.ru/widget/access_token/validate';
const ID_TYPES=new Set(['email','personnal_number','person_guid']);
const {createStorage,validateLayout,makeReport,exactOrigin,isObj,fail,body,send}=require('./storage.cjs');
function canonicalId(type,id){
 if(typeof id!=='string'||id.length>256||!id.trim()||/[\u0000-\u001f\u007f]/.test(id))return '';
 return type==='email'?id.trim().toLowerCase():id.trim();
}
function createService({dir,mapOrigin,portalOrigin,clientId,widgetId,idType,adminIds=[],fetchImpl=globalThis.fetch,clock=Date.now,storage}){
 mapOrigin=exactOrigin(mapOrigin);portalOrigin=exactOrigin(portalOrigin);
 if(typeof clientId!=='string'||!clientId.trim()||typeof widgetId!=='string'||!widgetId.trim()||!ID_TYPES.has(idType))throw Error('Set VK_MAP_CLIENT_ID, VK_MAP_WIDGET_ID and VK_MAP_ID_TYPE');
 if(!Array.isArray(adminIds)||adminIds.some(v=>!canonicalId(idType,v)))throw Error('VK_MAP_ADMIN_IDS must be a JSON array of user identifiers');
 const admins=new Set(adminIds.map(v=>canonicalId(idType,v)));
 const data=storage||createStorage({dir});
 const workplacesFile=path.join(data.dir,'workplaces.json');
 const {read,atomic}=data;
 if(!fs.existsSync(workplacesFile))atomic(workplacesFile,[]);
 // Common UI is never directly served on the VK route. The authorized view is
 // made from the single canonical source; the runtime profile is a fixed server choice.
 const source=fs.readFileSync(path.join(__dirname,'RGmap.html'),'utf8'),marker="const RG_RUNTIME = 'legacy';";
 if(source.split(marker).length!==2)throw Error('Missing/duplicate deployment marker');
 const protectedHtml=source.replace(marker,"const RG_RUNTIME = 'vk';");
 function workplaces(){
  const rows=read(workplacesFile);if(!Array.isArray(rows))throw Error('Invalid workplaces registry');
  const keys=new Set();
  for(const r of rows){
   if(!isObj(r)||!ID_TYPES.has(r.idType)||!canonicalId(r.idType,r.id)||typeof r.seatCode!=='string'||!/^(-?\d+)\.\d{1,3}(?:\.\d{1,2}[ПP]?)?$/.test(r.seatCode))throw Error('Invalid workplace mapping');
   const key=r.idType+':'+canonicalId(r.idType,r.id);if(keys.has(key))throw Error('Duplicate workplace mapping');keys.add(key);
  }
  return rows;
 }
 workplaces();
 async function authenticate(req){
  const header=String(req.headers.authorization||''),match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header);
  if(!match||header.length>16384)fail(401,'Требуется токен VK HR Tek.','VK_TOKEN_INVALID');
  const token=match[1];let response;
  try{response=await fetchImpl(VALIDATE_URL,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({access_token:token}),redirect:'error',signal:AbortSignal.timeout(10000)})}
  catch{fail(503,'Сервис проверки VK HR Tek недоступен.','VK_VALIDATION_UNAVAILABLE')}
  if(response.body){try{await response.body.cancel()}catch{}}
  if(response.status===401||response.status===403)fail(401,'VK HR Tek отклонил токен.','VK_TOKEN_INVALID');
  if(response.status!==200)fail(503,'Сервис проверки VK HR Tek недоступен.','VK_VALIDATION_UNAVAILABLE');
  // Claims are read only AFTER UIService has validated the exact token.
  let claims;try{claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'))}catch{fail(401,'Некорректный JWT.','VK_TOKEN_INVALID')}
  const id=isObj(claims)&&canonicalId(idType,claims.id);
  if(!id||claims.clientId!==clientId||claims.widgetId!==widgetId||claims.idType!==idType)fail(403,'Токен выпущен для другого клиента, виджета или типа идентификатора.','VK_TOKEN_INVALID');
  const now=clock()/1000;
  if((claims.exp!==undefined&&(!Number.isFinite(claims.exp)||claims.exp<=now))||(claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now)))fail(401,'Срок действия токена истёк или ещё не начался.','VK_TOKEN_INVALID');
  return {id,idType,isAdmin:admins.has(id),actor:idType+':'+id};
 }
 function admin(identity){if(!identity.isAdmin)fail(403,'Нет прав администратора карты.','ADMIN_REQUIRED')}
 const publicFiles=new Map([['RGmap.html','text/html; charset=utf-8'],['dist/vk-auth.js','text/javascript; charset=utf-8']]);
 return async function handler(req,res){
  try{
   const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method;
   if(!p.startsWith(api)){
    const name=p.startsWith(prefix)?p.slice(prefix.length):'';
    if(m==='GET'&&name==='config')return send(res,200,{clientId,portalOrigin});
    if(m!=='GET'||!publicFiles.has(name))fail(404,'Не найдено');
    res.writeHead(200,{'Content-Type':publicFiles.get(name),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"frame-ancestors 'self' "+portalOrigin});
    return res.end(fs.readFileSync(path.join(__dirname,name==='RGmap.html'?'vk-gate.html':name)));
   }
   const endpoint=p.slice(api.length);
   if(req.headers['x-rg-map']!=='1'||(m!=='GET'&&req.headers.origin!==mapOrigin))fail(403,'Недопустимый источник запроса');
   const identity=await authenticate(req);
   if(m==='GET'&&endpoint==='session'){
    const seat=workplaces().find(r=>r.idType===idType&&canonicalId(idType,r.id)===identity.id);
    return send(res,200,{id:identity.id,idType,isAdmin:identity.isAdmin,seatCode:seat?.seatCode||''});
   }
   if(m==='GET'&&endpoint==='map')return send(res,200,{html:protectedHtml});
   if(m==='GET'&&endpoint==='layout'){const {version,layout}=data.state();return send(res,200,{version,layout})}
   if(m==='GET'&&endpoint==='export/layout'){admin(identity);const {version,layout}=data.state();return send(res,200,{version,layout})}
   if(m==='GET'&&endpoint==='export/html'){
    admin(identity);const d=data.state().layout;
    const json=JSON.stringify(d).replace(/</g,'\\u003c');
    const html=source.replace(/^const EMBEDDED_EDITOR_STATE = .*;$/m,()=> 'const EMBEDDED_EDITOR_STATE = '+json+';');
    if(html===source)throw Error('Missing export anchor');return send(res,200,{html});
   }
   if(m==='GET'&&endpoint==='layout/version')return send(res,200,{version:data.state().version});
   if(m==='GET'&&endpoint==='layout/history'){admin(identity);return send(res,200,data.history())}
   if(m==='PUT'&&endpoint==='layout'){admin(identity);const b=await body(req);admin(identity);return send(res,200,data.save(b?.base_version,b?.layout,identity.actor))}
   if(m==='POST'&&endpoint==='layout/restore'){admin(identity);const b=await body(req);admin(identity);return send(res,200,data.restore(b?.base_version,b?.version,identity.actor))}
   if(endpoint==='reports'&&m==='POST'){data.submitReport(await body(req),{actor:identity.actor,contact:idType==='email'?identity.id:''});return send(res,204,null)}
   if(endpoint==='reports'&&m==='GET'){admin(identity);return send(res,200,data.reports())}
   if(m==='PATCH'&&/^reports\/[A-Za-z0-9_-]{1,120}$/.test(endpoint)){admin(identity);const b=await body(req);admin(identity);data.reportStatus(endpoint.slice(8),b?.status,identity.actor);return send(res,204,null)}
   fail(404,'Не найдено');
  }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Ошибка серверного хранилища',...(e.code?{code:e.code}:{})});else res.end();if(!e.status)console.error('RG map storage error:',e.message)}
 };
}
module.exports={createService,validateLayout,makeReport,VALIDATE_URL};
