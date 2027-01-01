import React, {useEffect, useState} from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import styles from './dashboards.module.css';

const FEED = 'https://raw.githubusercontent.com/JeffStallard/Doc-Engineering/reporting-data/metrics.json';
const format = n => n == null ? '—' : typeof n === 'string' ? n : new Intl.NumberFormat('en-US').format(n);
const dateFormat = value => new Date(value).toLocaleString('en-US', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'}) + ' UTC';
const sum = (rows, selector) => rows.reduce((total, row) => total + selector(row), 0);
const runStatus = run => run ? (run.conclusion || run.status).replaceAll('_', ' ') : 'No runs';
const runType = run => run?.conclusion === 'success' ? styles.good : run?.conclusion === 'failure' ? styles.bad : styles.neutral;

function Run({run}) {
  if (!run) return <span>No runs</span>;
  return <a className={runType(run)} href={run.url} target="_blank" rel="noreferrer">{runStatus(run)}</a>;
}

function Metric({label, value, detail}) {
  return <article className={styles.metric}>
    <div className={styles.metricLabel}>{label}</div>
    <div className={styles.metricValue}>{format(value)}</div>
    {detail && <div className={styles.detail}>{detail}</div>}
  </article>;
}

function BacklogChart({history, selected}) {
  const days = history.filter(snapshot => selected === 'all' || snapshot.repositories.some(r => r.name === selected)).slice(-14).map(snapshot => {
    const repos = snapshot.repositories.filter(r => selected === 'all' || r.name === selected);
    return {day: snapshot.generated_at.slice(0, 10), value: sum(repos, r => r.issues.open)};
  });
  const max = Math.max(1, ...days.map(d => d.value));
  return <section className={styles.panel}>
    <h2>Open issue trend</h2>
    <p className={styles.detail}>Daily observations · last 14 available days</p>
    {days.length < 2 && <p>Historical trends will develop as daily snapshots accumulate.</p>}
    <div className={styles.chart} role="list" aria-label="Open issues by observation date">
      {days.map(d => <div className={styles.chartRow} role="listitem" key={d.day}>
        <span>{d.day}</span>
        <div className={styles.track}><div className={styles.bar} style={{width: (100 * d.value / max) + '%'}} /></div>
        <strong>{d.value}</strong>
      </div>)}
    </div>
  </section>;
}

export default function Dashboards() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('all');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch(FEED, {cache: 'no-store', signal: controller.signal})
      .then(response => {
        if (!response.ok) throw new Error('Reporting feed returned HTTP ' + response.status);
        return response.json();
      })
      .then(payload => {
        if (payload.schema_version !== 1 || !Array.isArray(payload.latest?.repositories) || !Array.isArray(payload.history)) {
          throw new Error('Unexpected reporting data format');
        }
        setData(payload);
      })
      .catch(err => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, [reload]);

  const rows = data?.latest.repositories.filter(r => selected === 'all' || r.name === selected) || [];
  const stale = data && Date.now() - new Date(data.latest.generated_at).getTime() > 48 * 3600 * 1000;
  const publishing = rows.filter(r => r.publishing);
  const completed = sum(publishing, r => r.publishing.completed_last_30_days);
  const succeeded = sum(publishing, r => r.publishing.successful_last_30_days);
  return <Layout title="Documentation reporting dashboards" description="Cross-repository documentation operations and publishing metrics.">
    <main className={styles.dashboard}>
      <header className={styles.header}>
        <div><Link to="/portfolio/">← Portfolio</Link><h1>Documentation reporting</h1>
          <p>Cross-repository project health, quality review, and publishing activity.</p></div>
        <a className="button button--outline button--primary" href="https://github.com/JeffStallard/Doc-Engineering/tree/main/reporting">View reporting source</a>
      </header>
      {error && <div className={styles.notice} role="alert">Reporting data is temporarily unavailable. {error}. <button className="button button--secondary button--sm" onClick={() => setReload(n => n + 1)}>Retry</button></div>}
      {!data && !error && <p role="status">Loading repository metrics…</p>}
      {data && <>
        <div className={styles.toolbar}>
          <label htmlFor="report-repository">Repository</label>
          <select id="report-repository" value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="all">All repositories</option>
            {data.latest.repositories.map(repo => <option key={repo.name} value={repo.name}>{repo.name}</option>)}
          </select>
          <div className={styles.updated}>Data collected {dateFormat(data.latest.generated_at)}{stale && <strong> · Update overdue</strong>}</div>
        </div>
        <div className={styles.metrics}>
          <Metric label="Open issues" value={sum(rows, r => r.issues.open)} detail={format(sum(rows, r => r.issues.older_than_30_days)) + ' open at least 30 days'} />
          <Metric label="Issues closed" value={sum(rows, r => r.issues.closed_last_30_days)} detail="Rolling 30 days" />
          <Metric label="Open pull requests" value={sum(rows, r => r.pull_requests.open)} detail={format(sum(rows, r => r.pull_requests.merged_last_30_days)) + ' merged in 30 days'} />
          <Metric label="Documentation files" value={sum(rows, r => r.documentation_files)} detail="Markdown and MDX on default branches" />
          <Metric label="QA reviews pending" value={rows.some(r => r.qa) ? sum(rows, r => r.qa?.review_pending ? 1 : 0) : null} detail={rows.some(r => r.qa) ? "Open permanent QA review logs" : "No independent QA review log"} />
          <Metric label="Production success" value={completed ? Math.round(succeeded / completed * 100) + '%' : '—'} detail={completed ? succeeded + ' of ' + completed + ' completed runs, 30 days' : 'No completed production runs in 30 days'} />
        </div>
        <section className={styles.panel}>
          <h2>Repository health</h2>
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th scope="col">Repository</th><th scope="col">Open issues</th><th scope="col">Median age (days)</th><th scope="col">Open PRs</th><th scope="col">Docs</th><th scope="col">QA review</th><th scope="col">Latest production run</th></tr></thead>
              <tbody>{rows.map(r => <tr key={r.name}>
                <th scope="row"><a href={r.url}>{r.name}</a></th>
                <td><a href={r.url + '/issues?q=is%3Aissue+is%3Aopen'}>{format(r.issues.open)}</a></td>
                <td>{format(r.issues.median_open_age_days)}</td>
                <td><a href={r.url + '/pulls'}>{format(r.pull_requests.open)}</a></td>
                <td>{format(r.documentation_files)}</td>
                <td>{r.qa ? <a className={r.qa.review_pending ? styles.neutral : styles.good} href={r.qa.review_log_url}>{r.qa.review_pending ? 'Pending' : 'Acknowledged'}</a> : 'N/A'}</td>
                <td>{r.publishing ? <Run run={r.publishing.latest_run} /> : 'N/A'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
        <BacklogChart history={data.history} selected={selected} />
        <section className={styles.panel}>
          <h2>Quality and publishing activity</h2>
          <div className={styles.tableWrap}><table>
            <thead><tr><th scope="col">Repository</th><th scope="col">Latest QA workflow</th><th scope="col">Successful production runs</th><th scope="col">Completed production runs</th><th scope="col">Success rate (30 days)</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.name}><th scope="row">{r.name}</th>
              <td>{r.qa ? <Run run={r.qa.latest_run} /> : 'N/A'}</td>
              <td>{r.publishing ? format(r.publishing.successful_last_30_days) : 'N/A'}</td>
              <td>{r.publishing ? format(r.publishing.completed_last_30_days) : 'N/A'}</td>
              <td>{r.publishing?.completed_last_30_days ? Math.round(r.publishing.successful_last_30_days / r.publishing.completed_last_30_days * 100) + '%' : '—'}</td></tr>)}</tbody>
          </table></div>
          <p className={styles.detail}>QA findings are advisory: a successful QA run does not guarantee zero findings. Production counts include completed main-branch publishing runs; pull-request validation runs are excluded.</p>
        </section>
        <footer className={styles.method}><p>Issue counts exclude pull requests and permanent QA review logs. Repository coverage is configured in Doc-Engineering; public aggregate data updates daily. <a href={FEED}>View data (JSON)</a>.</p></footer>
      </>}
    </main>
  </Layout>;
}
