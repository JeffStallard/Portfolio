import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker, {canonicalPull, dependencies, validPlan, oauthRetryAt} from './worker.mjs';

const origin='https://jeffstallard.github.io', backend='https://qa.example.test';
const code='a'.repeat(43), sessionKey=btoa(String.fromCharCode(...new Uint8Array(32)));
const digest=async value=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('base64url');
const request=(path,body,session,site=origin)=>new Request(backend+path,{method:'POST',headers:{
  Origin:site,'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(body)});
function environment() {
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  return {BACKEND_ORIGIN:backend,SESSION_KEY:sessionKey,GITHUB_CLIENT_ID:'test-client',GITHUB_CLIENT_SECRET:'test-secret',PREVIEW_PROJECT:'test-preview',DB:{prepare(sql){return {first:async()=>db.prepare(sql).get()||null,bind(...values){
    const stmt=db.prepare(sql);return {first:async()=>stmt.get(...values)||null,run:async()=>stmt.run(...values)};
  }};}},db};
}
async function withSession(env) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await crypto.subtle.importKey('raw',new Uint8Array(32),'AES-GCM',false,['encrypt']);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode('test-token'));
  const token=Buffer.from(iv).toString('base64url')+'.'+Buffer.from(ciphertext).toString('base64url');
  env.db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(await digest(code),token,Date.now()+60000,'exchange',Date.now()+60000);
  const result=await worker.fetch(request('/session/exchange',{code}),env);
  assert.equal(result.status,200);
  const payload=await result.json();
  assert.equal((await worker.fetch(request('/session/exchange',{code}),env)).status,401);
  return payload.session;
}

const hash='a'.repeat(40),base='b'.repeat(40);
const pr=(repo='Portfolio')=>({state:'open',head:{ref:'content',repo:{full_name:'JeffStallard/'+repo},sha:hash},base:{ref:'main',repo:{full_name:'JeffStallard/'+repo}},number:17});
const ok={status:'completed',conclusion:'success'};
test('only owner content to main PRs are accepted',()=>{
  assert.equal(canonicalPull(pr(),'Portfolio'),true);
  assert.equal(canonicalPull({...pr(),head:{...pr().head,ref:'feature'}},'Portfolio'),false);
  assert.equal(canonicalPull({...pr(),head:{...pr().head,repo:{full_name:'Fork/Portfolio'}}},'Portfolio'),false);
  assert.equal(canonicalPull(pr('randomizer'),'randomizer'),false);
  assert.equal(validPlan([{repo:'Portfolio',number:17,head:hash,base}]),true);
  for(const plan of [[],[null],[{repo:'unknown',number:17,head:hash,base}],[{repo:'Portfolio',number:17,head:'bad',base}]])
    assert.equal(validPlan(plan),false);
});
test('dependent merges wait for shared pipeline and current project deployments',()=>{
  const rows=['Documentation-Pipeline','Doc-Engineering','Perryville','Portfolio'].map(repo=>({repo,changed:false,pr:null,production:ok,blocked:null}));
  rows[0]={...rows[0],changed:true,pr:{number:1}};
  rows[1]={...rows[1],changed:true,pr:{number:2}};
  rows[3]={...rows[3],changed:true,pr:{number:3}};
  assert.deepEqual(dependencies(rows).filter(r=>r.eligible).map(r=>r.repo),['Documentation-Pipeline']);
  rows[0]={...rows[0],changed:false,pr:null};
  assert.deepEqual(dependencies(rows).filter(r=>r.eligible).map(r=>r.repo),['Doc-Engineering']);
  rows[1]={...rows[1],changed:false,pr:null,production:{status:'in_progress'}};
  assert.deepEqual(dependencies(rows).filter(r=>r.eligible).map(r=>r.repo),[]);
  rows[1].production=ok;
  assert.deepEqual(dependencies(rows).filter(r=>r.eligible).map(r=>r.repo),['Portfolio']);
});
test('anonymous, foreign-origin and unconfirmed actions fail before GitHub is contacted',async()=>{
  const env=environment();
  assert.equal((await worker.fetch(request('/publishing/create',{confirmed:true},null,'https://example.org'),env)).status,403);
  assert.equal((await worker.fetch(request('/publishing/merge',{confirmed:true,plan:[]}),env)).status,401);
  const s=await withSession(env);
  assert.equal((await worker.fetch(request('/publishing/create',{confirmed:false},s),env)).status,400);
  assert.equal((await worker.fetch(request('/publishing/merge',{confirmed:true,plan:[{repo:'SC',number:1,head:hash,base}]},s),env)).status,400);
});
test('fresh conditional PR creation skips unchanged, existing and changed-after-confirmation',async t=>{
  const env=environment();
  const s=await withSession(env);
  const calls=[];
  const rpr=pr('Perryville');
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.headers.Authorization,'Bearer test-token');
    const repo=url.split('/')[5],part=url.split('/').slice(6).join('/');
    const changed=['Doc-Engineering','Perryville','Portfolio'].includes(repo);
    if(part==='branches/main')return Response.json({commit:{sha:base,commit:{tree:{sha:'main'}}}});
    if(part==='branches/content')return Response.json({commit:{sha:hash,commit:{tree:{sha:changed?'changed':'main'}}}});
    if(part.startsWith('pulls?'))return Response.json(repo==='Perryville'?[rpr]:[]);
    if(part==='pulls/17')return Response.json({...rpr,mergeable:true,mergeable_state:'clean'});
    if(part.startsWith('compare/'))return Response.json({ahead_by:1});
    if(part.startsWith('actions/'))return Response.json({workflow_runs:[]});
    if(part==='pulls'&&init.method==='POST'){calls.push({repo,body:JSON.parse(init.body)});return Response.json({html_url:'https://github.com/JeffStallard/'+repo+'/pull/18'});}
    throw Error('Unexpected route: '+part);
  });
  const response=await worker.fetch(request('/publishing/create',{confirmed:true,plan:[
    {repo:'Doc-Engineering',head:hash,base},{repo:'Portfolio',head:base,base}
  ]},s),env);
  assert.equal(response.status,200);
  assert.equal(calls.length,1);assert.equal(calls[0].repo,'Doc-Engineering');
  assert.equal(calls[0].body.head,'content');assert.equal(calls[0].body.base,'main');
});

