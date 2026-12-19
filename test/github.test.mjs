import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_PREFIX, AUTH_KEY, META_KEY,
  githubOAuthStartUrl, githubOAuthOrigin,
  readGitHubAuth, saveGitHubAuth, clearGitHubAuth,
  collectLocalPresets, recordPresetDeleted, mergePresetStates, applyMergedPresets,
  parsePresetPayload, syncPresetGist
} from '../src/github.js';
import startHandler from '../api/oauth/start.js';
import callbackHandler from '../api/oauth/callback.js';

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
const proxyResponse=()=>{
  const output={headers:{},statusCode:200,body:''};
  const response={
    setHeader(name,value){output.headers[name.toLowerCase()]=value;return response;},
    status(code){output.statusCode=code;return response;},
    redirect(code,location){output.statusCode=code;output.headers.location=location;return response;},
    json(value){output.body=JSON.stringify(value);output.json=value;return response;},
    send(value){output.body=value;return response;},
    end(){return response;}
  };
  return {response,output};
};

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

test('GitHub one-click login builds the authorization URL and validates its HTTPS origin',()=>{
  assert.equal(githubOAuthStartUrl('https://auth.platelab.example/'),'https://auth.platelab.example/api/oauth/start');
  assert.equal(githubOAuthOrigin('https://auth.platelab.example/path'),'https://auth.platelab.example');
  assert.throws(()=>githubOAuthStartUrl(''),/尚未配置/);
  assert.throws(()=>githubOAuthOrigin('http://auth.platelab.example'),/必须使用 HTTPS/);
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

test('GitHub OAuth proxy performs one-click authorization without exposing the client secret',async()=>{
  const original=globalThis.fetch;
  const originalSecret=process.env.GITHUB_CLIENT_SECRET;
  const originalCallback=process.env.GITHUB_OAUTH_CALLBACK_URL;
  process.env.GITHUB_CLIENT_SECRET='server-only-secret';
  process.env.GITHUB_OAUTH_CALLBACK_URL='https://auth.platelab.example/api/oauth/callback';
  const calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push([url,options]);
    return response({access_token:'github-login-token',scope:'gist,read:user',token_type:'bearer'});
  };
  try{
    const start=proxyResponse();
    startHandler({
      method:'GET',
      headers:{referer:'https://tycin4.github.io/PlateLab/',host:'auth.platelab.example'}
    },start.response);
    assert.equal(start.output.statusCode,302);
    assert.match(start.output.headers['cache-control'],/no-store/);
    assert.match(start.output.headers['set-cookie'],/HttpOnly/);
    assert.match(start.output.headers['set-cookie'],/Secure/);
    const authorize=new URL(start.output.headers.location);
    assert.equal(authorize.origin,'https://github.com');
    assert.equal(authorize.searchParams.get('client_id'),'Ov23liI3BEq52TihhVUk');
    assert.equal(authorize.searchParams.get('redirect_uri'),'https://auth.platelab.example/api/oauth/callback');
    assert.equal(authorize.searchParams.get('scope'),'gist read:user');
    const state=authorize.searchParams.get('state');
    assert.match(state,/^[A-Za-z0-9_-]{32}$/);

    const deniedStart=proxyResponse();
    startHandler({method:'GET',headers:{referer:'https://evil.example/'}},deniedStart.response);
    assert.equal(deniedStart.output.statusCode,403);

    const invalidState=proxyResponse();
    await callbackHandler({
      method:'GET',
      headers:{cookie:'platelab_oauth_state=wrong'},
      query:{code:'code',state}
    },invalidState.response);
    assert.equal(invalidState.output.statusCode,400);
    assert.equal(calls.length,0);

    const callback=proxyResponse();
    await callbackHandler({
      method:'GET',
      headers:{cookie:`platelab_oauth_state=${encodeURIComponent(state)}`},
      query:{code:'temporary-code',state}
    },callback.response);
    assert.equal(callback.output.statusCode,200);
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],'https://github.com/login/oauth/access_token');
    const exchange=new URLSearchParams(calls[0][1].body);
    assert.equal(exchange.get('client_id'),'Ov23liI3BEq52TihhVUk');
    assert.equal(exchange.get('client_secret'),'server-only-secret');
    assert.equal(exchange.get('code'),'temporary-code');
    assert.equal(exchange.get('redirect_uri'),'https://auth.platelab.example/api/oauth/callback');
    assert.match(callback.output.headers['cache-control'],/no-store/);
    assert.match(callback.output.headers['set-cookie'],/Max-Age=0/);
    assert.equal(callback.output.headers.location,undefined);
    assert.match(callback.output.body,/tycin4\.github\.io/);
    assert.match(callback.output.body,/github-login-token/);
    assert.doesNotMatch(callback.output.body,/server-only-secret/);
  }finally{
    globalThis.fetch=original;
    if(originalSecret===undefined)delete process.env.GITHUB_CLIENT_SECRET;
    else process.env.GITHUB_CLIENT_SECRET=originalSecret;
    if(originalCallback===undefined)delete process.env.GITHUB_OAUTH_CALLBACK_URL;
    else process.env.GITHUB_OAUTH_CALLBACK_URL=originalCallback;
  }
});
