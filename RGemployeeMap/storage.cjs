'use strict';
// A single synchronous, versioned storage writer for both authentication adapters.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const MAX=12*1024*1024;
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
function exactOrigin(value){
 try{const u=new URL(value);if(u.origin!==value||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Error();return value}
 catch{throw Error('Set exact corporate HTTPS origin (without path/trailing slash).')}
}
function createStorage({dir}){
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
 function save(baseVersion,layout,actor){
  const old=state();if(baseVersion!==old.version)fail(409,'Конфликт версий планировки');
  validateLayout(layout);
  atomic(path.join(backups,'layout-v'+old.version+'.json'),old);
  const next={version:old.version+1,updated_at:new Date().toISOString(),updated_by:actor,layout};atomic(layoutFile,next);return {version:next.version};
 }
 function history(){
  const rows=[state(),...fs.readdirSync(backups).filter(n=>/^layout-v\d+\.json$/.test(n)).map(n=>read(path.join(backups,n)))];
  return rows.sort((a,b)=>b.version-a.version).map(({version,updated_at,updated_by})=>({version,updated_at,updated_by}));
 }
 function restore(baseVersion,version,actor){
  if(!Number.isSafeInteger(version)||version<1)fail(400,'Неверная версия');
  const f=path.join(backups,'layout-v'+version+'.json');
  if(!fs.existsSync(f))fail(404,'Версия не найдена');
  return save(baseVersion,read(f).layout,actor);
 }
 function reports(){return read(reportsFile)}
 function submitReport(input,{actor='',contact=''}={}){
  const r=makeReport(input),rows=reports();
  if(actor)r.submittedBy=actor;
  if(contact&&!r.contact)r.contact=contact;
  const existing=rows.find(x=>x.id===r.id);
  if(existing&&(existing.submittedBy||'')!==actor)fail(409,'Идентификатор обращения уже используется');
  if(existing)return;
  if(rows.length>=100000)fail(507,'Хранилище заполнено');
  rows.unshift(r);atomic(reportsFile,rows);
 }
 function reportStatus(id,status,actor){
  if(!['open','closed'].includes(status))fail(400,'Неверный статус');
  const rows=reports(),r=rows.find(x=>x.id===id);if(!r)fail(404,'Обращение не найдено');
  r.status=status;r.closedAt=status==='closed'?new Date().toISOString():'';
  r.closedBy=status==='closed'?actor:'';atomic(reportsFile,rows);
 }
 return {dir,state,save,history,restore,reports,submitReport,reportStatus,read,atomic};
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
module.exports={createStorage,validateLayout,makeReport,exactOrigin,isObj,fail,body,send};
