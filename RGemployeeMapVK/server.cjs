'use strict';
// VK HR Tek widget service: Node.js 20+, single writer, HTTPS reverse proxy.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const prefix='/RGemployeeMapVK/', api=prefix+'api/', MAX=12*1024*1024;
const VALIDATE_URL='https://ui.vkdoc.mail.ru/widget/access_token/validate';
const ID_TYPES=new Set(['email','personnal_number','person_guid']);
const floors=[-1,1,2,3,4,5,6,7,8,9,10,11,12,13];
const fail=(status,message,code)=>{throw Object.assign(new Error(message),{status,code})};
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
function validateLayout(d){
 if(!isObj(d)||d.schema!==2||!Number.isFinite(d.stamp)||!Array.isArray(d.floors)||d.floors.length!==floors.length||!Array.isArray(d.renames)||d.renames.length>10000)fail(400,'Некорректная структура планировки');
 for(const [k,v] of Object.entries({numberingRevision:39,assistantRevision:41,roomRevision:44,geometryRevision:63}))if(d[k]!==v)fail(400,'Неподдерживаемая ревизия планировки: '+k);
 const seen=new Set(),codes=new Set();
 for(const m of d.floors){
  if(!isObj(m)||!floors.includes(m.floor)||seen.has(m.floor)||!Array.isArray(m.outline)||m.outline.length<3||m.outline.length>2000||m.outline.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))fail(400,'Некорректный этаж');
  seen.add(m.floor);
  for(const k of ['rooms','walls','desks','zones','secretaries','plants','balconies','areaLabels','editorFurniture','printStations','editorFreeLabels','editorWallDoors','editorWallMeta'])if(m[k]!==undefined&&(!Array.isArray(m[k])||m[k].length>10000))fail(400,'Некорректный массив: '+k);
  for(const k of ['rooms','walls','desks','zones'])if(!Array.isArray(m[k]))fail(400,'Отсутствует массив: '+k);
  for(const p of [...m.desks,...(m.secretaries||[])]){
   if(!isObj(p)||typeof p.id!=='string'||!Number.isFinite(p.x)||!Number.isFinite(p.y))fail(400,'Некорректный объект рабочего места');
   if(p.code){if(typeof p.code!=='string'||p.code.length>24||Number(p.code.split('.')[0])!==m.floor||codes.has(p.code))fail(400,'Повторный или неверный код места');codes.add(p.code)}
  }
 }
 if(d.renames.some(p=>!Array.isArray(p)||p.length!==2||p.some(x=>typeof x!=='string'||x.length>24)))fail(400,'Некорректная перенумерация');
 return d;
}
function makeReport(p){
 if(!isObj(p)||!['seat','staff'].includes(p.type)||typeof p.id!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(p.id)||!text(p.comment,2000))fail(400,'Некорректное обращение');
 return {id:p.id,type:p.type,status:'open',createdAt:new Date().toISOString(),comment:text(p.comment,2000),contact:text(p.contact,160),wrongCode:p.type==='seat'?text(p.wrongCode,64):'',rightCode:p.type==='seat'?text(p.rightCode,64):'',seatCode:p.type==='staff'?text(p.seatCode,64):'',closedAt:''};
}
function checkedOrigin(value){
 try{const u=new URL(value);if(u.origin!==value||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))))throw Error();return value}catch{throw Error('Expected exact HTTPS origin without path or trailing slash')}
}
function canonicalId(type,id){
 if(typeof id!=='string'||id.length>256||!id.trim()||/[\u0000-\u001f\u007f]/.test(id))return '';
 return type==='email'?id.trim().toLowerCase():id.trim();
}
function createService({dir,mapOrigin,portalOrigin,clientId,widgetId,idType,adminIds=[],fetchImpl=globalThis.fetch,clock=Date.now}){
 mapOrigin=checkedOrigin(mapOrigin);portalOrigin=checkedOrigin(portalOrigin);
 if(typeof clientId!=='string'||!clientId.trim()||typeof widgetId!=='string'||!widgetId.trim()||!ID_TYPES.has(idType))throw Error('Set VK_MAP_CLIENT_ID, VK_MAP_WIDGET_ID and VK_MAP_ID_TYPE');
 if(!Array.isArray(adminIds)||adminIds.some(v=>!canonicalId(idType,v)))throw Error('VK_MAP_ADMIN_IDS must be a JSON array of user identifiers');
 const admins=new Set(adminIds.map(v=>canonicalId(idType,v)));
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const backups=path.join(dir,'backups');fs.mkdirSync(backups,{recursive:true,mode:0o700});
 const layoutFile=path.join(dir,'layout.json'),reportsFile=path.join(dir,'reports.json'),workplacesFile=path.join(dir,'workplaces.json');
 const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 function atomic(f,value){
  const tmp=f+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';let fd;
  try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(value,null,2),'utf8');fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,f)}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 function state(){const v=read(layoutFile);if(!isObj(v)||!Number.isSafeInteger(v.version)||v.version<1)throw Error('Invalid stored layout version');validateLayout(v.layout);return v}
 if(!fs.existsSync(layoutFile))atomic(layoutFile,{version:1,updated_at:new Date().toISOString(),updated_by:'initial',layout:validateLayout(read(path.join(__dirname,'layout.json')))});
 else{const current=read(layoutFile);if(current.schema===2)atomic(layoutFile,{version:1,updated_at:new Date().toISOString(),updated_by:'initial',layout:validateLayout(current)});}
 // This service owns the layout directory and runs with a single writer.
 const metadata=({version,updated_at,updated_by})=>({version,updated_at,updated_by});
 let current=metadata(state());
 const archiveDir=path.join(backups,'metadata');
 fs.mkdirSync(archiveDir,{recursive:true,mode:0o700});
 const archived=new Map();
 for(const name of fs.readdirSync(backups)){
  const match=/^layout-v(\d+)\.json$/.exec(name);
  if(!match||Number(match[1])>=current.version)continue;
  const metaFile=path.join(archiveDir,name);
  // Upgrade old backups once. An interrupted upgrade resumes on restart.
  if(!fs.existsSync(metaFile))atomic(metaFile,metadata(read(path.join(backups,name))));
  const row=read(metaFile);
  if(row.version!==Number(match[1]))throw Error('Invalid history metadata: '+name);
  archived.set(row.version,row);
 }
 const versions=[...archived.keys()].sort((a,b)=>a-b);
 if(!fs.existsSync(reportsFile))atomic(reportsFile,[]);
 if(!Array.isArray(read(reportsFile)))throw Error('Invalid reports storage');
 if(!fs.existsSync(workplacesFile))atomic(workplacesFile,[]);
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
 function save(baseVersion,layout,identity){
  if(baseVersion!==current.version)fail(409,'Конфликт версий планировки');
  validateLayout(layout);
  const old=state(),name='layout-v'+old.version+'.json';
  atomic(path.join(backups,name),old);
  atomic(path.join(archiveDir,name),current);
  const next={version:old.version+1,updated_at:new Date().toISOString(),updated_by:identity.actor,layout};atomic(layoutFile,next);
  archived.set(current.version,current);
  versions.push(current.version);
  current=metadata(next);
  return {version:current.version};
 }
 function history(params){
  if(!params.has('limit')&&!params.has('before'))return [current,...versions.slice().reverse().map(v=>archived.get(v))];
  const limit=Number(params.get('limit')??25),before=Number(params.get('before')??Infinity);
  if(!Number.isInteger(limit)||limit<1||limit>100||(params.has('before')&&(!Number.isSafeInteger(before)||before<1)))fail(400,'Некорректная страница истории');
  const items=current.version<before?[current]:[];
  let low=0,high=versions.length;
  while(low<high){
   const mid=Math.floor((low+high)/2);
   if(versions[mid]<before)low=mid+1;else high=mid;
  }
  let i=low-1;
  while(i>=0&&items.length<limit)items.push(archived.get(versions[i--]));
  return {items,nextBefore:i>=0?items.at(-1).version:null};
 }
 async function body(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'Требуется JSON');
  let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>MAX)fail(413,'Файл слишком большой');parts.push(chunk)}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{fail(400,'Некорректный JSON')}
 }
 function send(res,status,value){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(status===204?'':JSON.stringify(value));
 }
 const publicFiles=new Map([['RGmap.html','text/html; charset=utf-8'],['dist/vk-auth.js','text/javascript; charset=utf-8']]);
 return async function handler(req,res){
  try{
   const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method;
   if(!p.startsWith(api)){
    const name=p.startsWith(prefix)?p.slice(prefix.length):'';
    if(m==='GET'&&name==='config')return send(res,200,{clientId,portalOrigin});
    if(m!=='GET'||!publicFiles.has(name))fail(404,'Не найдено');
    res.writeHead(200,{'Content-Type':publicFiles.get(name),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"frame-ancestors 'self' "+portalOrigin});
    return res.end(fs.readFileSync(path.join(__dirname,name)));
   }
   const endpoint=p.slice(api.length);
   if(req.headers['x-rg-map']!=='1'||(m!=='GET'&&req.headers.origin!==mapOrigin))fail(403,'Недопустимый источник запроса');
   const identity=await authenticate(req);
   if(m==='GET'&&endpoint==='session'){
    const seat=workplaces().find(r=>r.idType===idType&&canonicalId(idType,r.id)===identity.id);
    return send(res,200,{id:identity.id,idType,isAdmin:identity.isAdmin,seatCode:seat?.seatCode||''});
   }
   if(m==='GET'&&endpoint==='map')return send(res,200,{html:fs.readFileSync(path.join(__dirname,'private','map-app.html'),'utf8')});
   if(m==='GET'&&endpoint==='layout'){const {version,layout}=state();return send(res,200,{version,layout})}
   if(m==='GET'&&endpoint==='export/layout'){admin(identity);const {version,layout}=state();return send(res,200,{version,layout})}
   if(m==='GET'&&endpoint==='export/html'){
    admin(identity);const d=state().layout,source=fs.readFileSync(path.join(__dirname,'private','offline-template.html'),'utf8');
    const json=JSON.stringify(d).replace(/</g,'\\u003c');
    const html=source.replace(/^const EMBEDDED_EDITOR_STATE = .*;$/m,()=> 'const EMBEDDED_EDITOR_STATE = '+json+';');
    if(html===source)throw Error('Missing export anchor');return send(res,200,{html});
   }
   if(m==='GET'&&endpoint==='layout/version')return send(res,200,{version:current.version});
   if(m==='GET'&&endpoint==='layout/history'){admin(identity);return send(res,200,history(url.searchParams))}
   if(m==='PUT'&&endpoint==='layout'){admin(identity);const b=await body(req);admin(identity);return send(res,200,save(b?.base_version,b?.layout,identity))}
   if(m==='POST'&&endpoint==='layout/restore'){
    admin(identity);const b=await body(req);admin(identity);if(!Number.isSafeInteger(b?.version)||b.version<1)fail(400,'Неверная версия');
    const f=path.join(backups,'layout-v'+b.version+'.json');if(!fs.existsSync(f))fail(404,'Версия не найдена');return send(res,200,save(b.base_version,read(f).layout,identity))
   }
   if(endpoint==='reports'&&m==='POST'){
    const r=makeReport(await body(req)),rows=read(reportsFile);r.submittedBy=identity.actor;if(idType==='email'&&!r.contact)r.contact=identity.id;const existing=rows.find(x=>x.id===r.id);if(existing&&existing.submittedBy!==identity.actor)fail(409,'Идентификатор обращения уже используется');
    if(!rows.some(x=>x.id===r.id)){if(rows.length>=100000)fail(507,'Хранилище заполнено');rows.unshift(r);atomic(reportsFile,rows)}
    return send(res,204,null);
   }
   if(endpoint==='reports'&&m==='GET'){admin(identity);return send(res,200,read(reportsFile))}
   if(m==='PATCH'&&/^reports\/[A-Za-z0-9_-]{1,120}$/.test(endpoint)){
    admin(identity);const b=await body(req);admin(identity);if(!['open','closed'].includes(b?.status))fail(400,'Неверный статус');
    const rows=read(reportsFile),r=rows.find(x=>x.id===endpoint.slice(8));if(!r)fail(404,'Обращение не найдено');r.status=b.status;r.closedAt=b.status==='closed'?new Date().toISOString():'';r.closedBy=b.status==='closed'?identity.actor:'';atomic(reportsFile,rows);return send(res,204,null)
   }
   fail(404,'Не найдено');
  }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Ошибка серверного хранилища',...(e.code?{code:e.code}:{})});else res.end();if(!e.status)console.error('RG map storage error:',e.message)}
 };
}
if(require.main===module){
 const dir=process.env.VK_MAP_DATA_DIR;if(!dir||!path.isAbsolute(dir))throw Error('Set VK_MAP_DATA_DIR to an absolute private directory outside the web root.');
 const rel=path.relative(__dirname,path.resolve(dir));if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('VK_MAP_DATA_DIR must be outside the package.');
 if(!fs.existsSync(path.join(__dirname,'dist','vk-auth.js')))throw Error('Build WidgetSDK bundle first: npm install && npm run build');
 const handler=createService({dir,mapOrigin:process.env.VK_MAP_ORIGIN,portalOrigin:process.env.VK_PORTAL_ORIGIN,clientId:process.env.VK_MAP_CLIENT_ID,widgetId:process.env.VK_MAP_WIDGET_ID,idType:process.env.VK_MAP_ID_TYPE,adminIds:JSON.parse(process.env.VK_MAP_ADMIN_IDS||'[]')});
 const server=http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=15000;
 server.listen(Number(process.env.VK_MAP_PORT||8081),'127.0.0.1',()=>console.log('VK HR Tek map service listening on loopback'));
}
module.exports={createService,validateLayout,makeReport,VALIDATE_URL};