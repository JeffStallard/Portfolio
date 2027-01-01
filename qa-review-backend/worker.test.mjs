import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker, {allowedLog, matchesReview} from './worker.mjs';

const origin='https://jeffstallard.github.io', backend='https://qa.example.test';
const code='a'.repeat(43), sessionKey=btoa(String.fromCharCode(...new Uint8Array(32)));
const digest=async value=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('base64url');
const request=(path,body,session,site=origin)=>new Request(backend+path,{method:'POST',headers:{
  Origin:site,'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(body)});
function environment() {
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  return {BACKEND_ORIGIN:backend,SESSION_KEY:sessionKey,DB:{prepare(sql){return {bind(...values){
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
const snapshot={repository:'Portfolio',issue:1,updatedAt:'2027-01-01T00:00:00Z',commentCount:1,latestCommentId:100};
const initial={state:'open',updated_at:snapshot.updatedAt,comments:1};
test('restricts writes to exact permanent QA logs',()=>{
  assert.equal(allowedLog('Portfolio',1),true);
  assert.equal(allowedLog('Doc-Engineering',97),true);
  assert.equal(allowedLog('Perryville',18),true);
  for(const [repo,issue] of [['Portfolio',12],['Perryville',1],['constructor',1],['Portfolio','1']]) assert.equal(allowedLog(repo,issue),false);
});
test('rejects stale or already closed logs',()=>{
  assert.equal(matchesReview(initial,100,snapshot),true);
  assert.equal(matchesReview({...initial,state:'closed'},100,snapshot),false);
  assert.equal(matchesReview({...initial,comments:2},100,snapshot),false);
  assert.equal(matchesReview(initial,101,snapshot),false);
});
test('origin, anonymous write, and one-time exchange restrictions', async()=>{
  const env=environment();
  assert.equal((await worker.fetch(request('/qa/acknowledge',snapshot,null,'https://other.test'),env)).status,403);
  assert.equal((await worker.fetch(request('/qa/acknowledge',snapshot),env)).status,401);
  const session=await withSession(env);
  assert.equal((await worker.fetch(request('/qa/acknowledge',{...snapshot,issue:12},session),env)).status,403);
});
test('acknowledges only a fresh report and reopens if a new report arrives', async t=>{
  const env=environment();
  const session=await withSession(env);
  let issue={...initial}, id=100, writes=[], race=false;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.headers.Authorization,'Bearer test-token');
    if(url.includes('/comments?')) return Response.json([{id}]);
    if(init.method==='PATCH') {
      const change=JSON.parse(init.body);
      writes.push(change.state);
      issue={...issue,state:change.state};
      if(race && change.state==='closed') {issue.comments++; id++;}
    }
    return Response.json(issue);
  });
  assert.equal((await worker.fetch(request('/qa/acknowledge',{...snapshot,commentCount:0},session),env)).status,409);
  assert.deepEqual(writes,[]);
  assert.equal((await worker.fetch(request('/qa/acknowledge',snapshot,session),env)).status,200);
  assert.deepEqual(writes,['closed']);
  issue={...initial}; id=100; race=true;
  assert.equal((await worker.fetch(request('/qa/acknowledge',snapshot,session),env)).status,409);
  assert.deepEqual(writes,['closed','closed','open']);
});
