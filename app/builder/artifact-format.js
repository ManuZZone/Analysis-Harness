import {createLowlight} from 'lowlight';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import sql from 'highlight.js/lib/languages/sql';

const highlighter=createLowlight({xml,css,javascript,json,sql});
const formats=new Map(Object.entries({html:['xml','html'],htm:['xml','html'],js:['javascript','babel'],mjs:['javascript','babel'],cjs:['javascript','babel'],css:['css','css'],json:['json','json'],sql:['sql','postgresql']}));

async function formatSource(source,parser){
 if(parser==='postgresql'){
  const {formatDialect,postgresql}=await import('sql-formatter');
  return formatDialect(source,{dialect:postgresql,paramTypes:{custom:[{regex:'\\{\\{[a-zA-Z_][a-zA-Z_0-9]*\\}\\}'}]}});
 }
 const [{format},plugins]=await Promise.all([import('prettier/standalone'),Promise.all([
  ...(parser==='html'?[import('prettier/plugins/html')]:[]),
  ...(parser==='html'||parser==='css'?[import('prettier/plugins/postcss')]:[]),
  ...(parser!=='css'?[import('prettier/plugins/babel'),import('prettier/plugins/estree')]:[])
 ])]);
 return format(source,{parser,plugins,printWidth:80});
}
export async function previewTokens(path,source){
 const format=formats.get(path.split('.').pop().toLowerCase());
 if(!format)return null;
 const [language,parser]=format;
 let display=source;
 try{display=await formatSource(source,parser);}catch{/* Incomplete generated source can still be highlighted. */}
 return highlighter.highlight(language,display).children;
}
