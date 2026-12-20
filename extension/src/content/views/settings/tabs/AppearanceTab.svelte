<!--
  - Copyright (C) 2025 jsouthgb
  -
  - This file is part of gdluxx.
  -
  - gdluxx is free software; you can redistribute it and/or modify
  - it under the terms of the GNU General Public License version 2 (GPL-2.0),
  - as published by the Free Software Foundation.
  -->

<script lang="ts">
  import { onMount } from 'svelte';
  import browser from 'webextension-polyfill';
  import { Button } from '#components/ui';
  import { useFloatingControls } from '#utils/floatingControls.svelte';
  import type { HoverPreviewMode } from '#src/content/types';
  import ThemePreview from './ThemePreview.svelte';

  interface AppearanceTabProps {
    currentTheme: string;
    isFullscreen: boolean;
    showImagePreviews: boolean;
    showImageHoverPreview: HoverPreviewMode;
    onThemeChange: (event: Event) => void;
    onToggleDisplayMode: () => void | Promise<void>;
    onToggleImagePreviews: (event: Event) => void | Promise<void>;
    onToggleImageHoverPreview: (event: Event) => void | Promise<void>;
  }

  const { currentTheme, isFullscreen, onThemeChange, onToggleDisplayMode }: AppearanceTabProps =
    $props();

  const controls = useFloatingControls();
  let historyGranted = $state(false);
  let permissionError = $state('');
  let permissionBusy = $state(false);

  async function historyPermission(action: 'customHistoryPermissionStatus' | 'customGrantHistoryPermission' | 'customRevokeHistoryPermission'): Promise<void> {
    try {
      const response = await browser.runtime.sendMessage({ action }) as { success: boolean; message?: string; data?: { granted?: boolean } };
      if (!response?.success) throw new Error(response?.message ?? 'Could not check browser history access');
      historyGranted = response.data?.granted === true;
      permissionError = '';
    } catch (error) {
      permissionError = String(error);
    }
  }

  async function changeHistoryPermission(): Promise<void> {
    permissionBusy = true;
    try {
      await historyPermission(historyGranted ? 'customRevokeHistoryPermission' : 'customGrantHistoryPermission');
    } finally {
      permissionBusy = false;
    }
  }

  onMount(() => {
    const refresh = () => { void historyPermission('customHistoryPermissionStatus'); };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  });
  const allThemes = [
    'light',
    'dark',
    'cupcake',
    'emerald',
    'corporate',
    'retro',
    'valentine',
    'garden',
    'aqua',
    'pastel',
    'fantasy',
    'cyberpunk',
    'halloween',
    'forest',
    'black',
    'luxury',
    'dracula',
    'business',
    'night',
    'coffee',
    'dim',
    'wireframe',
    'cmyk',
    'autumn',
    'acid',
    'lemonade',
    'winter',
    'nord',
    'sunset',
  ];

  function handleThemeSelect(theme: string): void {
    const syntheticEvent = new Event('change');
    Object.defineProperty(syntheticEvent, 'target', {
      value: { value: theme },
      writable: false,
    });
    onThemeChange(syntheticEvent);
  }
</script>

