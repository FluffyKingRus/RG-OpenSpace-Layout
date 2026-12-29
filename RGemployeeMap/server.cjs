'use strict';
// Reference service: Node.js 20+, single process, behind authenticated corporate HTTPS reverse proxy.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const prefix='/RGemployeeMap/', api=prefix+'api/', MAX=12*1024*1024;
const floors=[-1,1,2,3,4,5,6,7,8,9,10,11,12,13];
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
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
function exactOrigin(value){
 try{const u=new URL(value);if(u.origin!==value||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Error();return value}
 catch{throw Error('Set exact corporate HTTPS origin (without path/trailing slash).')}
}
function createService({dir,password,origin,portalOrigin=origin,clock=Date.now}){
 if(typeof password!=='string'||password.length<12)throw Error('Set RG_MAP_ADMIN_PASSWORD (at least 12 characters).');
 origin=exactOrigin(origin);portalOrigin=exactOrigin(portalOrigin);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const backups=path.join(dir,'backups');fs.mkdirSync(backups,{recursive:true,mode:0o700});
 const layoutFile=path.join(dir,'layout.json'),reportsFile=path.join(dir,'reports.json');
 const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 function atomic(f,value){
  const tmp=f+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';let fd;
  try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(value,null,2),'utf8');fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,f)}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 function state(){const v=read(layoutFile);if(!isObj(v)||!Number.isSafeInteger(v.version)||v.version<1)throw Error('Invalid stored layout version');validateLayout(v.layout);return v}
 if(!fs.existsSync(layoutFile))atomic(layoutFile,{version:1,updated_at:new Date().toISOString(),updated_by:'initial',layout:validateLayout(read(path.join(__dirname,'layout.json')))});
 else{const current=read(layoutFile);if(current.schema===2)atomic(layoutFile,{version:1,updated_at:new Date().toISOString(),updated_by:'initial',layout:validateLayout(current)});else state()}
 if(!fs.existsSync(reportsFile))atomic(reportsFile,[]);
 if(!Array.isArray(read(reportsFile)))throw Error('Invalid reports storage');
 const tokens=new Map();let attempts=[];
 const passwordHash=crypto.createHash('sha256').update(password).digest();
 function login(value){
  const now=clock();attempts=attempts.filter(t=>now-t<300000);
  if(attempts.length>=10)fail(429,'Слишком много попыток. Повторите позже.');
  const hash=crypto.createHash('sha256').update(typeof value==='string'?value.slice(0,1024):'').digest();
  if(!crypto.timingSafeEqual(hash,passwordHash)){attempts.push(now);fail(401,'Неверный пароль.')}
  for(const [k,t] of tokens)if(t<=now)tokens.delete(k);
  if(tokens.size>=100)fail(429,'Слишком много административных сессий.');
  const token=crypto.randomBytes(32).toString('hex');tokens.set(token,now+30*60*1000);return {token,expires_in:1800};
 }
 function admin(req){
  const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
  if(!token||!tokens.has(token)||tokens.get(token)<=clock()){tokens.delete(token);fail(401,'Войдите в административную панель повторно.')}
  return token;
 }
 function save(baseVersion,layout){
  const old=state();if(baseVersion!==old.version)fail(409,'Конфликт версий планировки');
  validateLayout(layout);
  atomic(path.join(backups,'layout-v'+old.version+'.json'),old);
  const next={version:old.version+1,updated_at:new Date().toISOString(),updated_by:'administrator',layout};atomic(layoutFile,next);return {version:next.version};
 }
 function history(){
  const rows=[state(),...fs.readdirSync(backups).filter(n=>/^layout-v\d+\.json$/.test(n)).map(n=>read(path.join(backups,n)))];
  return rows.sort((a,b)=>b.version-a.version).map(({version,updated_at,updated_by})=>({version,updated_at,updated_by}));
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
 const publicFiles=new Map([['RGmap.html','text/html; charset=utf-8'],['portal-seat-link.js','text/javascript; charset=utf-8'],['portal-demo.html','text/html; charset=utf-8']]);
 return async function handler(req,res){
  try{
   const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method;
   if(!p.startsWith(api)){
    const name=p.startsWith(prefix)?p.slice(prefix.length):'';
    if(m!=='GET'||!publicFiles.has(name))fail(404,'Не найдено');
    res.writeHead(200,{'Content-Type':publicFiles.get(name),'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"frame-ancestors 'self'"+(portalOrigin===origin?'':' '+portalOrigin)});
    return res.end(fs.readFileSync(path.join(__dirname,name)));
   }
   const endpoint=p.slice(api.length);
   if(m!=='GET'&&(req.headers.origin!==origin||req.headers['x-rg-map']!=='1'))fail(403,'Недопустимый источник запроса');
   if(m==='POST'&&endpoint==='login'){const b=await body(req);return send(res,200,login(b?.password))}
   if(m==='POST'&&endpoint==='logout'){const t=admin(req);tokens.delete(t);return send(res,204,null)}
   if(m==='GET'&&endpoint==='layout')return send(res,200,state());
   if(m==='GET'&&endpoint==='layout/version')return send(res,200,{version:state().version});
   if(m==='GET'&&endpoint==='layout/history'){admin(req);return send(res,200,history())}
   if(m==='PUT'&&endpoint==='layout'){admin(req);const b=await body(req);admin(req);return send(res,200,save(b?.base_version,b?.layout))}
   if(m==='POST'&&endpoint==='layout/restore'){
    admin(req);const b=await body(req);admin(req);if(!Number.isSafeInteger(b?.version)||b.version<1)fail(400,'Неверная версия');
    const f=path.join(backups,'layout-v'+b.version+'.json');if(!fs.existsSync(f))fail(404,'Версия не найдена');return send(res,200,save(b.base_version,read(f).layout))
   }
   if(endpoint==='reports'&&m==='POST'){
    const r=makeReport(await body(req)),rows=read(reportsFile);
    if(!rows.some(x=>x.id===r.id)){if(rows.length>=100000)fail(507,'Хранилище заполнено');rows.unshift(r);atomic(reportsFile,rows)}
    return send(res,204,null);
   }
   if(endpoint==='reports'&&m==='GET'){admin(req);return send(res,200,read(reportsFile))}
   if(m==='PATCH'&&/^reports\/[A-Za-z0-9_-]{1,120}$/.test(endpoint)){
    admin(req);const b=await body(req);admin(req);if(!['open','closed'].includes(b?.status))fail(400,'Неверный статус');
    const rows=read(reportsFile),r=rows.find(x=>x.id===endpoint.slice(8));if(!r)fail(404,'Обращение не найдено');r.status=b.status;r.closedAt=b.status==='closed'?new Date().toISOString():'';atomic(reportsFile,rows);return send(res,204,null)
   }
   fail(404,'Не найдено');
  }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Ошибка серверного хранилища'});else res.end();if(!e.status)console.error('RG map storage error:',e.message)}
 };
}
if(require.main===module){
 const dir=process.env.RG_MAP_DATA_DIR;if(!dir||!path.isAbsolute(dir))throw Error('Set RG_MAP_DATA_DIR to an absolute, private persistent directory outside the web root.');
 const handler=createService({dir,password:process.env.RG_MAP_ADMIN_PASSWORD,origin:process.env.RG_MAP_ORIGIN||'',portalOrigin:process.env.RG_MAP_PORTAL_ORIGIN||process.env.RG_MAP_ORIGIN||''});
 const server=http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=15000;
 server.listen(Number(process.env.RG_MAP_PORT||8080),'127.0.0.1',()=>console.log('RG map service listening on loopback'));
}
module.exports={createService,validateLayout,makeReport};