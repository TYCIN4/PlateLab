export const GITHUB_CLIENT_ID='Ov23liI3BEq52TihhVUk';
export const GITHUB_OAUTH_PROXY='https://platelab-oauth.vercel.app';

export const PRESET_PREFIX='PlateLab-preset:';
export const AUTH_KEY='PlateLab-github-auth';
export const META_KEY='PlateLab-github-meta';
export const GIST_FILENAME='platelab-presets.json';
export const GIST_DESCRIPTION='PlateLab 预设同步（由 PlateLab 自动维护）';

const API='https://api.github.com';

async function responseJson(response,label){
  let data;
  try{data=await response.json();}
  catch{throw Error(`${label}返回了无法解析的数据`);}
  if(!response.ok){
    const error=Error(data?.message||data?.error_description||data?.error||`${label}失败（${response.status}）`);
    error.status=response.status;
    throw error;
  }
  return data;
}

export function githubOAuthStartUrl(proxy=GITHUB_OAUTH_PROXY){
  const base=String(proxy||'').trim().replace(/\/+$/,'');
  if(!base)throw Error('GitHub 一键登录服务尚未配置');
  return `${base}/api/oauth/start`;
}

export function githubOAuthOrigin(proxy=GITHUB_OAUTH_PROXY){
  const base=String(proxy||'').trim();
  if(!base)throw Error('GitHub 一键登录服务尚未配置');
  const url=new URL(base);
  if(url.protocol!=='https:')throw Error('GitHub 一键登录服务必须使用 HTTPS');
  return url.origin;
}

function apiHeaders(token,json=false){
  const headers={
    Accept:'application/vnd.github+json',
    'X-GitHub-Api-Version':'2022-11-28'
  };
  if(token)headers.Authorization=`Bearer ${token}`;
  if(json)headers['Content-Type']='application/json';
  return headers;
}

async function apiRequest(url,{token,method='GET',body,fetchImpl=fetch}={}){
  const response=await fetchImpl(url,{
    method,
    headers:apiHeaders(token,body!==undefined),
    body:body===undefined?undefined:JSON.stringify(body)
  });
  return responseJson(response,'GitHub API ');
}

export function githubUser(token,{fetchImpl=fetch}={}){
  return apiRequest(`${API}/user`,{token,fetchImpl});
}

export function readGitHubAuth(storage=globalThis.localStorage){
  try{
    const value=JSON.parse(storage?.getItem(AUTH_KEY)??'null');
    if(typeof value?.token==='string' && value.token && typeof value.login==='string')return value;
  }catch{}
  return null;
}

export function saveGitHubAuth(auth,storage=globalThis.localStorage){
  storage?.setItem(AUTH_KEY,JSON.stringify(auth));
}

export function clearGitHubAuth(storage=globalThis.localStorage){
  try{storage?.removeItem(AUTH_KEY);}catch{}
}

function normalizeEntry(id,value){
  if(!id || typeof value?.name!=='string' || !value.name.trim() || !value.project || typeof value.project!=='object')return null;
  return {
    id,
    name:value.name.trim().slice(0,40),
    project:value.project,
    updatedAt:Number.isFinite(value.updatedAt)?value.updatedAt:0
  };
}

export function collectLocalPresets(storage=globalThis.localStorage){
  const presets=new Map(),entries=[];
  if(!storage)return {presets,tombstones:{}};
  try{
    for(let i=0;i<storage.length;i++)entries.push(storage.key(i));
  }catch{}
  for(const key of entries){
    if(!key?.startsWith(PRESET_PREFIX))continue;
    try{
      const entry=normalizeEntry(key.slice(PRESET_PREFIX.length),JSON.parse(storage.getItem(key)));
      if(entry)presets.set(entry.id,entry);
    }catch{}
  }
  const tombstones={};
  try{
    const meta=JSON.parse(storage.getItem(META_KEY)??'null');
    for(const [id,time] of Object.entries(meta?.tombstones??{})){
      if(typeof id==='string' && Number.isFinite(time) && time>0)tombstones[id]=time;
    }
  }catch{}
  return {presets,tombstones};
}

export function recordPresetDeleted(id,{storage=globalThis.localStorage,now=Date.now()}={}){
  if(!storage || !id)return;
  const {tombstones}=collectLocalPresets(storage);
  tombstones[id]=now;
  try{storage.setItem(META_KEY,JSON.stringify({tombstones}));}catch{}
}

const emptyRemote=()=>({presets:new Map(),tombstones:{},updatedAt:0});

export function parsePresetPayload(text){
  if(typeof text!=='string' || !text.trim())return emptyRemote();
  let data;
  try{data=JSON.parse(text);}catch{throw Error('GitHub 上的预设文件不是有效的 JSON');}
  if(data?.app!=='PlateLab' || data?.type!=='presets' || data?.version!==1 || !Array.isArray(data.presets))
    throw Error('GitHub 上的预设文件格式不兼容');
  const presets=new Map(),tombstones={};
  for(const item of data.presets){
    const entry=normalizeEntry(typeof item?.id==='string'?item.id:'',item);
    if(entry)presets.set(entry.id,entry);
  }
  for(const [id,time] of Object.entries(data.tombstones??{})){
    if(typeof id==='string' && Number.isFinite(time) && time>0)tombstones[id]=time;
  }
  return {presets,tombstones,updatedAt:Number.isFinite(data.updatedAt)?data.updatedAt:0};
}

