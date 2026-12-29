'use strict';
// Reference service: Node.js 20+, single process, behind authenticated corporate HTTPS reverse proxy.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const prefix='/RGemployeeMap/', api=prefix+'api/';
const {createStorage,validateLayout,makeReport,exactOrigin,fail,body,send}=require('./storage.cjs');
function createService({dir,password,origin,portalOrigin=origin,clock=Date.now,storage}){
 if(typeof password!=='string'||password.length<12)throw Error('Set RG_MAP_ADMIN_PASSWORD (at least 12 characters).');
 origin=exactOrigin(origin);portalOrigin=exactOrigin(portalOrigin);
 const data=storage||createStorage({dir});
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
   if(m==='GET'&&endpoint==='layout')return send(res,200,data.state());
   if(m==='GET'&&endpoint==='layout/version')return send(res,200,{version:data.state().version});
   if(m==='GET'&&endpoint==='layout/history'){admin(req);return send(res,200,data.history())}
   if(m==='PUT'&&endpoint==='layout'){admin(req);const b=await body(req);admin(req);return send(res,200,data.save(b?.base_version,b?.layout,'administrator'))}
   if(m==='POST'&&endpoint==='layout/restore'){admin(req);const b=await body(req);admin(req);return send(res,200,data.restore(b?.base_version,b?.version,'administrator'))}
   if(endpoint==='reports'&&m==='POST'){data.submitReport(await body(req));return send(res,204,null)}
   if(endpoint==='reports'&&m==='GET'){admin(req);return send(res,200,data.reports())}
   if(m==='PATCH'&&/^reports\/[A-Za-z0-9_-]{1,120}$/.test(endpoint)){admin(req);const b=await body(req);admin(req);data.reportStatus(endpoint.slice(8),b?.status,'administrator');return send(res,204,null)}
   fail(404,'Не найдено');
  }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Ошибка серверного хранилища'});else res.end();if(!e.status)console.error('RG map storage error:',e.message)}
 };
}
module.exports={createService,validateLayout,makeReport};
