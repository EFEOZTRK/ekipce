import axios from 'axios';

const rawEnvUrl = import.meta.env.VITE_API_URL
  ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '')
  : import.meta.env.PROD
  ? 'https://api.xn--ekipe-1ra.com/api'
  : '';

const baseURL = rawEnvUrl
  ? rawEnvUrl.endsWith('/api')
    ? rawEnvUrl
    : `${rawEnvUrl}/api`
  : '/api';

const api = axios.create({
  baseURL,
  withCredentials: true
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('qr_auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function saveAuthToken(token) {
  if (token) {
    localStorage.setItem('qr_auth_token', token);
  }
}

export function clearAuthToken() {
  localStorage.removeItem('qr_auth_token');
}

export default api;
