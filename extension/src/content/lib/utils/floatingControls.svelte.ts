import { onMount } from 'svelte';
import browser from 'webextension-polyfill';

const keys = {
  download: 'gdluxx_custom_show_download',
  gallery: 'gdluxx_custom_show_gallery',
  compact: 'gdluxx_custom_compact_controls',
} as const;
type Preference = keyof typeof keys;

export function useFloatingControls() {
  const values = $state({ download: true, gallery: true, compact: false });
  let error = $state('');
  const fields = Object.keys(keys) as Preference[];
  onMount(() => {
    let disposed = false;
    const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local') return;
      for (const field of fields) {
        if (keys[field] in changes) {
          const next = changes[keys[field]]?.newValue;
          values[field] = typeof next === 'boolean' ? next : field !== 'compact';
        }
      }
    };
    browser.storage.onChanged.addListener(listener);
    void browser.storage.local.get(Object.values(keys)).then((stored) => {
      if (disposed) return;
      for (const field of fields) {
        const value = stored[keys[field]];
        if (typeof value === 'boolean') values[field] = value;
      }
    }).catch((err) => { if (!disposed) error = String(err); });
    return () => { disposed = true; browser.storage.onChanged.removeListener(listener); };
  });
  async function set(field: Preference, value: boolean): Promise<void> {
    try {
      await browser.storage.local.set({ [keys[field]]: value });
      values[field] = value;
      error = '';
    } catch (err) {
      error = String(err);
    }
  }
  return { values, set, get error() { return error; } };
}