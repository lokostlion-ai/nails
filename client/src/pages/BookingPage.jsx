import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

function fmtDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function fmtDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h && m) return `${h} ч ${m} мин`;
  if (h) return `${h} ч`;
  return `${m} мин`;
}
function fmtPrice(p) {
  return p.toLocaleString('ru-RU') + ' ₽';
}

export default function BookingPage() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState(1);
  const [service, setService] = useState(null);
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [time, setTime] = useState(null);
  const [form, setForm] = useState({ client_name: '', phone: '', comment: '' });
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api.config().then(setConfig).catch((e) => setError(e.message));
  }, []);

  const days = useMemo(() => {
    const out = [];
    const now = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const wd = (d.getDay() + 6) % 7;
      const hours = config?.schedule?.[wd];
      out.push({ iso, label: `${WD[d.getDay()]}, ${fmtDate(iso)}`, closed: !hours || hours.closed, today: i === 0 });
    }
    return out;
  }, [config]);

  useEffect(() => {
    if (!service || !date) return;
    setSlotsLoading(true);
    setTime(null);
    api.availability(date, service.id)
      .then((r) => setSlots(r.slots))
      .catch((e) => setError(e.message))
      .finally(() => setSlotsLoading(false));
  }, [service, date]);

  if (error && !config) {
    return <div className="page"><div className="card empty">Не удалось загрузить данные: {error}</div></div>;
  }
  if (!config) return <div className="page"><div className="card empty">Загрузка…</div></div>;

  const { business } = config;

  async function submit() {
    setSubmitting(true);
    setError('');
    try {
      const r = await api.book({ service_id: service.id, date, time, ...form });
      setResult(r);
      setStep(4);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) {
        setStep(2);
        const r = await api.availability(date, service.id).catch(() => null);
        if (r) setSlots(r.slots);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-dot" style={{ background: business.accent }} />
        <h1>{business.name}</h1>
        <p className="muted">{business.tagline}</p>
      </header>

      {step < 4 && (
        <div className="steps">
          {['Услуга', 'Дата и время', 'Контакты'].map((label, i) => (
            <div key={label} className={`step ${step === i + 1 ? 'active' : ''} ${step > i + 1 ? 'done' : ''}`}>
              <span className="step-num">{step > i + 1 ? '✓' : i + 1}</span>
              <span className="step-label">{label}</span>
            </div>
          ))}
        </div>
      )}

      {error && <div className="alert">{error}</div>}

      {step === 1 && (
        <section>
          <h2>Выберите услугу</h2>
          <div className="service-list">
            {config.services.map((s) => (
              <button key={s.id} className="card service-card" onClick={() => { setService(s); setStep(2); }}>
                <div className="service-name">{s.name}</div>
                {s.description && <div className="muted small">{s.description}</div>}
                <div className="service-meta">
                  <span className="price">{fmtPrice(s.price)}</span>
                  <span className="muted small">{fmtDuration(s.duration_min)}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 2 && service && (
        <section>
          <h2>Дата и время</h2>
          <div className="summary-chip">
            {service.name} · {fmtPrice(service.price)} · {fmtDuration(service.duration_min)}
            <button className="link" onClick={() => setStep(1)}>изменить</button>
          </div>
          <div className="date-row">
            {days.map((d) => (
              <button
                key={d.iso}
                disabled={d.closed}
                className={`chip ${date === d.iso ? 'selected' : ''}`}
                onClick={() => setDate(d.iso)}
                title={d.closed ? 'Выходной' : ''}
              >
                {d.today ? 'Сегодня' : d.label}
              </button>
            ))}
          </div>
          {date && (
            slotsLoading ? <div className="muted">Подбираем свободное время…</div> :
            slots.length === 0 ? <div className="card empty">На этот день свободного времени нет — выберите другую дату.</div> :
            <div className="slot-grid">
              {slots.map((t) => (
                <button key={t} className={`chip slot ${time === t ? 'selected' : ''}`} onClick={() => setTime(t)}>{t}</button>
              ))}
            </div>
          )}
          <div className="actions">
            <button className="btn ghost" onClick={() => setStep(1)}>Назад</button>
            <button className="btn" disabled={!date || !time} onClick={() => setStep(3)}>Далее</button>
          </div>
        </section>
      )}

      {step === 3 && service && date && time && (
        <section>
          <h2>Контакты</h2>
          <div className="summary-chip">
            {service.name} · {fmtDate(date)} в {time} · {fmtPrice(service.price)}
            <button className="link" onClick={() => setStep(2)}>изменить</button>
          </div>
          <div className="card form">
            <label>
              Ваше имя
              <input value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} placeholder="Как к вам обращаться" />
            </label>
            <label>
              Телефон
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+7 ___ ___-__-__" inputMode="tel" />
            </label>
            <label>
              Комментарий (необязательно)
              <textarea value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} rows={2} placeholder="Пожелания к записи" />
            </label>
          </div>
          <div className="actions">
            <button className="btn ghost" onClick={() => setStep(2)}>Назад</button>
            <button className="btn" disabled={submitting || !form.client_name.trim() || !form.phone.trim()} onClick={submit}>
              {submitting ? 'Отправляем…' : 'Записаться'}
            </button>
          </div>
        </section>
      )}

      {step === 4 && result && (
        <section className="card success">
          <div className="success-icon">✓</div>
          <h2>Вы записаны!</h2>
          <p><strong>{result.service_name}</strong></p>
          <p>{fmtDate(result.date)} в {result.time} · {fmtPrice(result.price)}</p>
          <p className="muted small">Мастер подтвердит запись по телефону {form.phone}. Если планы изменятся — просто позвоните.</p>
          <button className="btn" onClick={() => { setStep(1); setService(null); setDate(null); setTime(null); setResult(null); setForm({ client_name: '', phone: '', comment: '' }); }}>
            Записать ещё кого-то
          </button>
        </section>
      )}

      <footer className="footer muted small">
        {business.address} · <a href={`tel:${business.phone.replace(/[^+\d]/g, '')}`}>{business.phone}</a>
      </footer>
    </div>
  );
}