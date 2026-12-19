import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readKeyboard,parseLayout,signature } from '../src/layout.js';
import { template,rawText,keyboardRows,permalink,linkedLayout,gistId,keycap,conflicts,boardBounds } from '../src/keyboard.js';

test('every template survives KLE Raw, JSON and offline permalink round trips',async()=>{
  for(const [id,count] of Object.entries({split:90,regular:88,numpad:98,ansi60:61,ansi87:87,ansi104:104,ortho:48,pad:17})){
    const board=template(id);
    assert.equal(board.keys.length,count);
    assert.ok(board.keys.every(k=>k.color==='#ffffff'));
    assert.equal(conflicts(board.keys).size,0);
    for(const raw of [rawText(board),JSON.stringify(keyboardRows(board)),await linkedLayout(permalink(board))]){
      assert.deepEqual(readKeyboard(raw),board);
      assert.equal(parseLayout(raw).length,count);
    }
  }
});
test('new keys default to white while an imported explicit colour remains untouched',()=>{
  assert.equal(keycap().color,'#ffffff');
  assert.ok(readKeyboard('["A","B"]').keys.every(k=>k.color==='#ffffff'));
  assert.ok(readKeyboard('[{c:"#cccccc"},"A","B"]').keys.every(k=>k.color==='#cccccc'));
});
test('keyboard settings, all 12 legends, styles, switch data, secondary shape and pivot survive editing',async()=>{
  const raw=JSON.stringify([{name:'分裂 & 布局 / @:_=;$',author:'A',notes:'%20\n测试',backcolor:'#cdbdef'},
    [{a:0,t:'#aaabcd\n#ccddff',f:3,fa:[4,5,6],sm:'MX',sb:'A',st:'B',n:true},'1\n2\n3\n4\n5\n6\n7\n8\n9\n0\nX\nY',
      {d:true},'图标',{a:7,l:true,w:1.25,w2:1.75},'Caps'],
    [{r:17,rx:2,ry:3,x:.25,y:.75,w:1.25,h:2,x2:-.25,w2:1.5,h2:1,c:'#008879',g:true,p:'SA'},'Enter'],
    [{rx:5,x:1.5,y:3,p:'',g:false},'Fn']]);
  const board=readKeyboard(raw);
  assert.equal(board.keys[0].labels.length,12);
  assert.equal(board.keys[1].decal,true);
  assert.equal(parseLayout(raw).length,4);
  assert.equal(board.keys[3].x,2.25);
  assert.equal(board.keys[4].y,6);
  for(const text of [rawText(board),await linkedLayout(permalink(board))]){
    assert.equal(signature(parseLayout(text)),signature(parseLayout(raw)));
    const copy=readKeyboard(text);
    assert.deepEqual(copy.meta,board.meta);
    for(const [i,k] of copy.keys.entries()){
      const old=board.keys[i];
      for(const name of ['labels','color','decal','ghost','stepped','profile','nub','sm','sb','st'])
        assert.deepEqual(k[name],old[name]);
      k.labels.forEach((label,j)=>{
        if(label){
          assert.equal(k.textSize[j]||k.default.textSize,old.textSize[j]||old.default.textSize);
          assert.equal(k.textColor[j]||k.default.textColor,old.textColor[j]||old.default.textColor);
        }
      });
    }
  }
});
test('editor handles rotated, stepped and decorative keys without false collisions',()=>{
  const a=keycap({rotation_angle:30,width:1.25,width2:1.75});
  const b=keycap({rotation_angle:30,x:1.75});
  const d=keycap({decal:true});
  assert.equal(conflicts([a,b,d]).size,0);
  b.x=1.5;
  assert.deepEqual(conflicts([a,b,d]),new Set([0,1]));
  assert.ok(boardBounds([a,b]).h>2);
});
test('link imports accept only supported formats, not arbitrary fetch URLs',async()=>{
  const id='1a'.repeat(16);
  assert.equal(gistId(`https://www.keyboard-layout-editor.com/#/gists/${id}附加文本`),id);
  assert.equal(gistId(`https://gist.github.com/user/${id}`),id);
  await assert.rejects(linkedLayout(`https://example.com/${id}`),/请输入/);
  await assert.rejects(linkedLayout('https://www.keyboard-layout-editor.com/##@!'),/格式/);
  assert.throws(()=>readKeyboard('[{a:12},"A"]'),/对齐方式/);
});
