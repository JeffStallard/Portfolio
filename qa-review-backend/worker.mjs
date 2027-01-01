// Cloudflare Worker. Deploy separately from the public Docusaurus site.
const OWNER = 'JeffStallard';
const OWNER_ID = 121772336;
const ORIGIN = 'https://jeffstallard.github.io';
const DASHBOARD = ORIGIN + '/Portfolio/dashboards/';
const LOGS = Object.freeze({'Portfolio': 1, 'Doc-Engineering': 97, 'Perryville': 18});
const COOKIE = '__Host-qa-oauth';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const minute = 60_000;
const headers = {'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'};
const cors = {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type', 'Vary':'Origin'};

export function allowedLog(repository, issue) {
  return typeof repository === 'string' && Object.hasOwn(LOGS, repository) && LOGS[repository] === issue;
}
function random() {return b64(crypto.getRandomValues(new Uint8Array(32)));}
function b64(bytes) {return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
function bytes(value) {return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));}
async function hash(value) {return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));}
async function aes(env) {
  const key = bytes(env.SESSION_KEY);
  if (key.length !== 32) throw new Error('Invalid session key');
  return crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt']);
}
async function encrypt(token, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},await aes(env),encoder.encode(token));
  return b64(iv) + '.' + b64(new Uint8Array(ciphertext));
}
async function decrypt(value, env) {
  const [iv, ciphertext] = value.split('.');
  return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv)},await aes(env),bytes(ciphertext)));
}
function response(body, status=200) {return Response.json(body,{status,headers:{...headers,...cors}});}
function redirect(url, cookie) {
  return new Response(null,{status:302,headers:{...headers,Location:url,...(cookie ? {'Set-Cookie':cookie} : {})}});
}
function clearCookie() {return COOKIE+'=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax';}
function callbackURL(env) {return env.BACKEND_ORIGIN + '/oauth/callback';}
function returnTo(repo, key, value) {
  const params = new URLSearchParams({[key]:value});
  if (Object.hasOwn(LOGS,repo)) params.set('repo',repo);
  return DASHBOARD + '#' + params.toString();
}
function validToken(value) {return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);}
async function body(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('Invalid body');
  const text = await request.text();
  if (text.length > 4096) throw new Error('Invalid body');
  return JSON.parse(text);
}
async function github(path, token, init={}) {
  const result = await fetch('https://api.github.com'+path,{
    ...init,headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
      Authorization:'Bearer '+token,'User-Agent':'Portfolio-QA-Review','Content-Type':'application/json'}});
  if (!result.ok) throw new Error('GitHub API error ('+result.status+')');
  return result.json();
}
async function latest(path, issue, token) {
  if (!issue.comments) return null;
  const page = Math.ceil(issue.comments/100);
  const comments = await github(path+'/comments?per_page=100&page='+page,token);
  return comments.at(-1)?.id ?? null;
}
export function matchesReview(issue, lastId, snapshot) {
  return issue.state === 'open' && issue.updated_at === snapshot.updatedAt &&
    issue.comments === snapshot.commentCount && lastId === snapshot.latestCommentId;
}

