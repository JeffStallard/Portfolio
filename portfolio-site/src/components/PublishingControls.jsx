import React,{useCallback,useEffect,useState} from 'react';
import styles from '../pages/dashboards.module.css';
import {PUBLISH_BACKEND} from './publishingConfig';

const LIVE='https://jeffstallard.github.io';
const LIVE_REFRESH_MS=90_000;
const FAILED_REFRESH_MS=5*60_000;
const COOLDOWN_KEY='portfolio-publishing-retry-at';
const RATE_LIMIT_ERRORS=new Set(['sign-in-rate-limited','sign-in-exchange-http-429','sign-in-exchange-rate_limit_exceeded']);
function storedCooldown(){
  try{return Number(window.sessionStorage.getItem(COOLDOWN_KEY))||0;}catch{return 0;}
}
function saveCooldown(deadline){
  try{if(deadline)window.sessionStorage.setItem(COOLDOWN_KEY,String(deadline));else window.sessionStorage.removeItem(COOLDOWN_KEY);}catch{}
}
const statusText=run=>run?(run.conclusion||run.status||'unknown').replaceAll('_',' '):'—';
function Run({run}) {return run?.url?<a href={run.url} target="_blank" rel="noopener noreferrer">{statusText(run)}</a>:statusText(run);}
const planFor=rows=>rows.filter(r=>r.eligible).map(r=>({repo:r.repo,number:r.pr.number,head:r.head,base:r.main}));
async function call(endpoint,body,session) {
  const res=await fetch(PUBLISH_BACKEND+endpoint,{method:'POST',cache:'no-store',headers:{
    'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(body)});
  const data=await res.json();
  if(!res.ok) {const err=new Error(data.error||'Publishing request failed.');err.status=res.status;throw err;}
  return data;
}
export default function PublishingControls(){
  const [live,setLive]=useState(false),[session,setSession]=useState(''),[rows,setRows]=useState([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[results,setResults]=useState([]);
  const [statusReady,setStatusReady]=useState(false),[lastChecked,setLastChecked]=useState(0);
  const [mode,setMode]=useState(''),[confirm,setConfirm]=useState(false),[plan,setPlan]=useState([]);
  const [retryAt,setRetryAt]=useState(0),[now,setNow]=useState(0);
  const remaining=Math.max(0,Math.ceil((retryAt-now)/1000));
  useEffect(()=>{
    if(!retryAt)return;
    const tick=()=>{
      const current=Date.now();
      setNow(current);
      if(current>=retryAt){setRetryAt(0);saveCooldown(0);}
    };
    tick();
    const timer=window.setInterval(tick,1000);
    return()=>window.clearInterval(timer);
  },[retryAt]);
  const refresh=useCallback(async(s=session)=>{
    if(!s)return;
    setBusy(true);setError('');
    try{
      const data=await call('/publishing/status',{},s);
      setRows(data.rows);setStatusReady(true);setLastChecked(Date.now());
    }catch(e){
      setError(e.message);setStatusReady(false);
      if(e.status===401){setSession('');setRows([]);setLastChecked(0);}
    }finally{setBusy(false);}
  },[session]);
  useEffect(()=>{
    if(!session||busy||mode)return;
    // Do not poll while a confirmation is open, another request is running, or the tab is hidden.
    const timer=window.setInterval(()=>{
      if(document.visibilityState==='visible')refresh(session);
    },statusReady?LIVE_REFRESH_MS:FAILED_REFRESH_MS);
    return()=>window.clearInterval(timer);
  },[session,busy,mode,statusReady,refresh]);
  useEffect(()=>{
    const isLive=window.location.origin===LIVE;
    setLive(isLive);
    if(!isLive||!PUBLISH_BACKEND)return;
    const current=Date.now(),stored=storedCooldown();
    setNow(current);
    if(Number.isSafeInteger(stored)&&stored>current)setRetryAt(stored);
    else saveCooldown(0);
    const params=new URLSearchParams(window.location.hash.slice(1)),code=params.get('pub-code'),failure=params.get('pub-error');
    if(!code&&!failure)return;
    window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
    if(failure){
      if(RATE_LIMIT_ERRORS.has(failure)){
        const suggested=Number(params.get('pub-retry-at'));
        const deadline=Math.max(current+60_000,Number.isSafeInteger(suggested)?suggested:0,Number.isSafeInteger(stored)?stored:0);
        setRetryAt(deadline);saveCooldown(deadline);
      } else setError('Publishing owner sign-in was not completed. Please try signing in again.');
      return;
    }
    setBusy(true);
    call('/session/exchange',{code},'').then(data=>{
      setRetryAt(0);saveCooldown(0);setSession(data.session);return refresh(data.session);
    }).catch(e=>{setBusy(false);setError(e.message);});
  },[]);
  function prepare(next){
    if(!statusReady||busy)return;
    setConfirm(false);setResults([]);setError('');setMode(next);
    setPlan(next==='merge'?planFor(rows):rows.filter(r=>r.changed&&!r.pr).map(r=>({repo:r.repo,head:r.head,base:r.main})));
  }
  async function run(){
    if(!confirm||!mode||!session||busy||!statusReady)return;
    setBusy(true);setError('');
    try{
      const data=await call('/publishing/'+mode,{plan,confirmed:true},session);
      setResults(data.results||[]);setMode('');setConfirm(false);await refresh();
    }catch(e){
      setError(e.message);setStatusReady(false);
      if(e.status===401){setSession('');setRows([]);setLastChecked(0);}
      setMode('');setConfirm(false);
    }
    finally{setBusy(false);}
  }
  if(!live||!PUBLISH_BACKEND)return null;
  const checked=lastChecked?' Last checked: '+new Date(lastChecked).toLocaleTimeString()+'.':'';
  const message=error
    ?error+(session&&!statusReady?' '+(lastChecked?'Showing last checked status. ':'')+'Automatic retry in five minutes. You can also refresh manually.':'')
    :!session&&remaining>0
      ?'GitHub is temporarily limiting publishing owner sign-ins. Wait until the countdown finishes, then try signing in once. The live portfolio is unaffected.'
      :busy?'Checking GitHub or applying your confirmed action…'
      :session?(mode?'Automatic refresh paused during confirmation.':'Ready. Automatically checks every 90 seconds while visible.')+checked
      :'Awaiting owner sign-in.';
  return <section className={styles.panel} aria-label="Publishing controls">
    <div className={styles.publishHeading}><h2>Publishing controls</h2>
      {session?<button type="button" className="button button--secondary button--sm" disabled={busy} onClick={()=>{setSession('');setRows([]);setMode('');setResults([]);setStatusReady(false);setLastChecked(0);setError('');}}>Sign out of publishing</button>:
      remaining>0?<button type="button" className="button button--outline button--primary" disabled>Sign in again in {remaining}s</button>:
      <a className="button button--outline button--primary" href={PUBLISH_BACKEND+'/login'}>Owner publishing sign-in</a>}
    </div>
    {!session&&<p className={styles.detail}>Only the authenticated repository owner can create or merge pull requests.</p>}
    {session&&<>
      <div className={styles.tableWrap}>
        <table><thead><tr><th>Repository</th><th>Pull request</th><th>QA</th><th>Build</th><th>Preview</th><th>Production</th><th>Merge readiness</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.repo}>
            <th scope="row"><a href={'https://github.com/JeffStallard/'+r.repo}>{r.repo}</a></th>
            <td>{r.pr?<a href={r.pr.url} target="_blank" rel="noopener noreferrer">#{r.pr.number}</a>:r.changed?'Changes pending':'No changes'}</td>
            <td><Run run={r.qa}/></td><td><Run run={r.build}/></td>
            <td>{r.preview&&statusText(r.preview)==='success'?<a href={r.preview.url} target="_blank" rel="noopener noreferrer">Review test site</a>:statusText(r.preview)}</td>
            <td><Run run={r.production}/></td>
            <td className={r.eligible?styles.good:r.blocked?styles.neutral:undefined}>{r.eligible?'Eligible':r.blocked||'—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className={styles.publishActions}>
        <button className="button button--primary" disabled={busy||!!mode||!statusReady||!rows.some(r=>r.changed&&!r.pr)} onClick={()=>prepare('create')}>Create all PRs</button>
        <button className="button button--success" disabled={busy||!!mode||!statusReady||!rows.some(r=>r.eligible)} onClick={()=>prepare('merge')}>Merge PRs and Deploy to Live</button>
        <button className="button button--secondary" disabled={busy||!!mode} onClick={()=>refresh()}>Refresh live status</button>
      </div>
      {mode&&<div className={styles.notice} role="group" aria-label="Confirm publishing action">
        <h3>{mode==='create'?'Create these content → main PRs?':'Confirm the reviewed pull requests'}</h3>
        <ul>{plan.map(p=><li key={p.repo}>{p.repo}{p.number?' #'+p.number+' · '+p.head.slice(0,7):''}</li>)}</ul>
        <label className={styles.qaConfirm}><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>
          {mode==='merge'?'I have reviewed the changes, available previews and QA results. Merge only these PRs.':'I want to open the listed PRs.'}</label>
        <div className={styles.publishActions}>
          <button className="button button--primary" disabled={!confirm||busy} onClick={run}>{mode==='merge'?'Confirm merge':'Confirm PR creation'}</button>
          <button className="button button--secondary" disabled={busy} onClick={()=>{setMode('');setConfirm(false);}}>Cancel</button>
        </div>
      </div>}
    </>}
    <div className={styles.publishStatus}>
      <h3>Status</h3>
      <div className={styles.publishStatusText} role="status" aria-label="Publishing status" aria-live="polite" aria-atomic="true" tabIndex={0}>
        <p className={error?styles.bad:undefined}>{error?'Error: ':''}{message}</p>
      </div>
    </div>
    {session&&<>
      {results.length>0&&<div role="status" className={styles.notice}><h3>Results</h3><ul>{results.map(r=><li key={r.repo}>{r.repo}: {r.url?<a href={r.url}>{r.result}</a>:r.result}</li>)}</ul></div>}
      <p className={styles.detail}>Shared pipeline changes are handled first. Portfolio deploys to Live when its PR is eligible and merged. If project deployments are pending, wait for the next status refresh and merge again when eligible. GitHub remains the final authority for branch protection. QA findings can be advisory.</p>
    </>}
  </section>;
}
