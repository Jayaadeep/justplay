import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, createUuid, errorText } from './api';

export const useAuth = create((set) => ({
  user: null,
  ready: false,
  bootError: null,
  async boot() {
    set({ bootError: null });
    try {
      set({ user: await api('/users/me'), bootError: null });
    } catch (error) {
      if (error?.response?.status === 401) {
        set({ user: null, bootError: null });
      } else {
        set({ bootError: error });
      }
    } finally {
      set({ ready: true });
    }
  },
  async signIn(action, body) {
    const user = await api('/auth/' + action, { method: 'POST', body });
    set({ user });
    return user;
  },
  async update(body) {
    const user = await api('/users/me', { method: 'PATCH', body });
    set({ user });
    return user;
  },
  async logout() {
    await api('/auth/logout', { method: 'POST' });
    set({ user: null });
  },
  clear() {
    set({ user: null });
  },
}));

export const usePrefs = create(
  persist(
    (set) => ({
      theme: 'system',
      onboardingDone: false,
      searchHistory: [],
      setTheme: (theme) => set({ theme }),
      finishOnboarding: () => set({ onboardingDone: true }),
      rememberSearch: (query) =>
        set((state) => ({
          searchHistory: [query, ...state.searchHistory.filter((value) => value !== query)].slice(
            0,
            8,
          ),
        })),
      forgetSearch: (query) =>
        set((state) => ({ searchHistory: state.searchHistory.filter((value) => value !== query) })),
    }),
    { name: 'just-play-preferences' },
  ),
);

export const useUI = create((set) => ({
  toast: null,
  unread: 0,
  liveCount: 0,
  upload: null,
  setUnread: (unread) => set({ unread }),
  setLiveCount: (liveCount) => set({ liveCount }),
  setUpload: (upload) => set({ upload }),
  showToast: (message, options = {}) => set({ toast: { message, id: createUuid(), ...options } }),
  hideToast: (id) => set((state) => (state.toast?.id === id ? { toast: null } : {})),
}));

export function notify(message, options) {
  useUI.getState().showToast(message, options);
}

export function notifyError(error) {
  notify(typeof error === 'string' ? error : errorText(error), { kind: 'error' });
}
