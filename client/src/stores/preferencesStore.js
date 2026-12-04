import { create } from 'zustand';
import { persist } from 'zustand/middleware';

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
