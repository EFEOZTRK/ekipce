import axios from 'axios';
import * as Sentry from '@sentry/react';

function resolveBaseUrl() {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return '/api';
    }
  }
  return 'https://api.xn--ekipe-1ra.com/api';
}

const api = axios.create({
  baseURL: resolveBaseUrl(),
  withCredentials: true
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('qr_auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    // Report unexpected 5xx server crashes or network failures to Sentry (skip normal 401/403/400 validation responses)
    if (!status || status >= 500) {
      Sentry.captureException(error, {
        extra: {
          url: error.config?.url,
          method: error.config?.method,
          status,
          responseData: error.response?.data
        }
      });
    }
    return Promise.reject(error);
  }
);

export function saveAuthToken(token) {
  if (token) {
    localStorage.setItem('qr_auth_token', token);
  }
}

export function clearAuthToken() {
  localStorage.removeItem('qr_auth_token');
}

/**
 * Converts Punycode IDN origin (https://www.xn--ekipe-1ra.com) to human-readable
 * Turkish domain (https://www.ekipçe.com) for user-facing display & copy links.
 */
export function getDisplayOrigin() {
  if (typeof window === 'undefined') return 'https://www.ekipçe.com';
  return window.location.origin.replace(/xn--ekipe-1ra\.com/gi, 'ekipçe.com');
}

export default api;
