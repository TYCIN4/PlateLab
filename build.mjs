import { build } from 'esbuild';
import { readFile,writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname,join } from 'node:path';
const read=file=>readFile(file,'utf8');
const core=createRequire(import.meta.resolve('@flatten-js/core'));
const treeLicense=join(dirname(core.resolve('@flatten-js/interval-tree')),'../LICENSE');
const [template,editor,css,editorCss,bundle,licenses,clipper]=await Promise.all([
  read('src/shell.html'),read('src/editor.html'),read('src/style.css'),read('src/editor.css'),
  build({entryPoints:['src/app.js'],platform:'browser',target:'es2021',minify:true,charset:'utf8',bundle:true,write:false}),
  Promise.all(['@ijprest/kle-serial','json5','lucide','fflate','changedpi','nasjidwg','@flatten-js/core','three','urlon'].map(async name=>
    name+'\n'+await read(`node_modules/${name}/LICENSE${['json5','changedpi'].includes(name)?'.md':''}`)+
    (name==='@flatten-js/core'?'\n@flatten-js/interval-tree\n'+await read(treeLicense):'')+
    (name==='nasjidwg'?'\n'+await read('node_modules/nasjidwg/NOTICE'):''))),
  read('node_modules/clipper-lib/clipper.js')
]);
licenses.push(clipper.split('(function ()')[0]);
const page=template.replace('<!-- layout-editor -->',()=>editor).replace('/* style */',()=>css+'\n'+editorCss)
  .replace('/* app */',()=>bundle.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script'))
  .replace('<!-- licenses -->',()=>`<!--\n${licenses.join('\n\n').replaceAll('--','- -')}\n-->`);
const output='配列编辑器&图纸生成器.html';
const deploy='index.html';
await Promise.all([writeFile(output,page),writeFile(deploy,page)]);
console.log(`${output} / ${deploy}: ${Math.round(Buffer.byteLength(page)/1024)} KiB`);
