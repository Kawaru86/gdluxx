import { onMount } from 'svelte';
import browser from 'webextension-polyfill';

const keys = {
  download: 'gdluxx_custom_show_download',
  dragDrop: 'gdluxx_custom_drag_drop',
  markVisited: 'gdluxx_custom_mark_visited',
  markCompletedPixivVisited: 'gdluxx_custom_mark_completed_pixiv_visited',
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
  dragDrop: true,
  markVisited: true,
  markCompletedPixivVisited: false,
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

type OpacityPreferences = Pick<Preferences, 'autoFade' | 'idleOpacity' | 'hoverReveal' | 'highlightJobs'>;
const sitePrefix = 'gdluxx_custom_site_opacity:';
function normalizeSite(value: unknown): OpacityPreferences | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<OpacityPreferences>;
  return {
    autoFade: typeof raw.autoFade === 'boolean' ? raw.autoFade : defaults.autoFade,
    idleOpacity: normalizeOpacity(raw.idleOpacity),
    hoverReveal: typeof raw.hoverReveal === 'boolean' ? raw.hoverReveal : defaults.hoverReveal,
    highlightJobs: typeof raw.highlightJobs === 'boolean' ? raw.highlightJobs : defaults.highlightJobs,
  };
}

export function useFloatingControls() {
  const hostname = window.location.hostname.toLowerCase();
  let siteOverrides = $state<Record<string, OpacityPreferences>>({});
  let ready = $state(false);
  let siteBusy = $state(false);
  const site = $derived(Object.prototype.hasOwnProperty.call(siteOverrides, hostname) ? siteOverrides[hostname] : undefined);
  const savedSites = $derived(Object.keys(siteOverrides).sort());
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
    const changedSites = new Set<string>();
    function applySite(key: string, value: unknown): void {
      const host = key.slice(sitePrefix.length);
      if (!host) return;
      const next = normalizeSite(value);
      const entries = Object.entries(siteOverrides).filter(([name]) => name !== host);
      if (next) entries.push([host, next]);
      siteOverrides = Object.fromEntries(entries);
    }
    const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local') return;
      for (const [key, change] of Object.entries(changes)) {
        if (key.startsWith(sitePrefix)) {
          changedSites.add(key);
          applySite(key, change?.newValue);
        }
      }
      for (const field of fields) {
        if (keys[field] in changes) {
          changed.add(field);
          const next = changes[keys[field]]?.newValue;
          apply(field, next);
        }
      }
    };
    browser.storage.onChanged.addListener(listener);
    void browser.storage.local.get(null).then((stored) => {
      if (disposed) return;
      for (const [key, value] of Object.entries(stored)) {
        if (key.startsWith(sitePrefix) && !changedSites.has(key)) applySite(key, value);
      }
      ready = true;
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
  const effective = $derived({ ...values, ...site });
  async function writeSite(next: OpacityPreferences | undefined, host = hostname): Promise<void> {
    if (!ready || siteBusy || !host) return;
    siteBusy = true;
    try {
      const key = sitePrefix + host;
      if (next) await browser.storage.local.set({ [key]: next });
      else await browser.storage.local.remove(key);
      // The storage listener synchronizes every mounted instance.
      error = '';
    } catch (err) {
      error = String(err);
    } finally {
      siteBusy = false;
    }
  }
  function enableSite(): Promise<void> {
    return writeSite({ autoFade: values.autoFade, idleOpacity: values.idleOpacity,
      hoverReveal: values.hoverReveal, highlightJobs: values.highlightJobs });
  }
  function resetSite(host = hostname): Promise<void> { return writeSite(undefined, host); }
  function setSite<K extends keyof OpacityPreferences>(field: K, value: OpacityPreferences[K]): Promise<void> {
    if (!site) return Promise.resolve();
    return writeSite({ ...site, [field]: field === 'idleOpacity' ? normalizeOpacity(value) : value });
  }
  return { values, set, get effective() { return effective; }, hostname,
    get site() { return site; }, get savedSites() { return savedSites; },
    get ready() { return ready; }, get siteBusy() { return siteBusy; },
    enableSite, resetSite, setSite, get error() { return error; } };
}