// Cloudflare Worker. Deploy separately from the public Docusaurus site.
const OWNER = 'JeffStallard';
const OWNER_ID = 121772336;
const ORIGIN = 'https://jeffstallard.github.io';
const DASHBOARD = ORIGIN + '/Portfolio/dashboards/';
const REPOS = ['Documentation-Pipeline','Doc-Engineering','Perryville','Portfolio'];
const COOKIE = '__Host-publishing-oauth';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const minute = 60_000;
const headers = {'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'};
const cors = {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type', 'Vary':'Origin'};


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
function returnTo(repo, key, value, retryAt) {
  const params = new URLSearchParams({[key]:value});
  if (Number.isSafeInteger(retryAt)) params.set('pub-retry-at',String(retryAt));
  return DASHBOARD + '#' + params.toString();
}
export function oauthRetryAt(result, now=Date.now()) {
  let deadline=now+minute;
  const retry=result.headers.get('Retry-After')?.trim();
  if (retry) {
    const value=/^\d+$/.test(retry)?now+Number(retry)*1000:Date.parse(retry);
    if (Number.isSafeInteger(value)&&value>deadline) deadline=value;
  }
  if (result.headers.get('X-RateLimit-Remaining')==='0') {
    const reset=result.headers.get('X-RateLimit-Reset')?.trim();
    const value=reset&&/^\d+$/.test(reset)?Number(reset)*1000:NaN;
    if (Number.isSafeInteger(value)&&value>deadline) deadline=value;
  }
  return deadline;
}
function rateLimitReturn(repo,result) {
  return redirect(returnTo(repo,'pub-error','sign-in-rate-limited',oauthRetryAt(result)),clearCookie());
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
      Authorization:'Bearer '+token,'User-Agent':'Portfolio-Publishing','Content-Type':'application/json'}});
  if (!result.ok) {const error=Object.assign(new Error('GitHub API rejected the operation (HTTP '+result.status+').'),{status:result.status});throw error;}
  return result.json();
}
async function login(request, env, url) {
  const repo = 'Portfolio';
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
  if (!validToken(state) || state !== cookie || !code) return redirect(returnTo('', 'pub-error','sign-in'),clearCookie());
  const stored=await env.DB.prepare('DELETE FROM oauth_states WHERE hash = ? AND expires > ? RETURNING verifier, repo')
    .bind(await hash(state),Date.now()).first();
  if (!stored) return redirect(returnTo('', 'pub-error','sign-in'),clearCookie());
  let failure='exchange';
  try {
    const result=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{
      Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,
        code,redirect_uri:callbackURL(env),code_verifier:stored.verifier})});
    if (result.status===429 || (result.status===403 &&
      (result.headers.has('Retry-After')||result.headers.get('X-RateLimit-Remaining')==='0'))) {
      return rateLimitReturn(stored.repo,result);
    }
    if (!result.ok) {failure='exchange-http-'+result.status;throw new Error('OAuth exchange rejected');}
    failure='exchange-response';
    const token=await result.json();
    if (token.error==='rate_limit_exceeded') return rateLimitReturn(stored.repo,result);
    if (typeof token.access_token !== 'string' || token.error) {
      const known=['bad_verification_code','incorrect_client_credentials','redirect_uri_mismatch','unverified_user_email','bad_code_verifier','unsupported_grant_type','access_denied','rate_limit_exceeded'];
      failure='exchange-'+(known.includes(token.error)?token.error:'rejected');
      throw new Error('No access token');
    }
    failure='identity';
    const user=await github('/user',token.access_token);
    if (user.id !== OWNER_ID || user.login.toLowerCase() !== OWNER.toLowerCase()) throw new Error('Not owner');
    failure='session-key';
    const encrypted=await encrypt(token.access_token,env);
    failure='session-storage';
    const oneTime=random();
    const expires=Date.now()+Math.min(30*minute,(Number(token.expires_in)||1800)*1000);
    await env.DB.prepare('INSERT INTO sessions (hash, token, expires, kind, redeem_by) VALUES (?, ?, ?, ?, ?)')
      .bind(await hash(oneTime),encrypted,expires,'exchange',Date.now()+minute).run();
    return redirect(returnTo(stored.repo,'pub-code',oneTime),clearCookie());
  } catch {return redirect(returnTo(stored.repo,'pub-error','sign-in-'+failure),clearCookie());}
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

