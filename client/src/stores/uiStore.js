import { create } from 'zustand';
import { createUuid, errorText } from '@/api/apiClient';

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
