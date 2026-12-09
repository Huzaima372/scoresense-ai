import { useEffect, useRef, useState } from 'react'
import { API_URL, GITHUB_URL, pct, readStore, request, writeStore } from './api.js'
import { ArrowIcon, BulbIcon, GitHubIcon, InfoIcon, Logo, ScanIcon } from './icons.jsx'

const ROUTES = { predict: 'Predict', model: 'Model', about: 'About' }
const FORM_KEY = 'scoresense.form'
const GROUPS = [
  ['Study habits', ['Hours_Studied', 'Attendance', 'Previous_Scores', 'Tutoring_Sessions', 'Motivation_Level']],
  ['Wellbeing', ['Sleep_Hours', 'Physical_Activity', 'Extracurricular_Activities', 'Learning_Disabilities']],
  ['Home & family', ['Parental_Involvement', 'Parental_Education_Level', 'Family_Income', 'Internet_Access', 'Distance_from_Home']],
  ['School', ['Teacher_Quality', 'Access_to_Resources', 'School_Type', 'Peer_Influence', 'Gender']],
]
const UNITS = { Hours_Studied: 'h / week', Attendance: '%', Sleep_Hours: 'h / night', Previous_Scores: '/ 100', Tutoring_Sessions: '/ month', Physical_Activity: 'h / week' }