async function login(request, env, url) {
  const repo = url.searchParams.get('repo');
  if (!Object.hasOwn(LOGS,repo)) return response({error:'Unknown QA review log.'},400);
  await env.DB.prepare('DELETE FROM oauth_states WHERE expires < ?').bind(Date.now()).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()).run();
  const state=random(), verifier=random(), expires=Date.now()+10*minute;
  await env.DB.prepare('INSERT INTO oauth_states (hash, verifier, repo, expires) VALUES (?, ?, ?, ?)')
    .bind(await hash(state),verifier,repo,expires).run();
  const params=new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,redirect_uri:callbackURL(env),
    state,code_challenge:await hash(verifier),code_challenge_method:'S256'});
  return redirect('https://github.com/login/oauth/authorize?'+params,
    COOKIE+'='+state+'; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=Lax');
}
async function callback(request, env, url) {
  const state=url.searchParams.get('state'), code=url.searchParams.get('code');
  const cookie=request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if (!validToken(state) || state !== cookie || !code) return redirect(returnTo('', 'qa-error','sign-in'),clearCookie());
  const stored=await env.DB.prepare('DELETE FROM oauth_states WHERE hash = ? AND expires > ? RETURNING verifier, repo')
    .bind(await hash(state),Date.now()).first();
  if (!stored) return redirect(returnTo('', 'qa-error','sign-in'),clearCookie());
  try {
    const result=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{
      Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,
        code,redirect_uri:callbackURL(env),code_verifier:stored.verifier})});
    if (!result.ok) throw new Error('OAuth exchange rejected');
    const token=await result.json();
    if (typeof token.access_token !== 'string' || token.error) throw new Error('No access token');
    const user=await github('/user',token.access_token);
    if (user.id !== OWNER_ID || user.login.toLowerCase() !== OWNER.toLowerCase()) throw new Error('Not owner');
    const oneTime=random();
    const expires=Date.now()+Math.min(30*minute,(Number(token.expires_in)||1800)*1000);
    await env.DB.prepare('INSERT INTO sessions (hash, token, expires, kind, redeem_by) VALUES (?, ?, ?, ?, ?)')
      .bind(await hash(oneTime),await encrypt(token.access_token,env),expires,'exchange',Date.now()+minute).run();
    return redirect(returnTo(stored.repo,'qa-code',oneTime),clearCookie());
  } catch {return redirect(returnTo(stored.repo,'qa-error','sign-in'),clearCookie());}
}
async function exchange(request, env) {
  const {code}=await body(request);
  if (!validToken(code)) return response({error:'Invalid sign-in code.'},401);
  const session=random();
  // Atomic single-use conversion: only the opaque session hash is retained.
  const stored=await env.DB.prepare("UPDATE sessions SET hash=?, kind='session', redeem_by=NULL WHERE hash=? AND kind='exchange' AND redeem_by>? AND expires>? RETURNING expires")
    .bind(await hash(session),await hash(code),Date.now(),Date.now()).first();
  if (!stored) return response({error:'Sign-in code expired or already used.'},401);
  return response({session,expires:stored.expires});
}
async function activeSession(request, env) {
  const value=request.headers.get('Authorization')?.slice(7);
  if (!request.headers.get('Authorization')?.startsWith('Bearer ') || !validToken(value)) return null;
  const stored=await env.DB.prepare("SELECT token FROM sessions WHERE hash=? AND kind='session' AND expires>?")
    .bind(await hash(value),Date.now()).first();
  return stored ? decrypt(stored.token,env) : null;
}
async function acknowledge(request, env) {
  const token=await activeSession(request,env);
  if (!token) return response({error:'Owner sign-in required or expired.'},401);
  const snapshot=await body(request);
  if (!allowedLog(snapshot.repository,snapshot.issue)) return response({error:'Unknown QA review log.'},403);
  if (typeof snapshot.updatedAt !== 'string' || !Number.isSafeInteger(snapshot.commentCount) ||
      snapshot.commentCount < 0 || (snapshot.latestCommentId !== null && !Number.isSafeInteger(snapshot.latestCommentId)))
    return response({error:'Invalid review snapshot.'},400);
  const path='/repos/'+OWNER+'/'+snapshot.repository+'/issues/'+snapshot.issue;
  const issue=await github(path,token);
  const lastId=await latest(path,issue,token);
  if (issue.pull_request || !matchesReview(issue,lastId,snapshot))
    return response({error:'The review log changed. Refresh before acknowledging.'},409);
  const current=await github(path,token);
  if (!matchesReview(current,lastId,snapshot)) return response({error:'The review log changed. Refresh before acknowledging.'},409);
  await github(path,token,{method:'PATCH',body:JSON.stringify({state:'closed',state_reason:'completed'})});
  const after=await github(path,token);
  const afterId=await latest(path,after,token);
  if (after.comments !== snapshot.commentCount || afterId !== snapshot.latestCommentId) {
    if (after.state === 'closed') await github(path,token,{method:'PATCH',body:JSON.stringify({state:'open'})});
    return response({error:'A new report arrived during acknowledgment. Review the updated log.'},409);
  }
  if (after.state !== 'closed') return response({error:'The log reopened. Review the updated log.'},409);
  return response({state:'closed'});
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    if (url.origin !== env.BACKEND_ORIGIN) return response({error:'Invalid service origin.'},403);
    if (request.method==='GET' && url.pathname==='/health') return response({status:'ok'});
    if (request.method==='GET' && url.pathname==='/login') {
      try {return await login(request,env,url);} catch {return response({error:'Sign-in temporarily unavailable.'},502);}
    }
    if (request.method==='GET' && url.pathname==='/oauth/callback') {
      try {return await callback(request,env,url);} catch {return redirect(returnTo('','qa-error','sign-in'),clearCookie());}
    }
    if (request.headers.get('Origin') !== ORIGIN) return response({error:'Origin not allowed.'},403);
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,...cors}});
    if (request.method!=='POST') return response({error:'Not found.'},404);
    try {
      if (url.pathname==='/session/exchange') return await exchange(request,env);
      if (url.pathname==='/qa/acknowledge') return await acknowledge(request,env);
      return response({error:'Not found.'},404);
    } catch {return response({error:'QA service request failed. Refresh the log and try again.'},502);}
  },
};