export function mergePresetStates(local,remote,now=Date.now()){
  const ids=new Set([
    ...local.presets.keys(),...Object.keys(local.tombstones),
    ...remote.presets.keys(),...Object.keys(remote.tombstones)
  ]);
  const presets=new Map(),tombstones={};
  for(const id of ids){
    const candidates=[];
    const localEntry=local.presets.get(id),remoteEntry=remote.presets.get(id);
    if(localEntry)candidates.push({kind:'preset',time:localEntry.updatedAt||0,priority:1,entry:localEntry});
    if(local.tombstones[id])candidates.push({kind:'deleted',time:local.tombstones[id],priority:2});
    if(remoteEntry)candidates.push({kind:'preset',time:remoteEntry.updatedAt||0,priority:0,entry:remoteEntry});
    if(remote.tombstones[id])candidates.push({kind:'deleted',time:remote.tombstones[id],priority:2});
    if(!candidates.length)continue;
    candidates.sort((a,b)=>b.time-a.time || b.priority-a.priority);
    const winner=candidates[0],time=winner.time||now;
    if(winner.kind==='deleted')tombstones[id]=time;
    else presets.set(id,{id,name:winner.entry.name,project:winner.entry.project,updatedAt:time});
  }
  return {presets,tombstones};
}

function snapshot(state){
  return JSON.stringify({
    presets:[...state.presets.values()]
      .sort((a,b)=>a.id.localeCompare(b.id))
      .map(entry=>[entry.id,entry.name,entry.updatedAt,entry.project]),
    tombstones:Object.entries(state.tombstones).sort(([a],[b])=>a.localeCompare(b))
  });
}

function payloadFor(state,now){
  return {
    app:'PlateLab',
    type:'presets',
    version:1,
    updatedAt:now,
    presets:[...state.presets.values()]
      .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.id.localeCompare(b.id))
      .map(({id,name,project,updatedAt})=>({id,name,project,updatedAt})),
    tombstones:Object.fromEntries(Object.entries(state.tombstones).sort(([a],[b])=>a.localeCompare(b)))
  };
}

export function applyMergedPresets(state,{storage=globalThis.localStorage}={}){
  if(!storage)return false;
  let changed=false;
  const currentKeys=[];
  try{
    for(let i=0;i<storage.length;i++)currentKeys.push(storage.key(i));
  }catch{}
  const wanted=new Set();
  for(const [id,entry] of state.presets){
    const key=PRESET_PREFIX+id;
    wanted.add(key);
    const value=JSON.stringify({name:entry.name,project:entry.project,updatedAt:entry.updatedAt});
    try{
      if(storage.getItem(key)!==value){storage.setItem(key,value);changed=true;}
    }catch{
      throw Error('写入浏览器本地存储失败，请检查剩余空间或隐私设置');
    }
  }
  for(const key of currentKeys){
    if(key?.startsWith(PRESET_PREFIX) && !wanted.has(key)){
      try{storage.removeItem(key);changed=true;}catch{}
    }
  }
  const meta=JSON.stringify({tombstones:state.tombstones});
  try{
    if(storage.getItem(META_KEY)!==meta){storage.setItem(META_KEY,meta);changed=true;}
  }catch{}
  return changed;
}

async function findPresetGist(token,{fetchImpl=fetch}={}){
  for(let page=1;page<=5;page++){
    const list=await apiRequest(`${API}/gists?per_page=100&page=${page}`,{token,fetchImpl});
    if(!Array.isArray(list))break;
    const hit=list.find(gist=>gist.files?.[GIST_FILENAME] || gist.description===GIST_DESCRIPTION);
    if(hit)return hit.id;
    if(list.length<100)break;
  }
  return null;
}

async function readGist(token,gistId,{fetchImpl=fetch}={}){
  try{
    const gist=await apiRequest(`${API}/gists/${gistId}`,{token,fetchImpl});
    const file=gist.files?.[GIST_FILENAME];
    if(!file)return {id:gist.id,payload:emptyRemote()};
    let content=file.content??'';
    if(file.truncated && file.raw_url){
      const response=await fetchImpl(file.raw_url,{headers:apiHeaders(token)});
      content=await response.text();
    }
    return {id:gist.id,payload:parsePresetPayload(content)};
  }catch(error){
    if(error.status===404)return null;
    throw error;
  }
}

function gistBody(payload){
  return {
    description:GIST_DESCRIPTION,
    public:false,
    files:{[GIST_FILENAME]:{content:JSON.stringify(payload,null,2)}}
  };
}

export async function syncPresetGist(auth,{storage=globalThis.localStorage,fetchImpl=fetch,onStatus=()=>{},now=Date.now()}={}){
  if(!auth?.token)throw Error('尚未登录 GitHub');
  let gistId=auth.gistId,remote=null;
  if(gistId)remote=await readGist(auth.token,gistId,{fetchImpl});
  if(!remote){
    gistId=await findPresetGist(auth.token,{fetchImpl});
    if(gistId)remote=await readGist(auth.token,gistId,{fetchImpl});
  }
  const local=collectLocalPresets(storage);
  if(!remote){
    const merged=mergePresetStates(local,emptyRemote(),now);
    const payload=payloadFor(merged,now);
    onStatus('creating');
    const created=await apiRequest(`${API}/gists`,{
      token:auth.token,method:'POST',body:gistBody(payload),fetchImpl
    });
    applyMergedPresets(merged,{storage});
    return {gistId:created.id,changedLocal:true,changedRemote:true,payload};
  }
  const merged=mergePresetStates(local,remote.payload,now);
  const localChanged=applyMergedPresets(merged,{storage});
  const changedRemote=snapshot(merged)!==snapshot(remote.payload);
  let payload=remote.payload;
  if(changedRemote){
    payload=payloadFor(merged,now);
    onStatus('uploading');
    await apiRequest(`${API}/gists/${remote.id}`,{
      token:auth.token,method:'PATCH',body:gistBody(payload),fetchImpl
    });
  }
  return {gistId:remote.id,changedLocal:localChanged,changedRemote,payload};
}
