import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const GITHUB_CLIENT_ID='Ov23liI3BEq52TihhVUk';
export const PLATELAB_ORIGIN='https://tycin4.github.io';
export const OAUTH_SCOPE='gist read:user';

export const STATE_COOKIE='platelab_oauth_state';
export const STATE_PATH='/api/oauth';

const AUTHORIZE_URL='https://github.com/login/oauth/authorize';
const ACCESS_TOKEN_URL='https://github.com/login/oauth/access_token';

function header(request,name){
  const value=request?.headers?.[name];
  return Array.isArray(value)?value[0]:value||'';
}

export function requestQuery(request){
  if(request?.query && typeof request.query==='object')return request.query;
  try{return Object.fromEntries(new URL(request?.url||'/',`${PLATELAB_ORIGIN}`).searchParams);}
  catch{return {};}
}

export function parseCookies(value=''){
  return String(value).split(';').reduce((cookies,part)=>{
    const index=part.indexOf('=');
    if(index<1)return cookies;
    const name=part.slice(0,index).trim();
    const raw=part.slice(index+1).trim();
    try{cookies[name]=decodeURIComponent(raw);}catch{cookies[name]=raw;}
    return cookies;
  },{});
}

export function isAllowedStartRequest(request){
  try{return new URL(header(request,'referer')).origin===PLATELAB_ORIGIN;}
  catch{return false;}
}

export function callbackUrl(request){
  const configured=String(process.env.GITHUB_OAUTH_CALLBACK_URL||'').trim();
  if(configured)return configured;
  const host=header(request,'x-forwarded-host')||header(request,'host');
  if(!host)throw Error('无法确定 GitHub 登录回调地址');
  const forwarded=header(request,'x-forwarded-proto').split(',')[0].trim();
  const protocol=forwarded||header(request,'x-forwarded-protocol')||'https';
  return `${protocol}://${host}/api/oauth/callback`;
}

export function createOAuthState(){
  return randomBytes(24).toString('base64url');
}

export function stateMatches(expected,actual){
  if(typeof expected!=='string'||typeof actual!=='string')return false;
  const left=createHash('sha256').update(expected).digest();
  const right=createHash('sha256').update(actual).digest();
  return timingSafeEqual(left,right);
}

export function stateCookie(value,maxAge=600){
  const attributes=[`${STATE_COOKIE}=${encodeURIComponent(value)}`,'Path='+STATE_PATH,'HttpOnly','Secure','SameSite=Lax',`Max-Age=${maxAge}`];
  return attributes.join('; ');
}

export function clearStateCookie(){
  return stateCookie('',0);
}

export function authorizationUrl(request,state){
  const params=new URLSearchParams({
    client_id:GITHUB_CLIENT_ID,
    redirect_uri:callbackUrl(request),
    scope:OAUTH_SCOPE,
    state
  });
  return `${AUTHORIZE_URL}?${params}`;
}

export async function exchangeCode(request,code,{fetchImpl=fetch}={}){
  const clientSecret=String(process.env.GITHUB_CLIENT_SECRET||'').trim();
  if(!clientSecret)throw Error('GitHub 登录服务尚未配置 Client Secret');
  const response=await fetchImpl(ACCESS_TOKEN_URL,{
    method:'POST',
    headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({
      client_id:GITHUB_CLIENT_ID,
      client_secret:clientSecret,
      code,
      redirect_uri:callbackUrl(request)
    }).toString()
  });
  let data;
  try{data=await response.json();}
  catch{throw Error('GitHub 返回了无法解析的授权结果');}
  if(!response.ok || data?.error){
    console.error('GitHub OAuth token exchange failed',{
      status:response.status,
      error:data?.error,
      description:data?.error_description,
      callback:callbackUrl(request)
    });
    throw Error(data?.error_description||data?.error||`GitHub 授权失败（${response.status}）`);
  }
  if(!data?.access_token)throw Error('GitHub 未返回有效的登录凭据');
  return data;
}

export function securityHeaders(response){
  response.setHeader('Cache-Control','no-store, max-age=0');
  response.setHeader('Pragma','no-cache');
  response.setHeader('Referrer-Policy','no-referrer');
  response.setHeader('X-Content-Type-Options','nosniff');
}

function escapeHtml(value){
  return String(value).replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[char]);
}

function scriptJson(value){
  return JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}

export function resultPage({token,scope,error}={}){
  const payload=error?{type:'platelab-github-auth',error}:{type:'platelab-github-auth',token,scope:scope||''};
  const success=!error;
  const title=success?'GitHub 登录成功':'GitHub 登录未完成';
  const message=success?'授权成功，正在返回 PlateLab…':error;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'">
  <title>${escapeHtml(title)}</title>
  <style>
    :root{color-scheme:light;font-family:"Segoe UI","Microsoft YaHei",sans-serif;color:#18232d;background:#f4f7f8}
    body{min-height:100vh;margin:0;display:grid;place-items:center;padding:24px;box-sizing:border-box}
    main{width:min(440px,100%);padding:28px;border:1px solid #dbe3e8;border-radius:10px;background:#fff;text-align:center}
    i{display:grid;place-items:center;width:44px;height:44px;margin:0 auto 14px;border-radius:50%;background:${success?'#e6f7f4':'#fff0ee'};color:${success?'#008c7e':'#bd3d2f'};font:700 24px/1 sans-serif;font-style:normal}
    h1{margin:0 0 8px;font-size:19px}p{margin:0;color:#63717d;line-height:1.6;overflow-wrap:anywhere}
  </style>
</head>
<body>
  <main>
    <i>${success?'✓':'!'}</i>
    <h1>${escapeHtml(title)}</h1>
    <p id="status">${escapeHtml(message)}</p>
  </main>
  <script>
    const payload=${scriptJson(payload)};
    if(window.opener){
      window.opener.postMessage(payload,${scriptJson(PLATELAB_ORIGIN)});
      window.close();
    }
  </script>
</body>
</html>`;
}

export function sendResult(response,payload,status=200){
  securityHeaders(response);
  response.status(status);
  response.setHeader('Content-Type','text/html; charset=utf-8');
  response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'");
  response.send(resultPage(payload));
}

export function sendMethodNotAllowed(response){
  securityHeaders(response);
  response.status(405).setHeader('Allow','GET').send('Method Not Allowed');
}
