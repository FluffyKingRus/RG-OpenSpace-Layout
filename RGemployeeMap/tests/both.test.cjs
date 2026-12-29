'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createService,optionsFromEnv}=require('../server.cjs');
const jwt=id=>Buffer.from('{"alg":"RS256"}').toString('base64url')+'.'+Buffer.from(JSON.stringify({widgetId:'w',clientId:'c',idType:'email',id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';
const user=jwt('user@example.invalid'),admin=jwt('ADMIN@example.invalid'),other=jwt('other@example.invalid');
async function open(dir,mode='both'){
 let handler;const server=http.createServer((q,s)=>handler(q,s));await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 handler=createService({mode,dir,legacyConfig:{origin,password:'test-build75-password'},vkConfig:{mapOrigin:origin,portalOrigin:origin,clientId:'c',widgetId:'w',idType:'email',adminIds:['admin@example.invalid'],fetchImpl:async(_u,o)=>({status:[user,admin,other].includes(JSON.parse(o.body).access_token)?200:401})}});
 return {origin,async call(route,endpoint,method='GET',token,body){
  const res=await fetch(origin+route+endpoint,{method,headers:{'X-RG-Map':'1','Origin':origin,...(method==='GET'?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(method==='GET'?{}:{body:JSON.stringify(body??{})})});
  const data=res.status===204?null:res.headers.get('content-type')?.includes('application/json')?await res.json():await res.text();
  return {status:res.status,data};
 },raw(raw){return new Promise((resolve,reject)=>{const u=new URL(origin);const req=http.request({hostname:u.hostname,port:u.port,path:raw,method:'GET'},r=>{r.resume();r.on('end',()=>resolve(r.statusCode))});req.on('error',reject);req.end()})},close:()=>new Promise(r=>{server.closeAllConnections();server.close(r)})};
}
const L='/RGemployeeMap/api/',V='/RGemployeeMapVK/api/',N='/RGemployeeMap/vk/api/';
test('both routes use one versioned store, separate credentials, aliases and persistence',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rg75-both-'));let s;
 try{
  // Existing legacy installation saves a change before switching to both.
  s=await open(dir,'legacy');
  const login=await s.call(L,'login','POST',null,{password:'test-build75-password'}),legacyToken=login.data.token;
  const initial=(await s.call(L,'layout')).data.layout,one=structuredClone(initial);one.stamp++;
  assert.equal((await s.call(L,'layout','PUT',legacyToken,{base_version:1,layout:one})).data.version,2);
  assert.equal((await s.call(V,'layout','GET',user)).status,404);
  await s.close();s=await open(dir);
  const a=await s.call(V,'layout','GET',user);assert.equal(a.data.version,2);assert.deepEqual(a.data.layout,one);
  assert.equal((await s.call(N,'layout','GET',user)).data.version,2);
  assert.equal((await s.call(V,'layout')).status,401);
  assert.equal((await s.call(V,'layout','GET',legacyToken)).status,401);
  assert.equal((await s.call(L,'layout/history','GET',admin)).status,401);
  assert.equal((await s.call(V,'layout','PUT',user,{base_version:2,layout:one})).status,403);
  const two=structuredClone(one);two.stamp++;
  assert.equal((await s.call(N,'layout','PUT',admin,{base_version:2,layout:two})).data.version,3);
  assert.equal((await s.call(L,'layout/version')).data.version,3);
  const newPassword=(await s.call(L,'login','POST',null,{password:'test-build75-password'})).data.token;
  assert.equal((await s.call(L,'layout','PUT',newPassword,{base_version:2,layout:one})).status,409);
  assert.equal((await s.call(L,'layout/history','GET',newPassword)).data[0].updated_by,'email:admin@example.invalid');
  const legacyReport={id:'legacy',type:'seat',comment:'Synthetic legacy report'},vkReport={id:'vk',type:'seat',comment:'Synthetic VK report',submittedBy:'forged'};
  assert.equal((await s.call(L,'reports','POST',null,legacyReport)).status,204);
  assert.equal((await s.call(V,'reports','POST',user,vkReport)).status,204);
  assert.equal((await s.call(L,'reports','POST',null,vkReport)).status,409);
  assert.equal((await s.call(V,'reports','POST',other,vkReport)).status,409);
  assert.equal((await s.call(N,'reports','GET',admin)).data.length,2);
  assert.equal((await s.call(L,'reports/vk','PATCH',newPassword,{status:'closed'})).status,204);
  assert.equal((await s.call(V,'reports','GET',admin)).data.find(x=>x.id==='vk').closedBy,'administrator');
  assert.equal((await s.call(N,'reports/legacy','PATCH',admin,{status:'closed'})).status,204);
  assert.equal((await s.call(L,'reports','GET',newPassword)).data.find(x=>x.id==='legacy').closedBy,'email:admin@example.invalid');
  assert.equal((await s.call(N,'map','GET',user)).data.html.includes("const RG_RUNTIME = 'vk';"),true);
  assert.equal((await s.call('/RGemployeeMap/vk/','RGmap.html')).data.includes('EMBEDDED_EDITOR_STATE'),false);
  assert.equal((await s.call('/RGemployeeMapVK/','RGmap.html')).data.includes('EMBEDDED_EDITOR_STATE'),false);
  assert.equal(await s.raw('/RGemployeeMap/vk/../RGmap.html'),404);
  assert.equal(await s.raw('/RGemployeeMapVK/%2e%2e/RGemployeeMap/RGmap.html'),404);
  for(const file of ['storage.cjs','server.cjs','.env.example','layout.json','vk-gate.html','vk-auth.js','reports.json'])assert.equal((await s.call('/RGemployeeMap/',file)).status,404,file);
  // Roll into VK-only later without losing either portal's work.
  await s.close();s=await open(dir,'vk');
  assert.equal((await s.call(L,'layout')).status,404);
  assert.equal((await s.call('/RGemployeeMap/','RGmap.html')).status,404);
  assert.equal((await s.call(V,'layout','GET',user)).data.version,3);
  assert.deepEqual((await s.call(N,'layout','GET',user)).data.layout,two);
  assert.equal((await s.call(V,'reports','GET',admin)).data.length,2);
  assert.equal((await s.call(V,'layout/restore','POST',admin,{base_version:3,version:1})).data.version,4);
  assert.deepEqual((await s.call(V,'layout','GET',user)).data.layout,initial);
 }finally{if(s)await s.close();fs.rmSync(dir,{recursive:true,force:true})}
});
test('refuse ambiguous modes and two divergent configured data directories',()=>{
 assert.throws(()=>optionsFromEnv({RG_MAP_MODE:'anything'}),/RG_MAP_MODE/);
 assert.throws(()=>optionsFromEnv({RG_MAP_MODE:'both',RG_MAP_DATA_DIR:'/tmp/a',VK_MAP_DATA_DIR:'/tmp/b'}),/Conflicting data directories/);
 assert.throws(()=>optionsFromEnv({RG_MAP_MODE:'vk',RG_MAP_DATA_DIR:'/tmp/a',VK_MAP_DATA_DIR:'/tmp/b'}),/Conflicting data directories/);
});