test('blocked and stale merge plans cannot reach the GitHub merge API', async t=>{
  const env=environment();const s=await withSession(env);let merges=0;
  const rpr=pr('Portfolio');
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const repo=url.split('/')[5],part=url.split('/').slice(6).join('/');
    if(part==='branches/main')return Response.json({commit:{sha:base,commit:{tree:{sha:'main'}}}});
    if(part==='branches/content')return Response.json({commit:{sha:hash,commit:{tree:{sha:repo==='Portfolio'?'changed':'main'}}}});
    if(part.startsWith('pulls?'))return Response.json(repo==='Portfolio'?[rpr]:[]);
    if(part==='pulls/17')return Response.json({...rpr,mergeable:true,mergeable_state:'clean'});
    if(part.startsWith('compare/'))return Response.json({ahead_by:1});
    if(part.startsWith('actions/'))return Response.json({workflow_runs:[]});
    if(part.endsWith('/merge')){merges++;return Response.json({merged:true});}
    throw Error('Unexpected route: '+part);
  });
  const r=await worker.fetch(request('/publishing/merge',{confirmed:true,plan:[{repo:'Portfolio',number:17,head:hash,base}]},s),env);
  assert.equal(r.status,409);assert.equal(merges,0);
});

test('health checks verify the configuration, encryption key and database',async()=>{
  const env=environment();
  const req=new Request(backend+'/health');
  assert.equal((await worker.fetch(req,env)).status,200);
  assert.equal((await worker.fetch(req,{...env,SESSION_KEY:'invalid'})).status,503);
  assert.equal((await worker.fetch(req,{...env,GITHUB_CLIENT_SECRET:''})).status,503);
});
test('OAuth verifies owner and creates a single-use exchange without storing plaintext',async t=>{
  const env=environment();
  const start=await worker.fetch(new Request(backend+'/login'),env);
  assert.equal(start.status,302);
  const authorize=new URL(start.headers.get('location'));
  const state=authorize.searchParams.get('state');
  assert.ok(state);
  const cookie=start.headers.get('set-cookie').split(';')[0];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url==='https://github.com/login/oauth/access_token'){
      assert.equal(init.method,'POST');
      assert.equal(init.body.get('client_id'),'test-client');
      assert.equal(init.body.get('code_verifier').length,43);
      return Response.json({access_token:'mock-user-token',expires_in:3600});
    }
    if(url==='https://api.github.com/user')return Response.json({id:121772336,login:'JeffStallard'});
    throw Error('Unexpected route');
  });
  const callback=await worker.fetch(new Request(backend+'/oauth/callback?state='+state+'&code=mock-code',{headers:{cookie}}),env);
  assert.equal(callback.status,302);
  const marker=new URLSearchParams(new URL(callback.headers.get('location')).hash.slice(1)).get('pub-code');
  assert.equal(marker.length,43);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM oauth_states').get().n,0);
  const record=env.db.prepare('SELECT token, kind FROM sessions').get();
  assert.equal(record.kind,'exchange');assert.ok(!record.token.includes('mock-user-token'));
  const exchange=await worker.fetch(request('/session/exchange',{code:marker}),env);
  assert.equal(exchange.status,200);
  assert.equal((await worker.fetch(request('/session/exchange',{code:marker}),env)).status,401);
});

