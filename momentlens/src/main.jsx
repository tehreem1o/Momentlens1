import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

function App() {
  const [token, setToken] = useState(localStorage.getItem('ml_token') || '');
  const [user, setUser] = useState(null);
  const [events, setEvents] = useState([]);
  const [email, setEmail] = useState('admin@momentlens.local');
  const [password, setPassword] = useState('ChangeMe123!');
  const [message, setMessage] = useState('');
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventCode, setEventCode] = useState('');
  const [selected, setSelected] = useState('');
  const [photos, setPhotos] = useState([]);
  const [file, setFile] = useState(null);
  const [aiResult, setAiResult] = useState('');
  const [busy, setBusy] = useState(false);

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`/api${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Request failed');
    return data;
  }

  async function login(e) {
    e.preventDefault();
    try {
      const data = await api('/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password}) });
      setToken(data.token); localStorage.setItem('ml_token', data.token); setUser(data.user); setMessage('Welcome to MomentLens.');
    } catch (err) { setMessage(err.message); }
  }

  async function load() {
    try {
      const data = await api('/events');
      setEvents(data.events);
      const me = await api('/auth/me');
      setUser(me.user);
    } catch (err) { setMessage(err.message); }
  }
  useEffect(() => { if (token) load(); }, [token]);

  async function createEvent(e) {
    e.preventDefault();
    try {
      await api('/events', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:eventName,date:eventDate}) });
      setEventName(''); setEventDate(''); setMessage('Event created.'); load();
    } catch (err) { setMessage(err.message); }
  }

  async function openEvent(id) {
    setSelected(id); setAiResult('');
    try { const data = await api(`/events/${id}/photos`); setPhotos(data.photos); }
    catch (err) { setMessage(err.message); }
  }

  async function upload(e) {
    e.preventDefault();
    if (!file || !selected) return;
    const form = new FormData(); form.append('photo', file);
    try {
      await api(`/events/${selected}/photos`, {method:'POST', body:form});
      setFile(null); e.target.reset(); setMessage('Photo uploaded.'); openEvent(selected);
    } catch (err) { setMessage(err.message); }
  }

  async function describe(photoId) {
    setBusy(true); setAiResult('');
    try {
      const data = await api(`/photos/${photoId}/describe`, {method:'POST'});
      setAiResult(data.description || data.message);
    } catch (err) { setAiResult(err.message); }
    finally { setBusy(false); }
  }

  function logout() {
    localStorage.removeItem('ml_token'); setToken(''); setUser(null); setEvents([]); setSelected('');
  }

  if (!token) return <main className="login"><section className="panel"><div className="brand">◉ MomentLens</div><p className="muted">Event memories, organized simply.</p><h1>Sign in</h1><form onSubmit={login}>
    <label>Email<input value={email} onChange={e=>setEmail(e.target.value)} type="email" required /></label>
    <label>Password<input value={password} onChange={e=>setPassword(e.target.value)} type="password" required /></label>
    <button>Sign in</button></form><p className="hint">Development admin is seeded when SEED_ADMIN=true. Change its password before sharing the app.</p>{message && <p className="notice">{message}</p>}</section></main>;

  return <main className="layout"><header><div className="brand">◉ MomentLens</div><div>{user?.name} · {user?.role} <button className="secondary" onClick={logout}>Log out</button></div></header>
    {message && <p className="notice">{message}</p>}
    <section className="intro"><div><p className="eyebrow">YOUR EVENT LIBRARY</p><h1>Keep every moment together.</h1><p className="muted">Create an event, upload photos, and explore its gallery.</p></div></section>
    <div className="columns"><section className="panel"><h2>Events</h2>{user?.role === 'admin' && <form onSubmit={createEvent} className="stack"><label>Event name<input value={eventName} onChange={e=>setEventName(e.target.value)} required placeholder="e.g. Graduation 2026"/></label><label>Event date<input type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)}/></label><button>Create event</button></form>}
    {events.map(ev=><button className={`event ${selected===ev._id?'active':''}`} key={ev._id} onClick={()=>openEvent(ev._id)}><b>{ev.name}</b><small>{ev.date ? new Date(ev.date).toLocaleDateString() : 'Date not set'} · Code: {ev.inviteCode}</small></button>)}
    {!events.length && <p className="muted">No events yet.</p>}</section>
    <section className="panel gallery"><h2>{selected ? 'Event gallery' : 'Select an event'}</h2>{selected && <><form onSubmit={upload} className="upload"><input type="file" accept="image/*" onChange={e=>setFile(e.target.files[0])} required/><button>Upload photo</button></form><div className="photos">{photos.map(p=><article className="photo" key={p._id}><img src={p.url} alt={p.description || 'Event photo'}/><div className="photo-info"><span>{p.doNotPublish?'Do not publish':'Event photo'}</span><button className="secondary" onClick={()=>describe(p._id)} disabled={busy}>AI describe</button></div></article>)}</div>{aiResult && <div className="ai"><b>AI result</b><p>{aiResult}</p></div>}</>}</section></div>
    <footer>MomentLens · Educational project prototype · Respect attendee privacy.</footer>
  </main>;
}
createRoot(document.getElementById('root')).render(<App />);
