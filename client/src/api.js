async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data.error || `Ошибка ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

export const api = {
  config: () => request('/api/public/config'),
  availability: (date, serviceId) => request(`/api/public/availability?date=${date}&service_id=${serviceId}`),
  book: (payload) => request('/api/public/bookings', { method: 'POST', body: payload }),
  login: (password) => request('/api/admin/login', { method: 'POST', body: { password } }),
  bookings: (token) => request('/api/admin/bookings', { token }),
  setBookingStatus: (token, id, status) => request(`/api/admin/bookings/${id}`, { method: 'PATCH', body: { status }, token }),
  services: (token) => request('/api/admin/services', { token }),
  addService: (token, svc) => request('/api/admin/services', { method: 'POST', body: svc, token }),
  updateService: (token, id, patch) => request(`/api/admin/services/${id}`, { method: 'PATCH', body: patch, token }),
  deleteService: (token, id) => request(`/api/admin/services/${id}`, { method: 'DELETE', token }),
  settings: (token) => request('/api/admin/settings', { token }),
  saveSettings: (token, payload) => request('/api/admin/settings', { method: 'PUT', body: payload, token })
};