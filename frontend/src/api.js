import axios from "axios";

export const API = "/api";

const TOKEN_KEY = "infrawatch_access_token";
const EXPIRY_KEY = "infrawatch_token_expires_at";

const api = axios.create({
  baseURL: "",
  timeout: 15000,
});

function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(EXPIRY_KEY);
  window.dispatchEvent(new Event("infrawatch:unauthorized"));
}

api.interceptors.request.use(
  (config) => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    const expiresAt = Number(sessionStorage.getItem(EXPIRY_KEY));

    if (token && (!expiresAt || Date.now() >= expiresAt)) {
      clearSession();
      return Promise.reject(new Error("Session expired. Please sign in again."));
    }

    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      clearSession();
    }

    return Promise.reject(error);
  }
);

export default api;


