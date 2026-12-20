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
  import type { GallerizedStore } from '#stores/gallerizedStore.svelte';
  import type { GalleryDisplayConfig } from '#src/content/types';
  import type { SentStatus } from '#utils/storageSentHistory';
  import { useFloatingControls } from '#utils/floatingControls.svelte';
  import browser from 'webextension-polyfill';
  import { chooseDroppedUrl, normalizeDroppedUrl } from '#src/shared/droppedUrl';

  const { store, displayConfig, onSendPage, onSendDroppedLink, pageStatus }: { store: GallerizedStore; displayConfig: GalleryDisplayConfig; onSendPage?: () => Promise<boolean>; onSendDroppedLink?: (url: string, markVisited: boolean) => Promise<boolean>; pageStatus?: SentStatus } =
    $props();

  const controls = useFloatingControls();
  const corner = $derived(displayConfig.buttonCorner);
  const vEdge = $derived(corner.startsWith('top') ? 'top' : 'bottom');
  const hEdge = $derived(corner.endsWith('left') ? 'left' : 'right');
  const thumbSizes = $derived(displayConfig.thumbSizes);
  let sendState = $state<'idle' | 'sending' | 'success' | 'error'>('idle');
  const buttonStatus = $derived(
    sendState === 'sending' ? 'sending' :
    sendState === 'error' ? 'error' :
    sendState === 'success' ? 'sent' : pageStatus,
  );
  const downloadTitle = $derived(
    buttonStatus === 'success' ? 'Previous job completed successfully. Click to submit again.' :
    buttonStatus === 'sent' ? 'Submitted; completion not yet confirmed.' :
    buttonStatus === 'no_action' ? 'Previous job completed without downloading. Click to submit again.' :
    buttonStatus === 'error' ? 'Previous submission or job failed. Click to retry.' :
    'Send current page to gdluxx',
  );
  let draggedAnchor: string | undefined;
  let dragActive = $state(false);
  let dropHover = $state(false);
  let dropFeedback = $state<'idle' | 'sending' | 'queued' | 'error'>('idle');
  let dropSequence = 0;
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

  const dropEnabled = $derived(controls.ready && controls.values.dragDrop && controls.values.download && !!onSendDroppedLink);
  const displayedTitle = $derived(
    dropHover ? 'Drop to download this link' :
    dropFeedback === 'sending' ? 'Submitting dropped link…' :
    dropFeedback === 'queued' ? 'Dropped link queued. Click to download current page.' :
    dropFeedback === 'error' ? 'Dropped link failed or was invalid. Click to download current page.' :
    dropEnabled ? downloadTitle + ' • Drop an artwork link here to download it' : downloadTitle
  );

  function clearDrag(): void {
    draggedAnchor = undefined;
    dragActive = false;
    dropHover = false;
  }

  function startDrag(event: DragEvent): void {
    clearDrag();
    if (!event.isTrusted || !event.dataTransfer) return;
    // Dragging an image inside an anchor often exposes its raw image URL.
    // Keep the actual artwork link in memory, without changing page drag data.
    for (const node of event.composedPath()) {
      if (!(node instanceof Element)) continue;
      const anchor = node.closest('a[href]');
      if (anchor instanceof HTMLAnchorElement) {
        draggedAnchor = normalizeDroppedUrl(anchor.href);
        break;
      }
    }
    dragActive = !!draggedAnchor || event.composedPath().some((node) => node instanceof HTMLImageElement)
      || event.dataTransfer.types.includes('text/uri-list');
  }

  $effect(() => {
    if (!dropEnabled) {
      clearDrag();
      return;
    }
    document.addEventListener('dragstart', startDrag, true);
    document.addEventListener('dragend', clearDrag, true);
    // A drop elsewhere ends the highlight; the button must read the anchor first.
    const endDrop = (event: DragEvent) => {
      if (!event.composedPath().some((node) => node instanceof Element && node.id === 'gz-send-page')) clearDrag();
    };
    document.addEventListener('drop', endDrop, true);
    window.addEventListener('blur', clearDrag);
    return () => {
      document.removeEventListener('dragstart', startDrag, true);
      document.removeEventListener('dragend', clearDrag, true);
      document.removeEventListener('drop', endDrop, true);
      window.removeEventListener('blur', clearDrag);
      clearDrag();
    };
  });

  $effect(() => () => {
    dropSequence++;
    if (feedbackTimer !== undefined) clearTimeout(feedbackTimer);
  });

  function handleDragOver(event: DragEvent): void {
    if (!dropEnabled || !event.isTrusted || !event.dataTransfer) return;
    if (!draggedAnchor && !event.dataTransfer.types.some((type) => type === 'text/uri-list' || type === 'text/plain')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    dropHover = true;
  }

  function handleDragLeave(event: DragEvent): void {
    if (event.relatedTarget instanceof Node && event.currentTarget instanceof Node
        && event.currentTarget.contains(event.relatedTarget)) return;
    dropHover = false;
  }

  async function handleDrop(event: DragEvent): Promise<void> {
    if (!dropEnabled || !onSendDroppedLink || !event.isTrusted || !event.dataTransfer) return;
    event.preventDefault();
    event.stopPropagation();
    const url = chooseDroppedUrl(
      draggedAnchor,
      event.dataTransfer.getData('text/uri-list'),
      event.dataTransfer.getData('text/plain'),
    );
    clearDrag();
    const sequence = ++dropSequence;
    if (feedbackTimer !== undefined) clearTimeout(feedbackTimer);
    dropFeedback = url ? 'sending' : 'error';
    try {
      if (url) {
        const accepted = await onSendDroppedLink(url, controls.values.markVisited);
        if (sequence === dropSequence) dropFeedback = accepted ? 'queued' : 'error';
      }
    } catch (error) {
      console.error('gdluxx dropped link failed', error);
      if (sequence === dropSequence) dropFeedback = 'error';
    } finally {
      if (sequence === dropSequence) {
        feedbackTimer = setTimeout(() => { dropFeedback = 'idle'; }, 2500);
      }
    }
  }

  // Fast foreground refresh; the background alarm remains the fallback.
  $effect(() => {
    if (buttonStatus !== 'sent' || !controls.values.download) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        void browser.runtime.sendMessage({ action: 'customRefreshPendingJobs' }).catch(() => {});
      }
    };
    const timer = setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  });
  async function sendPage(): Promise<void> {
    if (!onSendPage || sendState !== 'idle') return;
    sendState = 'sending';
    try {
      sendState = (await onSendPage()) ? 'success' : 'error';
    } catch (error) {
      console.error('gdluxx floating download failed', error);
      sendState = 'error';
    } finally {
      setTimeout(() => { sendState = 'idle'; }, 1800);
    }
  }
