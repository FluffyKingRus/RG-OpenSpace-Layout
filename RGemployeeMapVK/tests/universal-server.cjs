'use strict';
// Local test only. Simulates VK SDK and UIService; neither real credentials nor
// corporate services are used. The production SDK bundle is never overwritten.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {createService:legacy}=require('../../RGemployeeMap/server.cjs');
const {createService:vk}=require('../server.cjs');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rg74-universal-'));
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r('http://127.0.0.1:'+s.address().port)));
const claims=id=>({widgetId:'test-widget',clientId:'test-client',idType:'email',id,exp:Math.floor(Date.now()/1000)+3600});
const jwt=id=>Buffer.from('{"alg":"RS256"}').toString('base64url')+'.'+Buffer.from(JSON.stringify(claims(id))).toString('base64url')+'.testsignature';
const user=jwt('user@example.invalid'),admin=jwt('admin@example.invalid');
let widgetOrigin,portalOrigin,lHandler,vHandler,revoked=false;
const widget=http.createServer((req,res)=>{
 if(req.url==='/RGemployeeMapVK/dist/vk-auth.js'){
  const source=fs.readFileSync(path.join(__dirname,'..','vk-auth.js'),'utf8').replace("import * as SDK from '@vk-hr-tek/external-sdk';",`const SDK={VKHRTekSDK:class {constructor(config){if(config.clientId!=='test-client'||config.origin!==${JSON.stringify(portalOrigin)})throw Error('Incorrect SDK config')}async init(){return {accessToken:new URLSearchParams(location.search).get('role')==='admin'?${JSON.stringify(admin)}:${JSON.stringify(user)}}}}};`);
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});return res.end(source);
 }
 if(req.url==='/test/revoke'){revoked=true;res.writeHead(204);return res.end()}
 if(req.url.startsWith('/RGemployeeMapVK/'))return vHandler(req,res);
 if(req.url.startsWith('/RGemployeeMap/'))return lHandler(req,res);
 res.writeHead(404);res.end();
});
const portal=http.createServer((req,res)=>{
 const q=new URL(req.url,'http://127.0.0.1').searchParams;
 const mode=q.get('mode')==='legacy'?'RGemployeeMap':'RGemployeeMapVK',role=q.get('role')==='admin'?'admin':'user';
 const target=new URL('/'+mode+'/RGmap.html',widgetOrigin);target.searchParams.set('seat','L6.167');target.searchParams.set('role',role);if(q.get('admin')==='1')target.searchParams.set('admin','1');
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
 res.end('<!doctype html><meta charset="utf-8"><iframe id="mapframe" allow="fullscreen" style="border:0;width:720px;height:420px" src="'+target.href.replace(/&/g,'&amp;')+'"></iframe>');
});
(async()=>{
 widgetOrigin=await listen(widget);portalOrigin=await listen(portal);
 lHandler=legacy({dir:path.join(temp,'legacy'),origin:widgetOrigin,portalOrigin,password:'test-build74-password'});
 vHandler=vk({dir:path.join(temp,'vk'),mapOrigin:widgetOrigin,portalOrigin,clientId:'test-client',widgetId:'test-widget',idType:'email',adminIds:['admin@example.invalid'],fetchImpl:async(_url,options)=>({status:!revoked&&[user,admin].includes(JSON.parse(options.body).access_token)?200:401})});
 console.log(JSON.stringify({widgetOrigin,portalOrigin}));
})();
process.on('SIGTERM',()=>{widget.closeAllConnections();portal.closeAllConnections();widget.close();portal.close();fs.rmSync(temp,{recursive:true,force:true});process.exit(0)});
