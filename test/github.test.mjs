import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_PREFIX, AUTH_KEY, META_KEY,
  beginDeviceFlow, pollDeviceToken,
  readGitHubAuth, saveGitHubAuth, clearGitHubAuth,
  collectLocalPresets, recordPresetDeleted, mergePresetStates, applyMergedPresets,
  parsePresetPayload, syncPresetGist
} from '../src/github.js';

class MemoryStorage {
  constructor(values={}){this.data=new Map(Object.entries(values));}
  get length(){return this.data.size;}
  key(index){return [...this.data.keys()][index]??null;}
  getItem(key){return this.data.has(key)?this.data.get(key):null;}
  setItem(key,value){this.data.set(String(key),String(value));}
  removeItem(key){this.data.delete(key);}
}

const preset=(id,name,updatedAt)=>({
  id,name,updatedAt,project:{raw:`["${name}"]`,cfg:{},edits:{},layer:'plate',areas:{}}
});
const put=(storage,entries)=>{
  for(const entry of entries){
    storage.setItem(PRESET_PREFIX+entry.id,JSON.stringify({name:entry.name,project:entry.project,updatedAt:entry.updatedAt}));
  }
};
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data,text:async()=>typeof data==='string'?data:JSON.stringify(data)});

test('GitHub preset merge restores cloud entries, keeps newer edits and propagates deletions',()=>{
  const storage=new MemoryStorage();
  put(storage,[
    preset('a','Local A',100),
    preset('b','Local B',200),
    preset('e','Local E',450),
    preset('f','Local Legacy',0)
  ]);
  recordPresetDeleted('d',{storage,now:400});
  const remote={
    updatedAt:500,
    presets:new Map([
      ['b',preset('b','Remote B',300)],
      ['c',preset('c','Remote C',250)],
      ['d',preset('d','Remote D',300)],
      ['e',preset('e','Remote E',450)]
    ]),
    tombstones:{e:500}
  };
  const merged=mergePresetStates(collectLocalPresets(storage),remote,1000);
  assert.deepEqual([...merged.presets.keys()].sort(),['a','b','c','f']);
  assert.equal(merged.presets.get('a').name,'Local A');
  assert.equal(merged.presets.get('b').name,'Remote B');
  assert.equal(merged.presets.get('c').name,'Remote C');
  assert.equal(merged.presets.get('f').updatedAt,1000);
  assert.deepEqual(merged.tombstones,{d:400,e:500});
  assert.equal(applyMergedPresets(merged,{storage}),true);
  const restored=collectLocalPresets(storage);
  assert.deepEqual([...restored.presets.keys()].sort(),['a','b','c','f']);
  assert.deepEqual(restored.tombstones,{d:400,e:500});
  assert.deepEqual(JSON.parse(storage.getItem(META_KEY)),{tombstones:{d:400,e:500}});
});

test('GitHub preset payload validates format and timestamps',()=>{
  const parsed=parsePresetPayload(JSON.stringify({
    app:'PlateLab',type:'presets',version:1,updatedAt:123,
    presets:[{...preset('a','A',100),id:'a'},{id:'bad',name:'',project:{},updatedAt:1}],
    tombstones:{old:50,bad:'x'}
  }));
  assert.deepEqual([...parsed.presets.keys()],['a']);
  assert.deepEqual(parsed.tombstones,{old:50});
  assert.throws(()=>parsePresetPayload('{"app":"Other"}'),/格式不兼容/);
});

test('GitHub device flow uses the device-code grants and handles pending/slow-down responses',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push([url,options]);
    if(url.endsWith('/login/device/code'))return response({
      device_code:'dev',user_code:'ABCD-1234',verification_uri:'https://github.com/login/device',
      expires_in:900,interval:5
    });
    const count=calls.filter(([u])=>u.endsWith('/login/oauth/access_token')).length;
    if(count===1)return response({error:'authorization_pending'});
    if(count===2)return response({error:'slow_down',interval:10});
    return response({access_token:'token-123',token_type:'bearer'});
  };
  const flow=await beginDeviceFlow({clientId:'cid',fetchImpl});
  assert.equal(flow.user_code,'ABCD-1234');
  assert.match(calls[0][1].body,/scope=gist\+read%3Auser/);
  const waits=[];
  const data=await pollDeviceToken(flow,{clientId:'cid',fetchImpl,sleep:async()=>{},onWait:(seconds,text)=>waits.push([seconds,text])});
  assert.equal(data.access_token,'token-123');
  assert.deepEqual(waits[0], [5,'等待授权']);
  assert.equal(waits[1][0],10);
  const tokenCall=calls.at(-1)[1];
  assert.match(tokenCall.body,/grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code/);
});

