'use strict';
// The legacy deployment HTML is the source of truth for the common view and
// both adapters. The protected VK artifact differs only by a build-time mode.
const fs=require('node:fs'),path=require('node:path');
const root=__dirname,source=fs.readFileSync(path.join(root,'RGemployeeMap','RGmap.html'),'utf8');
const marker="const RG_RUNTIME = 'legacy';";
if(source.split(marker).length!==2)throw Error('Missing/duplicate deployment marker');
const files={
 'RGemployeeMapVK/private/map-app.html':source.replace(marker,"const RG_RUNTIME = 'vk';"),
 'RGemployeeMapVK/private/offline-template.html':source,
 'RGemployeeMapVK/layout.json':fs.readFileSync(path.join(root,'RGemployeeMap','layout.json'),'utf8')
};
for(const [name,data] of Object.entries(files)){
 const target=path.join(root,name);
 if(process.argv.includes('--check')){
  if(!fs.existsSync(target)||fs.readFileSync(target,'utf8')!==data)throw Error(name+' is out of sync. Run node build-universal.cjs.');
 }else fs.writeFileSync(target,data);
}
console.log(process.argv.includes('--check')?'Common UI artifacts match':'Common UI artifacts generated');
