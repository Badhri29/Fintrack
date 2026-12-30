import axios, { type AxiosRequestConfig } from 'axios';

declare module 'axios' {
  export interface AxiosRequestConfig {
    _skipRetry?: boolean;
    _retryCount?: number;
  }
}

const isCapacitorNative =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'capacitor:' ||
    (window as any).Capacitor?.isNativePlatform?.() === true);

const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (isCapacitorNative ? 'https://networth.duckdns.org/api' : '/api');

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');

  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Automatically retry transient deployment/cold-start errors (502, 503, 504, or network unavailable)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as AxiosRequestConfig | undefined;
    if (!config || config._skipRetry) {
      return Promise.reject(error);
    }

    const status = error.response?.status;
    const isTransientGatewayError =
      status === 502 ||
      status === 503 ||
      status === 504 ||
      (!error.response && error.code !== 'ERR_CANCELED');

    const retryCount = config._retryCount || 0;
    const maxRetries = 6;

    if (isTransientGatewayError && retryCount < maxRetries) {
      config._retryCount = retryCount + 1;
      const delayMs = Math.min(1500 + retryCount * 1000, 5000);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return api(config);
    }

    // Silent refresh-token rotation on 401 (excluding auth endpoints)
    const url = config.url || '';
    if (
      status === 401 &&
      !config._skipRetry &&
      !url.includes('/auth/login') &&
      !url.includes('/auth/refresh') &&
      !url.includes('/auth/verify-2fa-login')
    ) {
      config._skipRetry = true;
      try {
        const refreshRes = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          {},
          { withCredentials: true, timeout: 8000 }
        );
        const newToken = refreshRes.data?.token;
        if (newToken) {
          localStorage.setItem('token', newToken);
          if (config.headers) {
            config.headers.Authorization = `Bearer ${newToken}`;
          }
          return api(config);
        }
      } catch {
        // Refresh failed; caller handles unauthenticated state
      }
    }

    return Promise.reject(error);
  }
);

export default api;
