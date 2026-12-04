import { create } from 'zustand';
import { api } from '@/api/apiClient';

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
