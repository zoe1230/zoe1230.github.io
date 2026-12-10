// Keep development inputs in Git, but publish only the reconstruction runtime.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const sourceRoot=path.join(repo,'public/reconstruction');
export const outputRoot=path.join(repo,'.vitepress/dist/reconstruction');
export async function runtimeFiles(){
 const result=new Set(['index.html','gallery.css','app.bundle.js','viewer.bundle.js','ply-worker.js',
  'cloud-stream-worker.js','config.json','catalog.json','depth-scale.png','vendor/NOTICE.txt','vendor/THREE-LICENSE.txt']);
 const catalog=JSON.parse(await fs.readFile(path.join(sourceRoot,'catalog.json'),'utf8'));
 const keys=new Set(catalog.captures.flatMap(c=>Object.keys(c.views).map(lens=>c.id+'/'+lens)));
 for(const directory of ['quick/v1','quick/v2','quick/stream-v1','quick/depth-v1','thumbnails/v2']){
  const manifest=JSON.parse(await fs.readFile(path.join(sourceRoot,directory,'manifest.json'),'utf8'));
  if(manifest.release!==catalog.release||manifest.views.length!==keys.size)throw Error('Manifest mismatch: '+directory);
  const seen=new Set();
  for(const v of manifest.views){
   const key=v.id+'/'+v.lens;if(!keys.has(key)||seen.has(key)||!/^[A-Za-z0-9_-]+$/.test(v.id)||!['wide','tele'].includes(v.lens))throw Error('Invalid/duplicate view: '+key);
   seen.add(key);const stem=v.id+'-'+v.lens;
   const names=directory==='quick/v2'?['.webp','.480.webp','.poster.webp','.poster-mobile.webp'].map(ext=>stem+ext):
    [stem+(directory==='quick/v1'||directory==='quick/stream-v1'?'.bin':'.webp')];
   for(const name of names)result.add(directory+'/'+name);
  }
 }
 return result;
}
async function filesIn(root,relative=''){
 const files=[];
 for(const entry of await fs.readdir(path.join(root,relative),{withFileTypes:true})){
  if(entry.isSymbolicLink())throw Error('Refusing symlink in publish output');
  const name=relative?relative+'/'+entry.name:entry.name;
  if(entry.isDirectory())files.push(...await filesIn(root,name));else if(entry.isFile())files.push(name);
 }
 return files;
}
export async function packageAssets({checkOnly=false}={}){
 // Never operate on public sources, arbitrary CLI paths, or a redirected dist directory.
 for(const dir of [path.dirname(outputRoot),outputRoot]){
  if((await fs.realpath(dir)).toLowerCase()!==dir.toLowerCase())throw Error('Refusing redirected publish directory');
 }
 const required=await runtimeFiles(),existing=await filesIn(outputRoot);
 // Validate every retained file before removing any generated extras.
 for(const name of required){
  const [a,b]=await Promise.all([fs.readFile(path.join(sourceRoot,name)),fs.readFile(path.join(outputRoot,name))]);
  if(!a.equals(b))throw Error('Missing/stale published resource: '+name);
 }
 const removed=[];let bytes=0;
 for(const name of existing)if(!required.has(name)){
  const file=path.resolve(outputRoot,name);
  if(!file.startsWith(outputRoot+path.sep))throw Error('Output path escaped');
  bytes+=(await fs.stat(file)).size;removed.push(name);
  if(!checkOnly)await fs.unlink(file);
 }
 if(checkOnly&&removed.length)throw Error('Unexpected publish files: '+removed.join(', '));
 return {runtimeFiles:required.size,removedFiles:removed.length,removedBytes:bytes,removed};
}