test('OAuth exchange failure communicates a fixed provider error without leaking raw provider output',async t=>{
  const env=environment();
  const start=await worker.fetch(new Request(backend+'/login'),env);
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const cookie=start.headers.get('set-cookie').split(';')[0];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,'https://github.com/login/oauth/access_token');
    return Response.json({error:'bad_verification_code',error_description:'sensitive detail must not be returned'});
  });
  const callback=await worker.fetch(new Request(backend+'/oauth/callback?state='+state+'&code=mock-code',{headers:{cookie}}),env);
  assert.equal(callback.status,302);
  assert.equal(new URLSearchParams(new URL(callback.headers.get('location')).hash.slice(1)).get('pub-error'),'sign-in-exchange-bad_verification_code');
  assert.ok(!callback.headers.get('location').includes('sensitive'));
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
});

test('OAuth cooldown honors Retry-After and rate-limit reset, with a one-minute minimum',()=>{
  const now=Date.parse('2027-01-02T12:00:00Z');
  const retry=(headers={})=>oauthRetryAt(new Response(null,{status:429,headers}),now);
  assert.equal(retry(),now+60_000);
  assert.equal(retry({'Retry-After':'5'}),now+60_000);
  assert.equal(retry({'Retry-After':'120'}),now+120_000);
  assert.equal(retry({'Retry-After':'Sat, 02 Jan 2027 12:03:00 GMT'}),now+180_000);
  assert.equal(retry({'Retry-After':'invalid'}),now+60_000);
  assert.equal(retry({'Retry-After':'120','X-RateLimit-Remaining':'0','X-RateLimit-Reset':String((now+240_000)/1000)}),now+240_000);
});

test('OAuth rate-limit responses return a cooldown without retrying or creating a session',async t=>{
  for (const providerResponse of [
    ()=>Response.json({error:'sensitive detail'},{status:429,headers:{'Retry-After':'120'}}),
    ()=>Response.json({}, {status:403,headers:{'Retry-After':'120'}}),
    ()=>Response.json({error:'rate_limit_exceeded'}, {headers:{'Retry-After':'120'}})
  ]) {
    const env=environment();
    const start=await worker.fetch(new Request(backend+'/login'),env);
    const state=new URL(start.headers.get('location')).searchParams.get('state');
    const cookie=start.headers.get('set-cookie').split(';')[0];
    let calls=0;
    const mock=t.mock.method(globalThis,'fetch',async url=>{
      assert.equal(url,'https://github.com/login/oauth/access_token');
      calls++;
      return providerResponse();
    });
    try {
      const before=Date.now();
      const callback=await worker.fetch(new Request(backend+'/oauth/callback?state='+state+'&code=mock-code',{headers:{cookie}}),env);
      const after=Date.now();
      assert.equal(callback.status,302);
      const location=callback.headers.get('location');
      const params=new URLSearchParams(new URL(location).hash.slice(1));
      assert.equal(params.get('pub-error'),'sign-in-rate-limited');
      assert.ok(!location.includes('sensitive'));
      assert.ok(Number(params.get('pub-retry-at'))>=before+120_000);
      assert.ok(Number(params.get('pub-retry-at'))<=after+120_000);
      assert.equal(calls,1);
      assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
      assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM oauth_states').get().n,0);
      assert.match(callback.headers.get('set-cookie'),/Max-Age=0/);
    } finally {mock.mock.restore();}
  }
});
