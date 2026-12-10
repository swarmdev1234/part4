import { create } from 'zustand';

interface UiState {
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  csrfToken: string | null;
  setCsrfToken: (token: string | null) => void;
  autoScrollLogs: boolean;
  setAutoScrollLogs: (enabled: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  mobileNavOpen: false,
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  csrfToken: null,
  setCsrfToken: (token) => set({ csrfToken: token }),
  autoScrollLogs: true,
  setAutoScrollLogs: (enabled) => set({ autoScrollLogs: enabled }),
}));