const QA='Documentation Quality Assurance';
const WORKFLOWS=Object.freeze({'Doc-Engineering':'Build and publish Documentation Engineering Explorer','Perryville':'Build and publish Perryville Explorer','Portfolio':'Build and publish portfolio'});
const repoPath=repo=>'/repos/'+OWNER+'/'+repo;
const sha=value=>typeof value==='string' && /^[a-f0-9]{40}$/.test(value);
const validRepo=r=>REPOS.includes(r);
export function canonicalPull(pr,repo) {
  const full=OWNER+'/'+repo;
  return validRepo(repo) && pr.state==='open' && pr.head?.ref==='content' &&
    pr.base?.ref==='main' && pr.head?.repo?.full_name===full && pr.base?.repo?.full_name===full &&
    sha(pr.head.sha) && Number.isSafeInteger(pr.number);
}
function viewRun(run) {return run ? {status:run.status,conclusion:run.conclusion,runId:run.id,url:run.html_url} : null;}
function success(run) {return run?.status==='completed' && run.conclusion==='success';}
function firstRun(runs,name) {return runs.filter(r=>r.name===name).sort((a,b)=>b.run_number-a.run_number || b.run_attempt-a.run_attempt)[0];}
async function inspect(repo,token,env) {
  const path=repoPath(repo);
  const [main,content,pulls]=await Promise.all([
    github(path+'/branches/main',token),
    github(path+'/branches/content',token),
    github(path+'/pulls?state=open&head='+OWNER+':content&base=main&per_page=100',token)]);
  const prBrief=pulls.find(p=>canonicalPull(p,repo));
  const pr=prBrief ? await github(path+'/pulls/'+prBrief.number,token) : null;
  const same=main.commit.commit.tree.sha===content.commit.commit.tree.sha;
  const comparison=same ? null : await github(path+'/compare/'+main.commit.sha+'...'+content.commit.sha,token);
  const changed=!same && comparison.ahead_by>0;
  const row={repo,main:main.commit.sha,head:content.commit.sha,changed,
    blocked:!pr && changed?'Create a pull request first.':null,pr:null,qa:null,build:null,preview:null,production:null};
  if (WORKFLOWS[repo]) {
    const runs=(await github(path+'/actions/runs?branch=main&head_sha='+row.main+'&per_page=100',token)).workflow_runs.filter(run=>['push','workflow_dispatch','schedule'].includes(run.event));
    row.production=viewRun(firstRun(runs,WORKFLOWS[repo]));
  }
  if (!pr || !canonicalPull(pr,repo)) return row;
  row.pr={number:pr.number,head:pr.head.sha,base:row.main,url:pr.html_url,draft:pr.draft,title:pr.title,mergeable:pr.mergeable,mergeableState:pr.mergeable_state};
  if (pr.head.sha!==row.head) {row.blocked='The PR head differs from the current content branch.';return row;}
  if (WORKFLOWS[repo]) {
    const result=await github(path+'/actions/runs?event=pull_request&head_sha='+pr.head.sha+'&per_page=100',token);
    const runs=result.workflow_runs.filter(r=>r.head_sha===pr.head.sha && r.pull_requests?.some(p=>p.number===pr.number && p.base?.sha===row.main));
    const qa=firstRun(runs,QA), build=firstRun(runs,WORKFLOWS[repo]);
    row.qa=viewRun(qa); row.build=viewRun(build);
    if (repo==='Portfolio' && env.PREVIEW_PROJECT && build) {
      const jobList=(await github(path+'/actions/runs/'+build.id+'/jobs?per_page=100',token)).jobs;
      const preview=jobList.find(j=>j.name==='preview');
      row.preview=preview ? {status:preview.status,conclusion:preview.conclusion,url:'https://pr-'+pr.number+'.'+env.PREVIEW_PROJECT+'.pages.dev/Portfolio/'} : null;
      if (success(row.preview)) {
        if (!/^[a-z0-9-]+$/.test(env.PREVIEW_PROJECT)) row.preview.conclusion='invalid preview configuration';
        else {
          try {
            const stamp=await fetch(row.preview.url+'preview-build.json',{cache:'no-store',redirect:'error'});
            if (!stamp.ok || (await stamp.json()).commit!==pr.head.sha) row.preview.conclusion='stale preview';
          } catch {row.preview.conclusion='preview unavailable';}
        }
      }
    }
    if (!success(qa) || !success(build)) row.blocked='Current-base QA and build must pass.';
    if (repo==='Portfolio' && env.PREVIEW_PROJECT && !success(row.preview))
      row.blocked='Current PR preview must finish successfully.';
  }
  if (pr.draft) row.blocked='Draft PR.';
  else if (pr.mergeable!==true || !['clean','unstable','has_hooks'].includes(pr.mergeable_state))
    row.blocked='GitHub has not confirmed this PR is mergeable.';
  if (pr.mergeable_state==='unstable') row.blocked='Checks are not all green.';
  return row;
}
function dependencyReady(row) {
  return !row.changed && !row.pr && (!WORKFLOWS[row.repo] || success(row.production));
}
export function dependencies(rows) {
  const shared=rows.find(r=>r.repo==='Documentation-Pipeline');
  const features=rows.filter(r=>['Perryville','Doc-Engineering'].includes(r.repo));
  return rows.map(r=>{
    let blocked=r.blocked;
    if (r.pr && !blocked && r.repo!=='Documentation-Pipeline') {
      if (!dependencyReady(shared)) blocked='Resolve the shared pipeline PR first.';
      else if (r.repo==='Portfolio' && !features.every(dependencyReady))
        blocked='Wait for project PRs and current main-branch deployments.';
    }
    return {...r,blocked,eligible:!!r.pr && !blocked};
  });
}
async function status(token,env) {
  const rows=[];
  for (const repo of REPOS) rows.push(await inspect(repo,token,env));
  return dependencies(rows);
}
async function createAll(token,env,plan) {
  const rows=await status(token,env);
  const results=[];
  for (const row of rows) {
    const expected=plan.find(p=>p.repo===row.repo);
    if (row.pr || !row.changed) {results.push({repo:row.repo,result:row.pr?'Existing PR':'No unpublished changes'});continue;}
    if (!expected || expected.head!==row.head || expected.base!==row.main) {results.push({repo:row.repo,result:'Skipped: changes appeared or changed since review.'});continue;}
    try {
      const pr=await github(repoPath(row.repo)+'/pulls',token,{method:'POST',body:JSON.stringify({
        title:'Publish content changes',head:'content',base:'main',
        body:'Created from the Portfolio publishing dashboard. Review QA, build results and any preview before merging.'})});
      results.push({repo:row.repo,result:'PR created',url:pr.html_url});
    } catch(e) {results.push({repo:row.repo,result:e.status===422?'No changes or an existing PR; refresh.':'PR creation rejected; review GitHub.'});}
  }
  return results;
}
export function validPlan(plan) {
  return Array.isArray(plan) && plan.length>0 && plan.length<=REPOS.length &&
    plan.every(p=>p && validRepo(p.repo) &&
      Number.isSafeInteger(p.number) && p.number>0 && sha(p.head) && sha(p.base)) && new Set(plan.map(p=>p.repo)).size===plan.length;
}
async function mergeSelected(token,env,request) {
  const {plan,confirmed}=await body(request);
  if (confirmed!==true || !validPlan(plan)) return response({error:'Confirm a fresh reviewed merge plan.'},400);
  let rows=await status(token,env);
  const expected=rows.filter(r=>r.eligible).map(r=>({repo:r.repo,number:r.pr.number,head:r.head,base:r.main}));
  // The entire confirmation must match the current selection; do not silently add new PRs.
  if (plan.some(p=>!expected.some(e=>e.repo===p.repo&&e.number===p.number&&e.head===p.head&&e.base===p.base)))
    return response({error:'PR state changed or a dependency/check is blocked. Refresh and review again.'},409);
  const results=[];
  for (const repo of REPOS) {
    const p=plan.find(r=>r.repo===repo);
    if (!p) continue;
    // Refresh immediately before each merge and pass the reviewed head SHA to GitHub.
    const fresh=await inspect(repo,token,env);
    rows=dependencies(rows.map(r=>r.repo===repo?fresh:r));
    const current=rows.find(r=>r.repo===repo);
    if (!current.eligible || current.pr.number!==p.number || current.head!==p.head || current.main!==p.base) {
      results.push({repo,result:'Skipped: changed or blocked; refresh.'});continue;
    }
    try {
      const result=await github(repoPath(repo)+'/pulls/'+p.number+'/merge',token,{method:'PUT',
        body:JSON.stringify({sha:p.head,merge_method:'merge'})});
      results.push({repo,result:result.merged?'Merged; publishing will run':'GitHub did not merge the PR',url:current.pr.url});
    } catch(e) {results.push({repo,result:'GitHub rejected merge; review branch protection and checks.',url:current.pr.url});}
  }
  return response({results});
}

