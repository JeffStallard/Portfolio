import React, {useEffect, useRef, useState} from 'react';
import styles from '../pages/dashboards.module.css';
import {QA_BACKEND} from './qaReviewConfig';

const owner = 'JeffStallard';
const writable = {'Portfolio': 1, 'Doc-Engineering': 97, 'Perryville': 18};
const pageSize = 10;
const timestamp = value => new Date(value).toLocaleString();

export function reviewTarget(repo) {
  try {
    const url = new URL(repo.qa.review_log_url);
    const match = /^\/JeffStallard\/([A-Za-z0-9_.-]+)\/issues\/([1-9][0-9]*)$/.exec(url.pathname);
    if (url.origin !== 'https://github.com' || !match || match[1] !== repo.name ||
        !Number.isSafeInteger(Number(match[2]))) return null;
    return {repository: match[1], issue: Number(match[2]), url: url.origin + url.pathname};
  } catch { return null; }
}

async function json(url, options = {}) {
  const response = await fetch(url, {...options, cache: 'no-store'});
  if (!response.ok) {
    let detail;
    try { detail = (await response.json()).error; } catch {}
    const error = new Error(detail || (response.status === 403 || response.status === 429
      ? 'Request limit or access restriction. Try again later.' : 'Request failed (HTTP ' + response.status + ').'));
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function api(target) {
  return 'https://api.github.com/repos/' + owner + '/' + encodeURIComponent(target.repository) + '/issues/' + target.issue;
}

export default function QaReviewModal({target, onClose, onStatus, session, setSession}) {
  const dialog = useRef(null);
  const [result, setResult] = useState(null);
  const [older, setOlder] = useState([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState('');
  const supported = typeof window !== 'undefined' && window.location.origin === 'https://jeffstallard.github.io' && QA_BACKEND && Object.prototype.hasOwnProperty.call(writable, target.repository) &&
    writable[target.repository] === target.issue;
  const status = result?.issue.state === 'open' ? 'Pending' : 'Acknowledged';

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const element = dialog.current;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const options = {signal: controller.signal};
    let active = true;
    setError(''); setResult(null); setOlder([]); setConfirm(false); setLoading(true);
    (async () => {
      const issue = await json(api(target), options);
      const lastPage = Math.max(1, Math.ceil(issue.comments / pageSize));
      const comments = issue.comments ? await json(api(target) + '/comments?per_page=' + pageSize + '&page=' + lastPage, options) : [];
      const current = await json(api(target), options);
      if (issue.updated_at !== current.updated_at || issue.comments !== current.comments || issue.state !== current.state)
        throw new Error('The review log changed while loading. Refresh to see the current reports.');
      if (!active) return;
      setResult({issue: current, comments: comments.reverse()}); setPage(lastPage);
      onStatus(target.repository, current.state === 'open');
    })().catch(err => {if (active && err.name !== 'AbortError') setError(err.message);})
      .finally(() => {if (active) setLoading(false);});
    return () => {active = false; controller.abort();};
  }, [reload, target.repository, target.issue]);

  async function loadOlder() {
    setBusy(true); setError('');
    try {
      const comments = await json(api(target) + '/comments?per_page=' + pageSize + '&page=' + (page - 1));
      setOlder(old => [...old, ...comments.reverse()]); setPage(p => p - 1);
    } catch (err) {setError(err.message);} finally {setBusy(false);}
  }

  async function acknowledge() {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await json(QA_BACKEND + '/qa/acknowledge', {
        method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + session},
        body: JSON.stringify({repository: target.repository, issue: target.issue,
          updatedAt: result.issue.updated_at, commentCount: result.issue.comments,
          latestCommentId: result.comments[0]?.id ?? null}),
      });
      if (response.state !== 'closed') throw new Error('The log has not been closed. Refresh to verify.');
      onStatus(target.repository, false);
      setResult(previous => ({...previous, issue: {...previous.issue, state: 'closed'}}));
      setConfirm(false); setMessage('QA review acknowledged. The GitHub review log is closed.');
    } catch (err) {
      if (err.status === 401) setSession('');
      if (err.status === 409) {setReload(n => n + 1); setMessage('The log changed. Review the latest reports before acknowledging.');}
      else setError(err.message);
    } finally {setBusy(false);}
  }

  const latest = result?.comments || [];
  return <dialog ref={dialog} className={styles.qaDialog} aria-labelledby="qa-title"
    onCancel={e => {e.preventDefault(); if (!busy) onClose();}}
    onClick={e => {if (e.target === e.currentTarget && !busy) onClose();}}>
    <div className={styles.qaDialogInner}>
      <header className={styles.qaDialogHeader}>
        <div><div className={styles.detail}>{target.repository} · review log #{target.issue}</div>
          <h2 id="qa-title">Documentation QA review</h2></div>
        <button type="button" className={styles.qaClose} aria-label="Close QA review" onClick={onClose} disabled={busy}>×</button>
      </header>
      <div className={styles.qaDialogBody}>
        {loading && <p role="status">Loading the current GitHub review log…</p>}
        {error && <p role="alert" className={styles.notice}>{error} <button type="button" className="button button--secondary button--sm" onClick={() => setReload(n => n + 1)} disabled={busy}>Refresh log</button></p>}
        {message && <p role="status" className={styles.notice}>{message}</p>}
        {result && <>
          <div className={styles.qaSummary}>
            <strong className={status === 'Pending' ? styles.neutral : styles.good}>{status}</strong>
            <span className={styles.detail}>{result.issue.comments} comments · checked live against GitHub</span>
            <button type="button" className="button button--secondary button--sm" disabled={busy} onClick={() => setReload(n => n + 1)}>Refresh</button>
          </div>
          <details className={styles.qaReport}><summary>About this review log</summary><pre>{result.issue.body || 'No description.'}</pre></details>
          <h3>Review reports and comments</h3>
          {latest.length === 0 && <p>No comments yet.</p>}
          {[...latest, ...older].map((comment, i) =>
            <details className={styles.qaReport} key={comment.id} open={i === 0 || undefined}>
              <summary>{i === 0 ? 'Latest · ' : ''}{timestamp(comment.created_at)} · {comment.user?.login || 'Unknown author'}</summary>
              <pre>{comment.body || 'No comment text.'}</pre>
            </details>
          )}
          {page > 1 && <button type="button" className="button button--outline button--secondary" onClick={loadOlder} disabled={busy}>Load earlier comments</button>}
        </>}
      </div>
      <footer className={styles.qaDialogFooter}>
        {result && result.issue.state === 'open' && <>
          {!supported && <p className={styles.detail}>Read-only review. Use GitHub to acknowledge this log.</p>}
          {supported && !session && <a className="button button--primary" href={QA_BACKEND + '/login?repo=' + encodeURIComponent(target.repository)}>Sign in with GitHub as owner</a>}
          {supported && session && <>
            <label className={styles.qaConfirm}><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} disabled={busy} /> I have reviewed the outstanding reports.</label>
            <button type="button" className="button button--primary" disabled={!confirm || busy} onClick={acknowledge}>{busy ? 'Acknowledging…' : 'Acknowledge review'}</button>
          </>}
        </>}
        <a href={target.url} className="button button--outline button--secondary">View on GitHub</a>
        <button className="button button--secondary" type="button" onClick={onClose} disabled={busy}>Close</button>
      </footer>
    </div>
  </dialog>;
}
