import { create } from 'zustand';

const KEY = 'dedbooth';
const savedName = () => { try { return String(JSON.parse(localStorage.getItem(KEY) ?? '{}').name ?? ''); } catch { return ''; } };
let timer = 0;
/** The only thing remembered between visits is the name, so a reload can rejoin a room. Photos are never stored. */
export const useStore = create<{ name: string; toast: string; setName(n: string): void; say(m: string): void }>(set => ({
  name: savedName(), toast: '',
  setName(name) { set({ name }); try { localStorage.setItem(KEY, JSON.stringify({ name })); } catch { /* private window */ } },
  say(toast) { set({ toast }); clearTimeout(timer); timer = window.setTimeout(() => set({ toast: '' }), 5000); },
}));