export default {async fetch(request,env){
  const url=new URL(request.url);
  if(url.origin!==env.BACKEND_ORIGIN)return response({error:'Invalid service origin.'},403);
  if(request.method==='GET'&&url.pathname==='/health'){
    try {
      if(!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.PREVIEW_PROJECT) throw new Error('Missing configuration');
      await aes(env);
      await env.DB.prepare('SELECT 1').first();
      return response({status:'ok'});
    } catch {return response({status:'unavailable'},503);}
  }
  if(request.method==='GET'&&url.pathname==='/login'){
    try{return await login(request,env,url);}catch{return response({error:'Sign-in temporarily unavailable.'},502);}
  }
  if(request.method==='GET'&&url.pathname==='/oauth/callback'){
    try{return await callback(request,env,url);}catch{return redirect(returnTo('','pub-error','sign-in'),clearCookie());}
  }
  if(request.headers.get('Origin')!==ORIGIN)return response({error:'Origin not allowed.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,...cors}});
  if(request.method!=='POST')return response({error:'Not found.'},404);
  try{
    if(url.pathname==='/session/exchange')return await exchange(request,env);
    const token=await activeSession(request,env);
    if(!token)return response({error:'Owner sign-in required or expired.'},401);
    if(url.pathname==='/publishing/status')return response({rows:await status(token,env)});
    if(url.pathname==='/publishing/create'){
      const data=await body(request);
      if(data.confirmed!==true||!Array.isArray(data.plan)||!data.plan.length||data.plan.length>REPOS.length||!data.plan.every(p=>p&&validRepo(p.repo)&&sha(p.head)&&sha(p.base))||new Set(data.plan.map(p=>p.repo)).size!==data.plan.length)return response({error:'Confirm a fresh PR creation plan.'},400);
      return response({results:await createAll(token,env,data.plan)});
    }
    if(url.pathname==='/publishing/merge')return await mergeSelected(token,env,request);
    return response({error:'Not found.'},404);
  }catch(e){return response({error:'Publishing request failed. Refresh and check GitHub before retrying.'},502);}
}};
