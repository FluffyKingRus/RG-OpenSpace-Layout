'use strict';
// Single entry point. The legacy and VK adapters share one storage writer but
// never accept each other's credentials. The corporate reverse proxy must
// continue protecting the legacy endpoints.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const legacy=require('./legacy-server.cjs'),vk=require('./vk-server.cjs');
const {createStorage,validateLayout,makeReport,send}=require('./storage.cjs');
const OLD='/RGemployeeMap/',VK='/RGemployeeMapVK/',VK_ALIAS=OLD+'vk/';
const MODES=new Set(['legacy','vk','both']);
function createService({mode='legacy',dir,legacyConfig,vkConfig,...oldOptions}){
 if(!MODES.has(mode))throw Error('RG_MAP_MODE must be legacy, vk or both');
 const storage=createStorage({dir});
 const l=mode!=='vk'?legacy.createService({...(legacyConfig||oldOptions),dir,storage}):null;
 const v=mode!=='legacy'?vk.createService({...vkConfig,dir,storage}):null;
 return async function handler(req,res){
  // Match the raw path before URL normalization. Encoded paths/dot segments
  // are not required by the API and must not cross authentication routes.
  const raw=String(req.url||''),pathname=raw.split('?')[0];
  if(!/^\/[A-Za-z0-9._/-]*$/.test(pathname)||pathname.includes('//')||pathname.split('/').some(s=>s==='.'||s==='..'))return send(res,404,{error:'Не найдено'});
  if(pathname.startsWith(VK_ALIAS)){
   if(!v)return send(res,404,{error:'Не найдено'});
   req.url=VK+raw.slice(VK_ALIAS.length);
   return v(req,res);
  }
  if(pathname.startsWith(VK))return v?v(req,res):send(res,404,{error:'Не найдено'});
  if(pathname.startsWith(OLD))return l?l(req,res):send(res,404,{error:'Не найдено'});
  return send(res,404,{error:'Не найдено'});
 };
}
function privateDir(dir){
 if(!dir||!path.isAbsolute(dir))throw Error('Set RG_MAP_DATA_DIR to an absolute private data directory outside the package/web root.');
 const check=target=>{const rel=path.relative(__dirname,target);if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('Data directory must be outside the package.')};
 check(path.resolve(dir));
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 check(fs.realpathSync(dir));return fs.realpathSync(dir);
}
function optionsFromEnv(env){
 const mode=env.RG_MAP_MODE||'legacy';
 if(!MODES.has(mode))throw Error('RG_MAP_MODE must be legacy, vk or both');
 // Preserve existing VK-only environments. In both mode one existing data
 // directory is required; never silently merge two divergent snapshots.
 const a=env.RG_MAP_DATA_DIR,b=env.VK_MAP_DATA_DIR;
 if(mode!=='legacy'&&a&&b&&path.resolve(a)!==path.resolve(b))throw Error('Conflicting data directories. Select one existing store; in both mode reconcile separate stores first.');
 const dir=privateDir(mode==='vk'?(a||b):a);
 const legacyConfig={password:env.RG_MAP_ADMIN_PASSWORD,origin:env.RG_MAP_ORIGIN||'',portalOrigin:env.RG_MAP_PORTAL_ORIGIN||env.RG_MAP_ORIGIN||''};
 const vkConfig=mode==='legacy'?undefined:{mapOrigin:env.VK_MAP_ORIGIN,portalOrigin:env.VK_PORTAL_ORIGIN,clientId:env.VK_MAP_CLIENT_ID,widgetId:env.VK_MAP_WIDGET_ID,idType:env.VK_MAP_ID_TYPE||'email',adminIds:JSON.parse(env.VK_MAP_ADMIN_IDS||'[]')};
 if(mode!=='legacy'&&!fs.existsSync(path.join(__dirname,'dist','vk-auth.js')))throw Error('Build WidgetSDK bundle first: npm install && npm run build');
 const port=Number(env.RG_MAP_PORT||(mode==='vk'?env.VK_MAP_PORT||8081:8080));
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid RG_MAP_PORT');
 return {mode,dir,legacyConfig,vkConfig,port};
}
if(require.main===module){
 const opts=optionsFromEnv(process.env),handler=createService(opts);
 const server=http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=15000;
 server.listen(opts.port,'127.0.0.1',()=>console.log('RG map service listening on loopback; mode='+opts.mode));
}
module.exports={createService,optionsFromEnv,validateLayout,makeReport};
