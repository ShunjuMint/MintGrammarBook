import {articlePath, writeArticlePages} from './article-pages.mjs';
import {readFile, readdir, mkdir, cp, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const site=path.join(root,'site');
const relative=p=>path.relative(site,p).split(path.sep).join('/');
const file=async p=>readFile(path.join(site,p),'utf8');
const fail=message=>{throw new Error(message)};
const isId=id=>typeof id==='string'&&/^[\p{L}\p{N}_-]+$/u.test(id)&&id!=='.'&&id!=='..';
function yamlValue(raw){
 const value=raw.trim();
 if(!value)return '';
 if(value.startsWith('[')){try{const data=JSON.parse(value);if(Array.isArray(data))return data}catch{}fail('Arrays must use JSON-style quotes: '+value)}
 if(value.startsWith('"')){try{return JSON.parse(value)}catch{fail('Invalid quoted value: '+value)}}
 if(value.startsWith("'")&&value.endsWith("'"))return value.slice(1,-1).replaceAll("''","'");
 return value.replace(/\s+#.*$/,'').trim();
}
function parseFrontmatter(source,filename){
 const match=source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
 if(!match)fail(filename+': frontmatter (---) is required');
 const meta={};let current=null;
 for(const line of match[1].split(/\r?\n/)){
  if(!line.trim()||line.trim().startsWith('#'))continue;
  const key=line.match(/^([a-z][a-z0-9_]*):\s*(.*)$/i);
  if(key){current=key[1];if(Object.hasOwn(meta,current))fail(filename+': duplicate field '+current);meta[current]=yamlValue(key[2]);continue;}
  fail(filename+': unsupported YAML line: '+line);
 }
 if(!isId(meta.id))fail(filename+': invalid or missing id');
 if(typeof meta.title!=='string'||!meta.title.trim())fail(filename+': title is required');
 if(meta.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)||Number.isNaN(Date.parse(meta.date))))fail(filename+': invalid date');
 return {id:meta.id,title:meta.title,date:meta.date||'',body:source.slice(match[0].length)};
}
async function scan(dir){
 const entries=await readdir(dir,{withFileTypes:true});
 let found=[];
 for(const entry of entries){
  const absolute=path.join(dir,entry.name);
  if(entry.isDirectory())found.push(...await scan(absolute));
  else if(entry.isFile()&&entry.name.endsWith('.md'))found.push(absolute);
 }
 return found;
}
// Match MintDic's sample sentence records: {id, text, translation}.
// One or more JSON arrays may live inside site/data/sample sentence/.
async function loadSentences(){
 const dir=path.join(site,'data','sample sentence');
 const entries=await readdir(dir,{withFileTypes:true});
 const sentences=new Map();
 for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
  if(entry.name==='.gitkeep'&&entry.isFile())continue;
  if(!entry.isFile()||!entry.name.endsWith('.json'))fail('Example directory must contain JSON files only: '+entry.name);
  const records=JSON.parse(await readFile(path.join(dir,entry.name),'utf8'));
  if(!Array.isArray(records))fail('Example JSON must be an array: '+entry.name);
  for(const record of records){
   if(!record||typeof record!=='object'||Array.isArray(record))fail('Example must be an object in '+entry.name);
   for(const key of ['id','text','translation'])if(typeof record[key]!=='string'||!record[key].trim())fail('Example '+key+' must be a nonempty string in '+entry.name);
   if(!/^[A-Za-z0-9_-]+$/.test(record.id))fail('Invalid example ID: '+record.id);
   if(sentences.has(record.id))fail('Duplicate example ID: '+record.id);
   sentences.set(record.id,record);
  }
 }
 return sentences;
}
const escapeHTML=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
function insertExamples(body,examples,source){
 // Only standalone example and qa directives are expanded; fenced code stays literal.
 let fence=null;
 return body.split(/\r?\n/).map(line=>{
  const trimmed=line.trim();
  const start=trimmed.match(/^([`~])\1{2,}/);
  if(start){
   const length=start[0].length;
   if(!fence)fence={char:start[1],length};
   else if(start[1]===fence.char&&length>=fence.length&&trimmed===fence.char.repeat(trimmed.length))fence=null;
   return line;
  }
  if(fence)return line;
  const match=trimmed.match(/^\{\{(example|qa):([A-Za-z0-9_-]+(?:\s*,\s*[A-Za-z0-9_-]+)*)\}\}$/);
  if(!match){
   if(/\{\{(?:example|qa):/.test(trimmed))fail(source+': use {{example:ID}} or {{qa:QUESTION,ANSWER}} on its own line');
   return line;
  }
  const ids=match[2].split(/\s*,\s*/);
  const paired=match[1]==='qa';
  if(paired ? ids.length<2 : ids.length!==1)fail(source+': invalid example count in '+trimmed);
  const rows=ids.map((id,index)=>{
   const sentence=examples.get(id);
   if(!sentence)fail(source+': example ID not found: '+id);
   const text=escapeHTML(sentence.text);
   const example='<div class="example" data-example-id="'+id+'"><p class="original language-script">'+text+'</p><p class="romanization">'+text+'</p><p>'+escapeHTML(sentence.translation)+'</p></div>';
   if(!paired)return example;
   const arrow=index===0?'':'<span class="qa-arrow">→</span>';
   return '<div class="qa-row">'+arrow+example+'</div>';
  });
  return paired?'<div class="qa">'+rows.join('')+'</div>':rows[0];
 }).join('\n');
}
export async function build(destination=path.join(root,'dist')){
 const ordering=JSON.parse(await file('data/chapters.json'));
 const sentences=await loadSentences();
 if(!ordering||typeof ordering!=='object'||Array.isArray(ordering))fail('chapters.json must be an object: {"phonology": ["article-id"]}');
 const articleRoot=path.join(site,'data','articles');
 const files=await scan(articleRoot);
 const publishedIds=new Set(Object.values(ordering).flat());
 const publishedFiles=new Set();
 const all=new Map();
 for(const filename of files){
  const rel=relative(filename);
  const source=await readFile(filename,'utf8');
  let meta;
  try{
   meta=parseFrontmatter(source,rel);
  }catch(error){
   const header=source.split(/^---\r?$/m);
   const rawId=header[0]===''&&header[1]?.match(/^id:[ \t]*(.*)$/m);
   let id;
   if(rawId){try{id=yamlValue(rawId[1])}catch{}}
   if(publishedIds.has(id??path.basename(filename,'.md')))throw error;
   continue;
  }
  if(!publishedIds.has(meta.id))continue;
  publishedFiles.add(filename);
  if(all.has(meta.id))fail('Duplicate Markdown id: '+meta.id);
  const relativeParts=path.relative(articleRoot,filename).split(path.sep);
  if(relativeParts.length<2)fail('Markdown files must be inside an English-named chapter folder: '+rel);
  const folder=relativeParts[0];
  if(!/^[a-z][a-z0-9-]*$/.test(folder))fail('Chapter folder must use English lowercase letters: '+folder);
  all.set(meta.id,{...meta,body:insertExamples(meta.body,sentences,rel),file:rel,folder});
 }
 const chapters=[],ids=new Set();
 for(const [folder,articleIds] of Object.entries(ordering)){
  if(!/^[a-z][a-z0-9-]*$/.test(folder))fail('Invalid English chapter folder: '+folder);
  if(!Array.isArray(articleIds))fail(folder+': article order must be an array');
  const configPath='data/articles/'+folder+'/config.json';
  let config;
  try{config=JSON.parse(await file(configPath));}catch(error){fail('Missing or invalid chapter config: '+configPath+' ('+error.message+')')}
  if(config.id!==undefined&&config.id!==folder)fail(configPath+': id must match folder name');
  if(typeof config.title!=='string'||!config.title.trim())fail(configPath+': title is required');
  const articles=[];
  for(const id of articleIds){
   if(!isId(id)||ids.has(id))fail('Invalid or repeated ordered id: '+id);
   const article=all.get(id);
   if(!article||article.folder!==folder)fail('Article '+id+' is not an article in articles/'+folder);
   ids.add(id);articles.push(article);
  }
  chapters.push({id:folder,title:config.title,articles});
 }

 await mkdir(destination,{recursive:true});
 for(const name of ['index.html','google193bf885e331f89b.html'])await cp(path.join(site,name),path.join(destination,name));
 await rm(path.join(destination,'data','articles'),{recursive:true,force:true});
 for(const dir of ['assets','data'])await cp(path.join(site,dir),path.join(destination,dir),{
  recursive:true,
  filter:src=>!src.startsWith(articleRoot+path.sep)||!src.endsWith('.md')||publishedFiles.has(src)
 });
 await writeFile(path.join(destination,'data','article-index.json'),JSON.stringify(chapters,null,2)+'\n');
 const base='https://shunjumint.github.io/MintGrammarBook/';
 const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 await writeArticlePages(chapters, destination, base, esc);
 const groups=chapters.map(c=>({title:c.title,rows:c.articles.map(a=>({url:articlePath(a.id),text:a.title,note:''}))}));
 const urls=['','contents.html',...groups.flatMap(g=>g.rows.map(r=>r.url))];
 const heading='文法記事索引';
 const title=heading+'｜人工言語Tumの文法書';
 const listing=groups.map(g=>'<section><h2>'+esc(g.title)+'</h2><ul>'+g.rows.map(r=>'<li><a href="./'+esc(r.url)+'">'+esc(r.text)+'</a>'+(r.note?'：'+esc(r.note):'')+'</li>').join('')+'</ul></section>').join('');
 const catalog='<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><script src="assets/theme.js?v=shift1"></script><link rel="stylesheet" href="assets/style.css?v=dic1"><link rel="stylesheet" href="assets/theme.css?v=dic1"><body class="catalog"><main class="reader"><nav><button type="button" id="night-entry" aria-label="Shift＋クリックでダークモード切り替え">✦</button><a href="./">Tum文法書</a><a href="https://shunjumint.github.io/MintDic/">辞書</a></nav><div class="markdown-body"><h1>'+heading+'</h1>'+listing+'</div></main></body></html>';
 const target=name=>path.join(destination,name);
 await writeFile(target('contents.html'),catalog);
 await writeFile(target('sitemap.xml'),'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(u=>'<url><loc>'+esc(new URL(u,base).href)+'</loc></url>').join('')+'</urlset>');
 return {chapters:chapters.length,articles:ids.size};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const report=await build();console.log('Built '+report.articles+' articles in '+report.chapters+' chapters')}catch(error){console.error(error);process.exitCode=1}
}