<div class="mx-2 my-4">
  <div class="card bg-base-200 mb-4 max-w-[640px] shadow-xl">
    <div class="card-body">
      <div class="card-title">Floating controls</div>
      <p>Global preferences for the floating buttons on permitted websites.</p>
      <label class="flex items-center justify-between gap-4">
        <span>Show Download button</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.download}
          onchange={(event) => { const input = event.currentTarget; void controls.set('download', input.checked); }} />
      </label>
      <label class="flex items-center justify-between gap-4">
        <span>Show Gallery and thumbnail size buttons</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.gallery}
          onchange={(event) => { const input = event.currentTarget; void controls.set('gallery', input.checked); }} />
      </label>
      <label class="flex items-center justify-between gap-4">
        <span>Compact icon-only buttons</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.compact}
          onchange={(event) => { const input = event.currentTarget; void controls.set('compact', input.checked); }} />
      </label>
      <div class="divider my-1">Drag-and-drop downloads</div>
      <label class="flex items-center justify-between gap-4">
        <span>Enable drag-and-drop downloads</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.dragDrop}
          onchange={(event) => { void controls.set('dragDrop', event.currentTarget.checked); }} />
      </label>
      <label class="flex items-center justify-between gap-4">
        <span>Mark dropped links as visited</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.markVisited}
          disabled={!controls.values.dragDrop}
          onchange={(event) => { void controls.set('markVisited', event.currentTarget.checked); }} />
      </label>
      <p class="text-sm">Records accepted dropped links in browser history without opening them.</p>
      <label class="flex items-center justify-between gap-4">
        <span>Mark completed Pixiv artworks as visited</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.markCompletedPixivVisited}
          onchange={(event) => { void controls.set('markCompletedPixivVisited', event.currentTarget.checked); }} />
      </label>
      <p class="text-sm">Adds fully downloaded artwork pages from gallery jobs you submit to your browser history. Requires the custom server and optional history access. Link colors depend on the browser and website.</p>
      <div class="flex items-center justify-between gap-2">
        <span class="text-sm">{historyGranted ? 'History access granted' : 'History access not granted'}</span>
        <button type="button" class="btn btn-sm" disabled={permissionBusy} onclick={() => { void changeHistoryPermission(); }}>
          {historyGranted ? 'Revoke history access' : 'Grant history access'}
        </button>
      </div>
      {#if permissionError}<p class="text-error" role="alert">{permissionError}</p>{/if}
      <div class="divider my-1">Overlay opacity</div>
      <label class="flex items-center justify-between gap-4">
        <span>Automatically fade floating buttons</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.autoFade}
          onchange={(event) => { void controls.set('autoFade', event.currentTarget.checked); }} />
      </label>
      <label class="flex flex-col gap-2">
        <span>Idle opacity: {controls.values.idleOpacity}% ({100 - controls.values.idleOpacity}% transparent)</span>
        <input type="range" class="range range-primary" min="10" max="100" step="5"
          value={controls.values.idleOpacity} disabled={!controls.values.autoFade}
          onchange={(event) => { void controls.set('idleOpacity', event.currentTarget.valueAsNumber); }} />
      </label>
      <label class="flex items-center justify-between gap-4">
        <span>Full opacity on hover</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.hoverReveal}
          disabled={!controls.values.autoFade}
          onchange={(event) => { void controls.set('hoverReveal', event.currentTarget.checked); }} />
      </label>
      <label class="flex items-center justify-between gap-4">
        <span>Highlight active and failed downloads</span>
        <input type="checkbox" class="toggle toggle-primary" checked={controls.values.highlightJobs}
          disabled={!controls.values.autoFade}
          onchange={(event) => { void controls.set('highlightJobs', event.currentTarget.checked); }} />
      </label>
      <p class="text-sm">Open gallery controls and keyboard-focused buttons remain fully visible. Devices without hover keep full opacity.</p>
      <div class="divider my-1">Website-specific appearance</div>
      <p class="break-all text-sm">Current website: {controls.hostname || 'Unavailable'}</p>
      <label class="flex items-center justify-between gap-4">
        <span>Override global opacity settings</span>
        <input type="checkbox" class="toggle toggle-primary" checked={!!controls.site}
          disabled={!controls.ready || controls.siteBusy || !controls.hostname}
          onchange={(event) => { if (event.currentTarget.checked) void controls.enableSite(); else void controls.resetSite(); }} />
      </label>
      {#if controls.site}
        <label class="flex items-center justify-between gap-4">
          <span>Automatically fade buttons</span>
          <input type="checkbox" class="toggle toggle-primary" checked={controls.site.autoFade} disabled={controls.siteBusy}
            onchange={(event) => { void controls.setSite('autoFade', event.currentTarget.checked); }} />
        </label>
        <label class="flex flex-col gap-2">
          <span>Site idle opacity: {controls.site.idleOpacity}% ({100 - controls.site.idleOpacity}% transparent)</span>
          <input type="range" class="range range-primary" min="10" max="100" step="5" value={controls.site.idleOpacity}
            disabled={controls.siteBusy || !controls.site.autoFade}
            onchange={(event) => { void controls.setSite('idleOpacity', event.currentTarget.valueAsNumber); }} />
        </label>
        <label class="flex items-center justify-between gap-4">
          <span>Full opacity on hover</span>
          <input type="checkbox" class="toggle toggle-primary" checked={controls.site.hoverReveal}
            disabled={controls.siteBusy || !controls.site.autoFade}
            onchange={(event) => { void controls.setSite('hoverReveal', event.currentTarget.checked); }} />
        </label>
        <label class="flex items-center justify-between gap-4">
          <span>Highlight active and failed downloads</span>
          <input type="checkbox" class="toggle toggle-primary" checked={controls.site.highlightJobs}
            disabled={controls.siteBusy || !controls.site.autoFade}
            onchange={(event) => { void controls.setSite('highlightJobs', event.currentTarget.checked); }} />
        </label>
        <button type="button" class="btn btn-sm" disabled={controls.siteBusy} onclick={() => { void controls.resetSite(); }}>Reset to global defaults</button>
      {:else}
        <p class="text-sm">This website inherits global opacity settings.</p>
      {/if}
      {#if controls.savedSites.length}
        <details>
          <summary class="cursor-pointer">Saved website overrides ({controls.savedSites.length})</summary>
          {#each controls.savedSites as host (host)}
            <div class="flex items-center justify-between gap-2 py-1">
              <span class="break-all text-sm">{host}</span>
              <button type="button" class="btn btn-sm" disabled={controls.siteBusy} onclick={() => { void controls.resetSite(host); }}>Remove</button>
            </div>
          {/each}
        </details>
      {/if}
      {#if controls.error}<p class="text-error" role="alert">{controls.error}</p>{/if}
    </div>
  </div>
  <div class="card bg-base-200 mb-4 max-w-[640px] shadow-xl">
    <div class="card-body">
      <div class="card-title">Display Mode</div>
      <p>Modal view or fullscreen overlay for maximum space.</p>
      <div class="card-actions justify-end">
        <Button
          variant="secondary"
          onclick={onToggleDisplayMode}
        >
          {isFullscreen ? 'Switch to Modal' : 'Switch to Fullscreen'}
        </Button>
      </div>
    </div>
  </div>

  <div class="card bg-base-200 border-base-200 mb-4 max-w-[900px] border shadow-xl">
    <div class="card-body">
      <div class="card-title">Theme Selection</div>
      <ThemePreview
        themes={allThemes}
        {currentTheme}
        onThemeSelect={handleThemeSelect}
      />

      <p class="text-base-content text-right text-sm">
        Props to <a
          href="https://daisyui.com"
          class="link">daisyUI</a
        >
      </p>
    </div>
  </div>
</div>