test('GitHub sync creates a secret gist for local presets and restores it on another device',async()=>{
  const local=new MemoryStorage();
  put(local,[preset('local-1','80% 配列',100)]);
  let created;
  const fetchImpl=async(url,options={})=>{
    if(url.includes('/gists?per_page=100&page=1'))return response([]);
    if(url.endsWith('/gists') && options.method==='POST'){
      created=JSON.parse(options.body);
      return response({id:'gist-1'});
    }
    throw Error(`unexpected ${options.method??'GET'} ${url}`);
  };
  const result=await syncPresetGist({token:'token',gistId:null},{storage:local,fetchImpl,now:()=>1000});
  assert.equal(result.gistId,'gist-1');
  assert.equal(result.changedRemote,true);
  assert.equal(created.public,false);
  assert.equal(created.description,'PlateLab 预设同步（由 PlateLab 自动维护）');
  const file=created.files['platelab-presets.json'];
  const payload=JSON.parse(file.content);
  assert.equal(payload.presets[0].id,'local-1');
  assert.equal(payload.presets[0].updatedAt,100);

  const other=new MemoryStorage();
  let patched=false;
  const fetchOther=async(url,options={})=>{
    if(url.endsWith('/gists/gist-1'))return response({
      id:'gist-1',
      files:{'platelab-presets.json':{truncated:false,content:file.content}}
    });
    if(url.endsWith('/gists/gist-1') && options.method==='PATCH'){patched=true;return response({id:'gist-1'});}
    throw Error(`unexpected ${options.method??'GET'} ${url}`);
  };
  const restored=await syncPresetGist({token:'token',gistId:'gist-1'},{storage:other,fetchImpl:fetchOther,now:()=>2000});
  assert.equal(restored.changedLocal,true);
  assert.equal(patched,false);
  assert.equal(collectLocalPresets(other).presets.get('local-1').name,'80% 配列');
  assert.equal(reading(local),true);
  function reading(storage){
    const set=new Set(Array.from({length:storage.length},(_,i)=>storage.key(i)));
    return set.has(PRESET_PREFIX+'local-1');
  }
});

test('GitHub sync uploads local additions and deletions to an existing gist',async()=>{
  const storage=new MemoryStorage();
  put(storage,[preset('keep','Keep',100),preset('remove','Remove',100)]);
  const remote=JSON.stringify({
    app:'PlateLab',type:'presets',version:1,updatedAt:100,
    presets:[{...preset('keep','Keep',100),id:'keep'},{...preset('remove','Remove',100),id:'remove'}],
    tombstones:{}
  });
  storage.removeItem(PRESET_PREFIX+'remove');
  recordPresetDeleted('remove',{storage,now:300});
  put(storage,[preset('new','New',400)]);
  let body;
  const fetchImpl=async(url,options={})=>{
    if(url.endsWith('/gists/gist-1')&&(options.method??'GET')==='GET')return response({
      id:'gist-1',files:{'platelab-presets.json':{truncated:false,content:remote}}
    });
    if(url.endsWith('/gists/gist-1')&&options.method==='PATCH'){
      body=JSON.parse(options.body);return response({id:'gist-1'});
    }
    throw Error(`unexpected ${options.method??'GET'} ${url}`);
  };
  const result=await syncPresetGist({token:'token',gistId:'gist-1'},{storage,fetchImpl,now:()=>500});
  assert.equal(result.changedRemote,true);
  const payload=JSON.parse(body.files['platelab-presets.json'].content);
  assert.deepEqual(payload.presets.map(p=>p.id).sort(),['keep','new']);
  assert.deepEqual(payload.tombstones,{remove:300});
});

test('GitHub auth stays in browser storage and can be cleared',()=>{
  const storage=new MemoryStorage();
  saveGitHubAuth({token:'t',login:'tycin4',gistId:'g'},storage);
  assert.deepEqual(readGitHubAuth(storage),{token:'t',login:'tycin4',gistId:'g'});
  assert.ok(storage.getItem(AUTH_KEY));
  clearGitHubAuth(storage);
  assert.equal(readGitHubAuth(storage),null);
});
