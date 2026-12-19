import {
  authorizationUrl, createOAuthState, isAllowedStartRequest,
  sendMethodNotAllowed, securityHeaders, stateCookie
} from '../../lib/github-oauth.js';

export default function handler(request,response){
  if(request.method!=='GET')return sendMethodNotAllowed(response);
  securityHeaders(response);
  if(!isAllowedStartRequest(request)){
    response.status(403).setHeader('Content-Type','text/plain; charset=utf-8').send('请从 PlateLab 页面发起 GitHub 登录。');
    return;
  }
  if(!process.env.GITHUB_CLIENT_SECRET){
    response.status(503).setHeader('Content-Type','text/plain; charset=utf-8').send('GitHub 一键登录服务尚未完成配置。');
    return;
  }
  try{
    const state=createOAuthState();
    response.setHeader('Set-Cookie',stateCookie(state));
    response.redirect(302,authorizationUrl(request,state));
  }catch{
    response.status(500).setHeader('Content-Type','text/plain; charset=utf-8').send('无法创建 GitHub 登录请求，请稍后重试。');
  }
}
