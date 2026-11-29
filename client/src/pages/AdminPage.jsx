import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

const STATUS_LABEL = { new: 'Новая', confirmed: 'Подтверждена', done: 'Завершена', cancelled: 'Отменена' };
const WD_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

export default function AdminPage() {
  const [token, setToken] = useState(() => localStorage.getItem('admin_token') || '');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState('bookings');

  const logout = useCallback(() => {
    localStorage.removeItem('admin_token');
    setToken('');
  }, []);

  const handleError = useCallback((e) => {
    if (e.status === 401) logout();
    return e.message;
  }, [logout]);

  if (!token) {
    return (
      <div className="page narrow">
        <header className="hero"><h1>Кабинет мастера</h1><p className="muted">Вход для владельца</p></header>
        <form className="card form" onSubmit={async (e) => {
          e.preventDefault();
          setLoginError('');
          try {
            const r = await api.login(password);
            localStorage.setItem('admin_token', r.token);
            setToken(r.token);
          } catch (err) { setLoginError(err.message); }
        }}>
          <label>
            Пароль
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </label>
          {loginError && <div className="alert">{loginError}</div>}
          <button className="btn" type="submit">Войти</button>
          <p className="muted small">Пароль при первой установке — в файле ADMIN_PASSWORD.txt рядом с сервером.</p>
        </form>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="admin-header">
        <h1>Кабинет мастера</h1>
        <button className="btn ghost small-btn" onClick={logout}>Выйти</button>
      </header>
      <nav className="tabs">
        {[['bookings', 'Заявки'], ['services', 'Услуги'], ['schedule', 'График'], ['settings', 'Настройки']].map(([id, label]) => (
          <button key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
      {tab === 'bookings' && <BookingsTab token={token} onError={handleError} />}
      {tab === 'services' && <ServicesTab token={token} onError={handleError} />}
      {tab === 'schedule' && <ScheduleTab token={token} onError={handleError} />}
      {tab === 'settings' && <SettingsTab token={token} onError={handleError} onRelogin={logout} />}
    </div>
  );
}

function BookingsTab({ token, onError }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.bookings(token).then(setRows).catch((e) => setError(onError(e)));
  }, [token, onError]);
  useEffect(load, [load]);

  async function setStatus(id, status) {
    try {
      await api.setBookingStatus(token, id, status);
      load();
    } catch (e) { setError(onError(e)); }
  }

  const shown = rows.filter((r) => filter === 'all' || r.status === filter);
  const counts = rows.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});

  return (
    <section>
      <div className="date-row">
        {[['all', `Все (${rows.length})`], ...Object.entries(STATUS_LABEL).map(([id, label]) => [id, `${label} (${counts[id] || 0})`])].map(([id, label]) => (
          <button key={id} className={`chip ${filter === id ? 'selected' : ''}`} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {error && <div className="alert">{error}</div>}
      {shown.length === 0 && <div className="card empty">Заявок пока нет.</div>}
      <div className="booking-list">
        {shown.map((b) => (
          <div key={b.id} className={`card booking status-${b.status}`}>
            <div className="booking-top">
              <strong>{b.date.split('-').reverse().join('.')} в {b.time}</strong>
              <span className={`badge ${b.status}`}>{STATUS_LABEL[b.status]}</span>
            </div>
            <div>{b.service_name} · {b.price.toLocaleString('ru-RU')} ₽ · {b.duration_min} мин</div>
            <div className="muted">{b.client_name} · <a href={`tel:${b.phone}`}>{b.phone}</a></div>
            {b.comment && <div className="muted small">«{b.comment}»</div>}
            <div className="booking-actions">
              {b.status === 'new' && <button className="btn small-btn" onClick={() => setStatus(b.id, 'confirmed')}>Подтвердить</button>}
              {(b.status === 'new' || b.status === 'confirmed') && (
                <>
                  <button className="btn ghost small-btn" onClick={() => setStatus(b.id, 'done')}>Завершена</button>
                  <button className="btn danger small-btn" onClick={() => setStatus(b.id, 'cancelled')}>Отменить</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ServicesTab({ token, onError }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ name: '', price: '', duration_min: '60', description: '' });

  const load = useCallback(() => {
    api.services(token).then(setRows).catch((e) => setError(onError(e)));
  }, [token, onError]);
  useEffect(load, [load]);

  async function save(id, patch) {
    try { await api.updateService(token, id, patch); load(); }
    catch (e) { setError(onError(e)); }
  }
  async function remove(id) {
    try { await api.deleteService(token, id); load(); }
    catch (e) { setError(onError(e)); }
  }
  async function add(e) {
    e.preventDefault();
    setError('');
    try {
      await api.addService(token, {
        name: draft.name,
        price: Number(draft.price),
        duration_min: Number(draft.duration_min),
        description: draft.description
      });
      setDraft({ name: '', price: '', duration_min: '60', description: '' });
      load();
    } catch (err) { setError(onError(err)); }
  }

  return (
    <section>
      {error && <div className="alert">{error}</div>}
      <div className="service-admin-list">
        {rows.map((s) => (
          <ServiceRow key={s.id} svc={s} onSave={(patch) => save(s.id, patch)} onDelete={() => remove(s.id)} />
        ))}
      </div>
      <form className="card form" onSubmit={add}>
        <h3>Новая услуга</h3>
        <label>Название<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
        <div className="row-2">
          <label>Цена, ₽<input type="number" min="0" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} required /></label>
          <label>Длительность, мин<input type="number" min="15" step="15" value={draft.duration_min} onChange={(e) => setDraft({ ...draft, duration_min: e.target.value })} required /></label>
        </div>
        <label>Описание<input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
        <button className="btn" type="submit">Добавить</button>
      </form>
    </section>
  );
}

function ServiceRow({ svc, onSave, onDelete }) {
  const [edit, setEdit] = useState(null);
  const current = edit || { name: svc.name, price: svc.price, duration_min: svc.duration_min, description: svc.description };
  return (
    <div className={`card service-admin ${svc.active ? '' : 'inactive'}`}>
      {edit ? (
        <div className="form">
          <label>Название<input value={current.name} onChange={(e) => setEdit({ ...current, name: e.target.value })} /></label>
          <div className="row-2">
            <label>Цена, ₽<input type="number" min="0" value={current.price} onChange={(e) => setEdit({ ...current, price: Number(e.target.value) })} /></label>
            <label>Длительность, мин<input type="number" min="15" step="15" value={current.duration_min} onChange={(e) => setEdit({ ...current, duration_min: Number(e.target.value) })} /></label>
          </div>
          <label>Описание<input value={current.description} onChange={(e) => setEdit({ ...current, description: e.target.value })} /></label>
          <div className="booking-actions">
            <button className="btn small-btn" onClick={() => { onSave(current); setEdit(null); }}>Сохранить</button>
            <button className="btn ghost small-btn" onClick={() => setEdit(null)}>Отмена</button>
          </div>
        </div>
      ) : (
        <>
          <div className="booking-top">
            <strong>{svc.name}</strong>
            <span className="muted">{svc.price.toLocaleString('ru-RU')} ₽ · {svc.duration_min} мин</span>
          </div>
          {svc.description && <div className="muted small">{svc.description}</div>}
          <div className="booking-actions">
            <button className="btn ghost small-btn" onClick={() => setEdit({ ...current })}>Изменить</button>
            <button className="btn ghost small-btn" onClick={() => onSave({ active: !svc.active })}>{svc.active ? 'Скрыть' : 'Показать'}</button>
            <button className="btn danger small-btn" onClick={onDelete}>Удалить</button>
          </div>
        </>
      )}
    </div>
  );
}

function ScheduleTab({ token, onError }) {
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.settings(token).then((r) => setSchedule(r.schedule)).catch((e) => setError(onError(e)));
  }, [token, onError]);

  if (!schedule) return <div className="card empty">Загрузка…</div>;

  function update(i, patch) {
    setSchedule(schedule.map((h, j) => (j === i ? { ...h, ...patch } : h)));
    setSaved(false);
  }
  async function save() {
    setError('');
    try {
      await api.saveSettings(token, { schedule });
      setSaved(true);
    } catch (e) { setError(onError(e)); }
  }

  return (
    <section>
      {error && <div className="alert">{error}</div>}
      <div className="card form">
        {schedule.map((h, i) => (
          <div key={i} className="schedule-row">
            <span className="schedule-day">{WD_FULL[i]}</span>
            <input type="time" value={h.open} disabled={h.closed} onChange={(e) => update(i, { open: e.target.value })} />
            <span className="muted">—</span>
            <input type="time" value={h.close} disabled={h.closed} onChange={(e) => update(i, { close: e.target.value })} />
            <label className="check">
              <input type="checkbox" checked={h.closed} onChange={(e) => update(i, { closed: e.target.checked })} />
              выходной
            </label>
          </div>
        ))}
        <button className="btn" onClick={save}>Сохранить график</button>
        {saved && <div className="ok small">Сохранено ✓</div>}
      </div>
    </section>
  );
}

function SettingsTab({ token, onError, onRelogin }) {
  const [business, setBusiness] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.settings(token).then((r) => setBusiness(r.business)).catch((e) => setError(onError(e)));
  }, [token, onError]);

  if (!business) return <div className="card empty">Загрузка…</div>;

  async function save() {
    setError('');
    try {
      await api.saveSettings(token, { business });
      setSaved(true);
    } catch (e) { setError(onError(e)); }
  }
  async function changePassword() {
    setError('');
    try {
      await api.saveSettings(token, { new_password: newPassword });
      onRelogin();
    } catch (e) { setError(onError(e)); }
  }

  return (
    <section>
      {error && <div className="alert">{error}</div>}
      <div className="card form">
        <h3>Витрина</h3>
        <label>Название<input value={business.name} onChange={(e) => { setBusiness({ ...business, name: e.target.value }); setSaved(false); }} /></label>
        <label>Подзаголовок<input value={business.tagline} onChange={(e) => { setBusiness({ ...business, tagline: e.target.value }); setSaved(false); }} /></label>
        <label>Телефон<input value={business.phone} onChange={(e) => { setBusiness({ ...business, phone: e.target.value }); setSaved(false); }} /></label>
        <label>Адрес<input value={business.address} onChange={(e) => { setBusiness({ ...business, address: e.target.value }); setSaved(false); }} /></label>
        <label>Акцентный цвет<input type="color" value={business.accent} onChange={(e) => { setBusiness({ ...business, accent: e.target.value }); setSaved(false); }} /></label>
        <button className="btn" onClick={save}>Сохранить</button>
        {saved && <div className="ok small">Сохранено ✓</div>}
      </div>
      <div className="card form">
        <h3>Смена пароля</h3>
        <label>Новый пароль (минимум 6 символов)<input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
        <button className="btn ghost" disabled={newPassword.length < 6} onClick={changePassword}>Сменить пароль и выйти</button>
      </div>
    </section>
  );
}