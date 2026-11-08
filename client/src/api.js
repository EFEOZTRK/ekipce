import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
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