</script>

<div
  id="gz-controls"
  class:gz-compact={controls.values.compact}
  class:gz-hover-reveal={controls.effective.hoverReveal}
  class:gz-opacity-held={store.open || store.sdOpen || (controls.effective.highlightJobs && controls.values.download && !!onSendPage && (buttonStatus === 'sending' || buttonStatus === 'sent' || buttonStatus === 'error'))}
  class:gz-drag-visible={dropEnabled && (dragActive || dropHover || dropFeedback !== 'idle')}
  style:--gz-idle-opacity={controls.effective.autoFade ? controls.effective.idleOpacity / 100 : 1}
  style="{vEdge}: 18px; {hEdge}: 18px;"
>
  {#if controls.values.gallery || store.open}
  <div id="gz-sd">
    {#if store.sdOpen}
      <div
        id="gz-sd-popup"
        style={vEdge === 'top' ? 'bottom: auto; top: calc(100% + 6px);' : ''}
      >
        {#each thumbSizes as size (size)}
          <button
            class="gz-sd-item {store.activeThumbSize === size ? 'gz-sd-active' : ''}"
            onclick={(e) => {
              e.stopPropagation();
              store.setThumbSize(size);
              store.closeSd();
            }}
          >
            {size}px
          </button>
        {/each}
      </div>
    {/if}
    <button
      id="gz-sd-btn"
      title="Thumbnail size"
      onclick={(e) => {
        e.stopPropagation();
        store.toggleSd();
      }}
    >
      ⊞
    </button>
  </div>

  {/if}
  {#if onSendPage && controls.values.download}
    <button
      id="gz-send-page"
      class:sending={buttonStatus === 'sending'}
      class:queued={buttonStatus === 'sent'}
      class:downloaded={buttonStatus === 'success'}
      class:skipped={buttonStatus === 'no_action'}
      class:failed={buttonStatus === 'error'}
      class:gz-drop-target={dropEnabled && dragActive}
      class:gz-drop-hover={dropEnabled && dropHover}
      class:gz-drop-queued={dropFeedback === 'queued'}
      class:gz-drop-error={dropFeedback === 'error'}
      title={displayedTitle}
      aria-label={displayedTitle}
      disabled={sendState !== 'idle'}
      ondragenter={handleDragOver}
      ondragover={handleDragOver}
      ondragleave={handleDragLeave}
      ondrop={(e) => { void handleDrop(e); }}
      onclick={(e) => { e.stopPropagation(); void sendPage(); }}
    >
      {#if dropFeedback !== 'idle'}
        {#if controls.values.compact}
          {dropFeedback === 'sending' ? '⌛' : dropFeedback === 'queued' ? '↗' : '!'}
        {:else}
          {dropFeedback === 'sending' ? 'Sending link…' : dropFeedback === 'queued' ? 'Link queued' : 'Drop failed'}
        {/if}
      {:else if controls.values.compact}
        {#if buttonStatus === 'sending' || buttonStatus === 'sent'}&#8987;
        {:else if buttonStatus === 'success'}&#10003;
        {:else if buttonStatus === 'error'}!
        {:else if buttonStatus === 'no_action'}&#8212;
        {:else}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
        {/if}
      {:else if buttonStatus === 'sending'}Sending...
      {:else if buttonStatus === 'sent'}Queued
      {:else if buttonStatus === 'success'}&#10003; Downloaded
      {:else if buttonStatus === 'no_action'}Skipped
      {:else if buttonStatus === 'error'}Retry
      {:else}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg> Download
      {/if}
    </button>
  {/if}
  {#if controls.values.gallery || store.open}
  <button
    id="gz-btn"
    title={store.open ? 'Close gallery' : 'Open gallery'}
    aria-label={store.open ? 'Close gallery' : 'Open gallery'}
    onclick={() => {
      store.closeSd();
      store.toggleGallery();
    }}
  >
    {#if controls.values.compact}
      {#if store.open}&#215;{:else}&#9638;{/if}
    {:else if store.open}
      × Close
    {:else}
      🖼 Gallery
    {/if}
    {#if !controls.values.compact && store.urls !== null}
      <span class="gz-badge">{store.urls.length}</span>
    {/if}
    {#if !controls.values.compact && store.accumulating}
      <span
        class="gz-badge gz-badge-acc"
        title="Accumulating while you scroll"
      >
        {store.accumulatedCount}
      </span>
    {/if}
  </button>
  {/if}
</div>

