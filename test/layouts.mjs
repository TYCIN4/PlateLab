import JSON5 from 'json5';
import { regular } from '../src/layout.js';

const rows=JSON5.parse(`[${regular}]`).slice(1).map(row=>{
  const end=row.findIndex(k=>k.x===.25 || k.x===1.25);
  return end<0?row:row.slice(0,end);
});

export const compact=JSON.stringify(rows);
export const full=JSON.stringify([
  ['Esc',{x:1},'F1','F2','F3','F4',{x:.5},'F5','F6','F7','F8',
    {x:.5},'F9','F10','F11','F12',{x:.25},'Print','Scroll','Pause'],
  [...rows[0],{x:.25},'Ins','Home','PgUp',{x:.25},'Num','/','*','-'],
  [...rows[1],{x:.25},'Del','End','PgDn',{x:.25},'7','8','9',{h:2},'+'],
  [...rows[2],{x:3.5},'4','5','6'],
  [...rows[3],{x:1.25},'Up',{x:1.25},'1','2','3',{h:2},'Enter'],
  [...rows[4],{x:.25},'Left','Down','Right',{x:.25,w:2},'0','.']
]);