function useRoute() {
  const read = () => { const r = window.location.hash.replace(/^#\/?/, ''); return ROUTES[r] ? r : 'predict' }
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

function useApi() {
  const [status, setStatus] = useState({ state: 'connecting' })
  const [meta, setMeta] = useState(null)
  useEffect(() => {
    let alive = true, tries = 0
    async function check() {
      try {
        const h = await request('/health')
        if (!alive) return
        setStatus(h.model_loaded ? { state: 'online' } : { state: 'offline', detail: h.error })
        if (h.model_loaded) request('/api/meta').then((m) => alive && setMeta(m)).catch(() => {})
      } catch (e) {
        if (!alive) return
        tries += 1
        setStatus({ state: tries < 6 ? 'connecting' : 'offline', detail: e.message })
        if (tries < 6) setTimeout(check, 5000)
      }
    }
    check()
    return () => { alive = false }
  }, [])
  return { status, meta }
}

function GitHubButton({ className = '', label = 'GitHub' }) {
  return <a className={`github-btn ${className}`} href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="View the project on GitHub"><GitHubIcon size={17} /><span>{label}</span></a>
}
function StatusBadge({ status }) {
  const text = { online: 'Model online', connecting: 'Connecting…', offline: 'API offline' }[status.state]
  return <span className={`badge ${status.state}`} title={status.detail || API_URL}><i />{text}</span>
}

// --------------------------------------------------------------------------- //
function Slider({ name, label, value, range, onChange }) {
  const max = name === 'Attendance' || name === 'Previous_Scores' ? 100 : Math.max(range.max, value)
  return (
    <label className="slider">
      <span className="slider-top"><span>{label}</span><b>{value} <em>{UNITS[name]}</em></b></span>
      <input type="range" min={name === 'Hours_Studied' ? 0 : range.min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Choice({ label, options, value, onChange }) {
  return (
    <div className="choice">
      <span className="choice-label">{label}</span>
      <div className="seg-mini" role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o} type="button" role="radio" aria-checked={value === o} className={value === o ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>)}
      </div>
    </div>
  )
}

function Gauge({ score, low, high }) {
  const lo = 50, hi = 100
  const pos = (v) => Math.min(Math.max((v - lo) / (hi - lo), 0), 1)
  const angle = (v) => Math.PI * (1 - pos(v))
  const pt = (v, r) => [100 + r * Math.cos(angle(v)), 100 - r * Math.sin(angle(v))]
  const arc = (a, b, r) => { const [x1, y1] = pt(a, r), [x2, y2] = pt(b, r); return `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}` }
  const [nx, ny] = pt(score, 62)
  return (
    <svg viewBox="0 0 200 118" className="gauge" role="img" aria-label={`Predicted score ${score}`}>
      <path d={arc(lo, hi, 80)} className="g-track" />
      <path d={arc(lo, score, 80)} className="g-fill" />
      <path d={arc(low, high, 92)} className="g-band" />
      <line x1="100" y1="100" x2={nx} y2={ny} className="g-needle" />
      <circle cx="100" cy="100" r="5" className="g-hub" />
      <text x="22" y="116" className="g-axis">50</text><text x="170" y="116" className="g-axis">100</text>
    </svg>
  )
}

function ResultCard({ r }) {
  const maxAbs = Math.max(...r.contributions.map((c) => Math.abs(c.points)), 0.5)
  return (
    <div className="card score-card">
      <div className="eyebrow">Predicted exam score</div>
      <div className="score-row">
        <Gauge score={r.score} low={r.low} high={r.high} />
        <div className="score-num"><b>{r.score.toFixed(1)}</b><span>likely {r.low.toFixed(1)} – {r.high.toFixed(1)}</span></div>
      </div>
      <div className="facts">
        <div><span>Percentile</span><b>{r.percentile}th</b></div>
        <div><span>Typical student</span><b>{r.typical_score.toFixed(1)}</b></div>
        <div><span>Difference</span><b className={r.score >= r.typical_score ? 'up' : 'down'}>{r.score >= r.typical_score ? '+' : ''}{(r.score - r.typical_score).toFixed(1)}</b></div>
      </div>
      {r.contributions.length > 0 && (
        <>
          <h3 className="sub-h">Compared with a typical student</h3>
          <ul className="contrib">
            {r.contributions.map((c) => (
              <li key={c.field}>
                <span className="c-label" title={`${c.label}: ${c.value} (typical: ${c.typical})`}>{c.label} <em>{String(c.value)}</em></span>
                <span className="c-bar">
                  <span className={c.points >= 0 ? 'pos' : 'neg'} style={{ width: `${(Math.abs(c.points) / maxAbs) * 50}%` }} />
                </span>
                <span className={`c-val ${c.points >= 0 ? 'up' : 'down'}`}>{c.points >= 0 ? '+' : ''}{c.points.toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {r.suggestions.length > 0 && (
        <div className="tips">
          <h3 className="sub-h"><BulbIcon size={14} /> Biggest possible gains</h3>
          {r.suggestions.map((s) => <div key={s.action} className="tip"><span>{s.action}</span><b>+{s.gain.toFixed(1)}</b></div>)}
        </div>
      )}
    </div>
  )
}

function PredictPage({ status, meta }) {
  const [form, setForm] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)

  useEffect(() => { if (meta && !form) setForm({ ...meta.typical, ...readStore(FORM_KEY, {}) }) }, [meta, form])

  // live prediction: re-estimate shortly after any change
  useEffect(() => {
    if (!form) return
    writeStore(FORM_KEY, form)
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      setLoading(true)
      try { setResult(await request('/api/predict', { method: 'POST', json: form })); setError('') } catch (e) { setError(e.message) } finally { setLoading(false) }
    }, 250)
    return () => clearTimeout(timer.current)
  }, [form])

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const options = (k) => meta.ordinal[k] || meta.nominal[k]

  return (
    <>
      <section className="hero">
        <div>
          <span className="kicker">Task 1 · Regression</span>
          <h1>Predict a student's exam score</h1>
          <p>Adjust study habits, wellbeing, family and school factors. The estimate updates as you go and shows which factors help or hurt.</p>
        </div>
        <GitHubButton className="lg" label="View source on GitHub" />
      </section>

      {!meta ? (
        <div className="card muted">{status.state === 'offline' ? `The API is not reachable at ${API_URL}.` : 'Connecting to the model… (the free server can take up to a minute to wake up)'}</div>
      ) : form && (
        <div className="analyze">
          <div className="card student-form">
            <div className="form-head-row">
              <h2>Student profile</h2>
              <button className="btn ghost sm" onClick={() => setForm({ ...meta.typical })}>Reset to typical</button>
            </div>
            {GROUPS.map(([title, fields]) => (
              <fieldset key={title}>
                <legend>{title}</legend>
                <div className="fields">
                  {fields.map((f) => meta.numeric.includes(f)
                    ? <Slider key={f} name={f} label={meta.labels[f]} value={form[f]} range={meta.ranges[f]} onChange={set(f)} />
                    : <Choice key={f} label={meta.labels[f]} options={options(f)} value={form[f]} onChange={set(f)} />)}
                </div>
              </fieldset>
            ))}
            {error && <div className="alert">{error}</div>}
          </div>
          <aside className="side">
            {result ? <div className={loading ? 'updating' : ''}><ResultCard r={result} /></div> : <div className="card empty"><div className="empty-icon"><ScanIcon size={26} /></div><h2>Estimating…</h2></div>}
            <p className="tiny center">Educational model. Predictions describe this dataset, not any real student.</p>
          </aside>
        </div>
      )}
    </>
  )
}

// --------------------------------------------------------------------------- //
function ModelPage() {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { request('/api/model-info').then(setInfo).catch((e) => setError(e.message)) }, [])
  if (error) return <div className="card"><div className="alert">{error}</div></div>
  if (!info) return <div className="card muted">Loading…</div>
  const main = info.models[info.model]
  const order = ['linear_onehot', 'polynomial', 'boosting', 'linear', 'huber']
  const clean = main.test_without_anomalies
  const orig = info.original_notebook
  return (
    <div className="stack">
      <div className="card">
        <h1>How accurate is it?</h1>
        <p className="lead">Same 80/20 split as the original notebook ({info.anomalies.test_size.toLocaleString()} test students), plus 5-fold cross-validation.</p>
        <div className="stats">
          <div><b>±{main.test.mae.toFixed(2)}</b><span>average error (points)</span></div>
          <div><b>{pct(main.test.within_1, 1)}</b><span>within 1 point</span></div>
          <div><b>{main.test.r2.toFixed(3)}</b><span>R² (all test students)</span></div>
          <div><b>{clean.r2.toFixed(3)}</b><span>R² without {info.anomalies.count_test} anomalies</span></div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Model</th><th>MAE</th><th>RMSE</th><th>R²</th><th>Within ±1</th><th>CV MAE</th></tr></thead>
            <tbody>
              {order.map((k) => { const m = info.models[k]; return (
                <tr key={k} className={k === info.model ? 'hl' : ''}><td>{m.name}{k === info.model && <span className="pill">used</span>}</td><td>{m.test.mae.toFixed(3)}</td><td>{m.test.rmse.toFixed(3)}</td><td>{m.test.r2.toFixed(4)}</td><td>{pct(m.test.within_1)}</td><td>{m.cv_mae.toFixed(3)}</td></tr>
              ) })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="two">
        <div className="card">
          <h2>Why R² is "only" 0.77</h2>
          <p className="muted small">Almost every student is predicted within a point, but <b>{info.anomalies.count_test} of {info.anomalies.test_size.toLocaleString()}</b> test students scored about <b>{info.anomalies.mean_extra_points} points higher</b> than any of their 19 factors explain. Those few big misses dominate squared-error metrics like RMSE and R².</p>
          <p className="muted small">Without them, R² is <b>{clean.r2.toFixed(3)}</b> and {pct(clean.within_1, 1)} of predictions are within ±1 point. The robust (Huber) model is fitted so those outliers don't pull the line.</p>
        </div>
        <div className="card">
          <h2>Original notebook vs README</h2>
          <table className="mini">
            <thead><tr><th /><th>Notebook output</th><th>README claimed</th></tr></thead>
            <tbody>
              <tr><td>Linear RMSE / R²</td><td>{orig.linear.rmse} / {orig.linear.r2}</td><td>{orig.readme_claimed.linear.rmse} / {orig.readme_claimed.linear.r2}</td></tr>
              <tr><td>Polynomial RMSE / R²</td><td>{orig.polynomial.rmse} / {orig.polynomial.r2}</td><td>{orig.readme_claimed.polynomial.rmse} / {orig.readme_claimed.polynomial.r2}</td></tr>
            </tbody>
          </table>
          <p className="muted small">The README picked polynomial regression as the final model, but the notebook's own results show <b>linear regression is better</b>, and the measurements here confirm it.</p>
        </div>
      </div>
      <p className="tiny center">Dataset: {info.dataset.rows.toLocaleString()} students · scores {info.dataset.score_min}–{info.dataset.score_max} (mean {info.dataset.score_mean}) · trained {info.trained_at}</p>
    </div>
  )
}

function AboutPage() {
  return (
    <div className="card prose">
      <h1>About ScoreSense AI</h1>
      <p>ScoreSense AI is Task 1 of a machine-learning internship: predicting students' exam scores from 19 factors in the Kaggle <i>Student Performance Factors</i> dataset (6,607 students).</p>
      <h2>How it works</h2>
      <ol>
        <li><b>Cleaning:</b> 235 missing answers (teacher quality, parents' education, distance from home) are filled with the most common value, inside the model pipeline.</li>
        <li><b>Encoding:</b> Low / Medium / High answers become ordered levels (0, 1, 2), yes/no answers become 0/1, and numbers are standardised.</li>
        <li><b>Model:</b> robust (Huber) linear regression. Linear relationships describe this data almost perfectly, while polynomial terms and gradient boosting make it worse.</li>
        <li><b>Explanations:</b> each factor's effect is measured by swapping it for a typical student's value. Because the model is linear, these effects add up exactly to the difference from the typical score.</li>
        <li><b>Suggestions:</b> realistic changes (more study hours, attendance, tutoring…) are re-scored by the model and ranked by gain.</li>
      </ol>
      <h2>Fixes from the first version</h2>
      <ul>
        <li>The README's results table and "final choice: polynomial" contradicted the notebook, where linear regression was better.</li>
        <li>"Drop Participation" in the ablation study actually dropped <code>Extracurricular_Activities</code>.</li>
        <li>The README listed features that aren't in the data (<code>StudyHours</code>, <code>FamilyIncome</code> as a number, <code>Preparation</code>).</li>
        <li>Scaling and imputation were fitted on all data before the split. They now happen inside a pipeline fitted on training data only.</li>
      </ul>
      <h2>Limitations</h2>
      <p>This is an educational dataset. The relationships are cleaner than real life, and the predictions describe patterns in this data, not real students. Effects are associations, not proof that a change causes a better score.</p>
      <div className="about-actions">
        <GitHubButton label="View source on GitHub" className="lg" />
        <a className="btn ghost" href={`${API_URL}/docs`} target="_blank" rel="noreferrer">API docs <ArrowIcon size={15} /></a>
      </div>
    </div>
  )
}

export default function App() {
  const route = useRoute()
  const { status, meta } = useApi()
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#/predict"><Logo size={30} /><span>ScoreSense <b>AI</b></span></a>
          <nav>{Object.entries(ROUTES).map(([k, l]) => <a key={k} href={`#/${k}`} className={route === k ? 'active' : ''}>{l}</a>)}</nav>
          <div className="top-actions"><StatusBadge status={status} /><GitHubButton /></div>
        </div>
      </header>
      <main className="container">
        {route === 'predict' && <PredictPage status={status} meta={meta} />}
        {route === 'model' && <ModelPage />}
        {route === 'about' && <AboutPage />}
      </main>
      <footer className="footer"><span>ScoreSense AI · Educational project</span><a href={GITHUB_URL} target="_blank" rel="noreferrer"><GitHubIcon size={14} /> Source code</a></footer>
    </div>
  )
}
