import {
  clearStateCookie, exchangeCode, parseCookies, requestQuery,
  sendMethodNotAllowed, sendResult, securityHeaders, STATE_COOKIE, stateMatches
} from '../../lib/github-oauth.js';

export default async function handler(request,response){
  if(request.method!=='GET')return sendMethodNotAllowed(response);
  securityHeaders(response);
  response.setHeader('Set-Cookie',clearStateCookie());
  const query=requestQuery(request);
  const cookies=parseCookies(request.headers?.cookie||'');
  if(!stateMatches(cookies[STATE_COOKIE],query.state)){
    sendResult(response,{error:'登录请求已失效，请回到 PlateLab 重新点击 GitHub 登录。'},400);
    return;
  }
  if(query.error){
    sendResult(response,{error:query.error==='access_denied'?'你取消了 GitHub 授权。':'GitHub 授权未完成，请重试。'},400);
    return;
  }
  if(typeof query.code!=='string'||!query.code||query.code.length>512){
    sendResult(response,{error:'GitHub 未返回有效的授权码，请重试。'},400);
    return;
  }
  try{
    const result=await exchangeCode(request,query.code);
    sendResult(response,{token:result.access_token,scope:result.scope});
  }catch(error){
    sendResult(response,{error:error.message||'GitHub 登录失败，请稍后重试。'},502);
  }
}
