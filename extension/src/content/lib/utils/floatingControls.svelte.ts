import { onMount } from 'svelte';
import browser from 'webextension-polyfill';

const keys = {
  download: 'gdluxx_custom_show_download',
  gallery: 'gdluxx_custom_show_gallery',
  compact: 'gdluxx_custom_compact_controls',
  autoFade: 'gdluxx_custom_auto_fade',
  idleOpacity: 'gdluxx_custom_idle_opacity',
  hoverReveal: 'gdluxx_custom_hover_reveal',
  highlightJobs: 'gdluxx_custom_highlight_jobs',
} as const;
type Preference = keyof typeof keys;
const defaults = {
  download: true,
  gallery: true,
  compact: false,
  autoFade: true,
  idleOpacity: 10,
  hoverReveal: true,
  highlightJobs: true,
};
type Preferences = typeof defaults;
type BooleanPreference = Exclude<Preference, 'idleOpacity'>;

function normalizeOpacity(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(10, Math.round(value)))
    : defaults.idleOpacity;
}

export function useFloatingControls() {
  const values = $state<Preferences>({ ...defaults });
  function apply(field: Preference, value: unknown): void {
    if (field === 'idleOpacity') values.idleOpacity = normalizeOpacity(value);
    else values[field] = typeof value === 'boolean' ? value : defaults[field];
  }
  let error = $state('');
  const fields = Object.keys(keys) as Preference[];
  onMount(() => {
    let disposed = false;
    const changed = new Set<Preference>();
    const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local') return;
      for (const field of fields) {
        if (keys[field] in changes) {
          changed.add(field);
          const next = changes[keys[field]]?.newValue;
          apply(field, next);
        }
      }
    };
    browser.storage.onChanged.addListener(listener);
    void browser.storage.local.get(Object.values(keys)).then((stored) => {
      if (disposed) return;
      for (const field of fields) {
        if (changed.has(field)) continue;
        const value = stored[keys[field]];
        apply(field, value);
      }
    }).catch((err) => { if (!disposed) error = String(err); });
    return () => { disposed = true; browser.storage.onChanged.removeListener(listener); };
  });
  function set(field: BooleanPreference, value: boolean): Promise<void>;
  function set(field: 'idleOpacity', value: number): Promise<void>;
  async function set(field: Preference, value: boolean | number): Promise<void> {
    const next = field === 'idleOpacity' ? normalizeOpacity(value) : value;
    try {
      await browser.storage.local.set({ [keys[field]]: next });
      apply(field, next);
      error = '';
    } catch (err) {
      error = String(err);
    }
  }
  return { values, set, get error() { return error; } };
}