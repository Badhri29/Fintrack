import axios, { type AxiosRequestConfig } from 'axios';

declare module 'axios' {
  export interface AxiosRequestConfig {
    _skipRetry?: boolean;
    _retryCount?: number;
  }
}

const API_BASE_URL =
  import.meta.env.VITE_API_URL || '/api';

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

    return Promise.reject(error);
  }
);

export default api;
