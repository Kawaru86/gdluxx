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
  import { fade } from 'svelte/transition';
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { resolve } from '$app/paths';
  import { jobStore } from '$lib/stores/jobs.svelte';
  import { Button, Chip, Info, ConfirmModal, Toggle, Tooltip } from '$lib/components/ui';
  import { Icon } from '$lib/components/index';
  import type { JobListItem, JobStatus } from '$lib/types/jobs';
  import { getStatusColor, getStatusText } from '$lib/utils/jobStatus';
  import { toastStore } from '$lib/stores/toast';
  import { readProcessControls, type ProcessControlState } from '$lib/client/processControl';

  const tooltip = $state({
    visible: false,
    x: 0,
    y: 0,
    text: '',
  });

  interface Props {
    initialJobs?: JobListItem[];
    initialTotal?: number;
  }

  const { initialJobs = [], initialTotal = 0 }: Props = $props();

  let queuePaused = $state<boolean | null>(null);
  let queueBusy = $state(false);
  let queueReading = false;
  let queueRevision = 0;
  let queueDisposed = false;
  let processState = $state<ProcessControlState | null>(null);
  let processBusy = $state(false);
  let processReading = false;
  let processRevision = 0;

  function isPausedJob(job: JobListItem): boolean {
    return job.status === 'running' && Boolean(processState?.pausedIds.includes(job.id));
  }

  async function refreshProcessState(): Promise<void> {
    if (queueDisposed || processBusy || processReading) return;
    processReading = true;
    const revision = processRevision;
    try {
      const state = await readProcessControls();
      if (!queueDisposed && revision === processRevision) processState = state;
    } catch {
      if (!queueDisposed && revision === processRevision) processState = null;
    } finally {
      processReading = false;
    }
  }

  async function changeProcesses(paused: boolean, jobId?: string): Promise<void> {
    if (queueDisposed || processBusy || queueBusy || !processState?.supported) return;
    processBusy = true;
    processRevision++;
    queueRevision++;
    try {
      const state = await readProcessControls(jobId ? { jobId, paused } : { all: true, paused });
      if (queueDisposed) return;
      processState = state;
      queuePaused = state.queuePaused;
      if (state.failedIds.length || (paused && state.unpausedIds.length)) {
        toastStore.warning(
          'Some downloads could not be controlled',
          'Check the paused and running counts. The queue remains held.',
        );
      } else if (state.pendingIds.length) {
        toastStore.warning(
          'Pause requested',
          'Starting downloads will be suspended when their processes attach.',
        );
      } else {
        toastStore.success(
          paused ? 'Pause requested' : 'Resumed',
          jobId ? 'Download control updated.' : 'Global download control updated.',
        );
      }
    } catch (error) {
      if (!queueDisposed) {
        processState = null;
        queuePaused = null;
        toastStore.error(
          'Download control failed',
          error instanceof Error ? error.message : 'Unknown error',
        );
      }
    } finally {
      processBusy = false;
      void refreshProcessState();
      void refreshQueueState();
    }
  }

  async function readQueueState(response: Response): Promise<boolean> {
    if (!response.ok) throw new Error(`Queue request failed (${response.status})`);
    const result = await response.json();
    if (typeof result.paused !== 'boolean') throw new Error('Invalid queue response');
    return result.paused;
  }

  async function refreshQueueState(): Promise<void> {
    if (queueBusy || processBusy || queueReading || queueDisposed) return;
    queueReading = true;
    const revision = queueRevision;
    try {
      const paused = await readQueueState(
        await fetch(resolve('/api/jobs/queue'), { cache: 'no-store' }),
      );
      if (!queueDisposed && revision === queueRevision) queuePaused = paused;
    } catch {
      if (!queueDisposed && revision === queueRevision) queuePaused = null;
    } finally {
      queueReading = false;
    }
  }

  async function toggleQueue(): Promise<void> {
    if (queueBusy || processBusy || processState?.allHeld || queuePaused === null) return;
    const target = !queuePaused;
    queueBusy = true;
    queueRevision++;
    try {
      const paused = await readQueueState(
        await fetch(resolve('/api/jobs/queue'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: target }),
        }),
      );
      if (!queueDisposed) {
        queuePaused = paused;
        toastStore.success(
          paused ? 'Queue paused' : 'Queue resumed',
          paused ? 'Running jobs will finish normally.' : 'Waiting jobs can start again.',
        );
      }
    } catch (error) {
      if (!queueDisposed) {
        queuePaused = null;
        toastStore.error(
          'Queue control failed',
          error instanceof Error ? error.message : 'Unknown error',
        );
      }
    } finally {
      queueBusy = false;
      if (queuePaused === null) void refreshQueueState();
    }
  }

  let showDeleteConfirm = $state(false);
  let retryingFailedJobs = $state(false);
  let deleteAction = $state<'single' | 'all' | 'selected'>('all');
  let jobToDelete = $state<string | null>(null);
  let sortNewestFirst = $state(true);
  let sortBy = $state<'time' | 'downloads'>('time');
  const selectedJobs = new SvelteSet<string>();
  const activeFilters = new SvelteSet<string>(['all']);

  // Filtering and sorting happen server-side; this is simply the currently
  // loaded page of rows for the active filter/sort.
  const jobs = $derived(jobStore.listJobs);

  function toggleFilter(filterType: string) {
    if (filterType === 'all') {
      activeFilters.clear();
      activeFilters.add('all');
    } else {
      activeFilters.delete('all');

      if (activeFilters.has(filterType)) {
        activeFilters.delete(filterType);
        if (activeFilters.size === 0) {
          activeFilters.add('all');
        }
      } else {
        activeFilters.add(filterType);
      }
    }
    selectedJobs.clear();

    const statuses = activeFilters.has('all')
      ? undefined
      : (Array.from(activeFilters) as JobStatus[]);
    jobStore.setStatusFilter(statuses);
  }

  const selectedCount = $derived(selectedJobs.size);
  const hasSelection = $derived(selectedCount > 0);
  const allSelected = $derived(selectedCount === jobs.length && jobs.length > 0);

  const jobsHeaderLabel = $derived.by(() => {
    const total = jobStore.jobCount;
    const matching = jobStore.listTotal;
    if (activeFilters.has('all') || activeFilters.size === 0) {
      return `${total} ${total === 1 ? 'job' : 'jobs'}`;
    }
    return `${matching} of ${total}`;
  });

  function getStatusTooltip(job: JobListItem): string {
    switch (job.status) {
      case 'waiting':
        return 'Job is waiting for queue capacity...';
      case 'running':
        return isPausedJob(job)
          ? 'Download process is suspended; it still occupies a queue slot.'
          : 'Job is currently downloading...';
      case 'success':
        return `Completed successfully with ${job.downloadCount} file(s) downloaded${job.skipCount > 0 ? ` and ${job.skipCount} file(s) skipped` : ''}`;
      case 'no_action':
        return `Completed with no new downloads${job.skipCount > 0 ? ` (${job.skipCount} file(s) already exist)` : ''}`;
      case 'error':
        return `Failed with exit code ${job.exitCode ?? 'unknown'}`;
      default:
        return 'Status unknown';
    }
  }

  function showTooltip(event: MouseEvent, text: string) {
    tooltip.text = text;
    tooltip.x = event.clientX;
    tooltip.y = event.clientY;
    tooltip.visible = true;
  }

  function hideTooltip() {
    tooltip.visible = false;
  }

  function formatDuration(startTime: number, endTime?: number): string {
    const end = endTime ?? Date.now();
    const duration = Math.floor((end - startTime) / 1000);
    const hours = Math.floor(duration / 3600);
    const minutes = Math.floor((duration % 3600) / 60);
    const seconds = duration % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    } else {
      return `${seconds}s`;
    }
  }

  function handleJobClick(job: JobListItem) {
    jobStore.showJob(job.id);
  }

  function deleteAllJobs(event: MouseEvent) {
    event.stopPropagation();
    deleteAction = 'all';
    jobToDelete = null;
    showDeleteConfirm = true;
  }

  async function retryAllFailedJobs(event: MouseEvent) {
    event.stopPropagation();
    if (retryingFailedJobs) {
      return;
    }
    retryingFailedJobs = true;
    const result = await jobStore.retryAllFailedJobs();
    retryingFailedJobs = false;

    if (!result.success) {
      toastStore.error('Retry failed', result.error);
    } else if (result.failed > 0) {
      toastStore.warning(
        'Some jobs were not retried',
        `${result.accepted} of ${result.total} failed job(s) were queued again.`,
      );
    } else {
      toastStore.success('Retrying failed jobs', `${result.accepted} job(s) queued again.`);
    }
  }

  function deleteSelectedJobs(event: MouseEvent) {
    event.stopPropagation();
    deleteAction = 'selected';
    jobToDelete = null;
    showDeleteConfirm = true;
  }

  function toggleSort() {
    sortNewestFirst = !sortNewestFirst;
    jobStore.setSort(sortBy, sortNewestFirst ? 'desc' : 'asc');
  }

  function setSortBy(newSortBy: 'time' | 'downloads') {
    sortBy = newSortBy;
    jobStore.setSort(sortBy, sortNewestFirst ? 'desc' : 'asc');
  }

  function toggleJobSelection(jobId: string) {
    if (selectedJobs.has(jobId)) {
      selectedJobs.delete(jobId);
    } else {
      selectedJobs.add(jobId);
    }
  }

  function toggleSelectAll() {
    selectedJobs.clear();
    if (!allSelected) {
      for (const job of jobs) {
        selectedJobs.add(job.id);
      }
    }
  }

  function deleteJob(event: MouseEvent, jobId: string) {
    event.stopPropagation();
    deleteAction = 'single';
    jobToDelete = jobId;
    showDeleteConfirm = true;
  }

  function confirmDelete() {
    if (deleteAction === 'single' && jobToDelete) {
      jobStore.deleteJob(jobToDelete);
    } else if (deleteAction === 'all') {
      jobStore.deleteAllJobs();
    } else if (deleteAction === 'selected') {
      jobStore.deleteJobsBulk(Array.from(selectedJobs));
      selectedJobs.clear();
    }
    showDeleteConfirm = false;
    jobToDelete = null;
  }

  function cancelDelete() {
    showDeleteConfirm = false;
    jobToDelete = null;
  }

  // Seed the store with the server-rendered first page, then let it fetch
  // the summary and reconnect to any running jobs.
  onMount(() => {
    jobStore.initializeWithJobs(initialJobs, initialTotal);
    queueDisposed = false;
    void refreshQueueState();
    void refreshProcessState();
    const timer = setInterval(() => {
      void refreshQueueState();
      void refreshProcessState();
    }, 5000);
    return () => {
      queueDisposed = true;
      clearInterval(timer);
    };
  });
</script>

<div class="data-list">
  <!-- Header -->
  <div class="data-list-header">
    <div class="mb-3 flex items-center justify-between">
      <h2>
        {jobsHeaderLabel}
        {#if hasSelection}
          <span class="text-sm text-muted-foreground">
            ({selectedCount} selected)
          </span>
        {/if}
      </h2>
    </div>

    <!-- Global queue controls -->
    <div
      class="bg-surface-elevated border-strong mb-4 flex flex-wrap items-center justify-between gap-3 rounded-surface border px-3 py-2"
    >
      <div aria-live="polite">
        <div class="flex items-center gap-2 font-medium text-foreground">
          <span
            class={`h-2 w-2 rounded-full ${queuePaused === null ? 'bg-muted-foreground' : queuePaused ? 'bg-warning' : 'bg-success'}`}
          ></span>
          {queuePaused === null
            ? 'Queue status unavailable'
            : queuePaused
              ? 'Queue paused'
              : 'Queue active'}
        </div>
        <p class="text-xs text-muted-foreground">
          {processState?.allHeld
            ? 'Global hold: use Resume All to release it.'
            : queuePaused === true
              ? 'Running jobs will finish. Waiting jobs will not start.'
              : queuePaused === false
                ? 'Downloads start when queue capacity allows.'
                : 'Checking server queue status...'}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#if processState?.supported}
          <span
            class="text-xs text-warning"
            aria-live="polite"
          >
            {processState.pausedIds.length} paused
            {#if processState.pendingIds.length}
              | {processState.pendingIds.length} starting{/if}
            {#if processState.unpausedIds.length}
              | {processState.unpausedIds.length} not suspended{/if}
          </span>
          <Button
            variant="outline-primary"
            size="sm"
            onclick={() => changeProcesses(true)}
            disabled={processBusy || queueBusy}
          >
            Pause All
          </Button>
          <Button
            variant="outline-primary"
            size="sm"
            onclick={() => changeProcesses(false)}
            disabled={processBusy || queueBusy}
          >
            Resume All
          </Button>
        {:else if processState && !processState.supported}
          <span class="text-xs text-muted-foreground">Active suspension requires Linux</span>
        {/if}
        <Button
          variant="outline-primary"
          size="sm"
          onclick={toggleQueue}
          disabled={queueBusy ||
            processBusy ||
            Boolean(processState?.allHeld) ||
            queuePaused === null}
        >
          {queueBusy ? 'Updating...' : queuePaused ? 'Resume Queue' : 'Pause Queue'}
        </Button>
      </div>
    </div>

    <!-- Statistics -->
    <div class="mb-4 grid grid-cols-3 gap-3 lg:grid-cols-7">
      <!-- waiting card -->
      <button
        onclick={() => toggleFilter('waiting')}
        class={`cursor-pointer rounded-surface border px-3 py-1.5 text-foreground ${
          activeFilters.has('waiting')
            ? 'border-warning bg-warning/10'
            : 'bg-surface-elevated border-strong hover:border-warning hover:bg-warning-hover/10'
        }`}
      >
        <div class="flex items-center justify-center gap-2">
          <div class="h-2 w-2 rounded-full bg-warning"></div>
          <span class="text-base font-medium text-accent-foreground">Waiting</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.waitingJobCount}
        </div>
      </button>

      <!-- running card -->
      <button
        onclick={() => toggleFilter('running')}
        class={`cursor-pointer rounded-surface border px-3 py-1.5 text-foreground ${
          activeFilters.has('running')
            ? 'border-info bg-info/10'
            : 'bg-surface-elevated border-strong hover:border-info hover:bg-info-hover/10'
        }`}
      >
        <div class="flex items-center justify-center gap-2">
          <div class="h-2 w-2 rounded-full bg-info"></div>
          <span class="text-base font-medium text-accent-foreground">Running</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.runningJobCount}
        </div>
      </button>

      <!-- success card -->
      <button
        onclick={() => toggleFilter('success')}
        class={`cursor-pointer rounded-surface border px-3 py-1.5 text-foreground ${
          activeFilters.has('success')
            ? 'border-success bg-success/10'
            : 'bg-surface-elevated border-strong hover:border-success hover:bg-success-hover/10'
        }`}
      >
        <div class="flex items-center justify-center gap-2">
          <div class="h-2 w-2 rounded-full bg-success"></div>
          <span class="text-base font-medium text-accent-foreground">Success</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.successJobCount}
        </div>
      </button>

      <!-- skips card -->
      <button
        onclick={() => toggleFilter('no_action')}
        class={`cursor-pointer rounded-surface border px-3 py-1.5 text-foreground ${
          activeFilters.has('no_action')
            ? 'border-warning bg-warning/10'
            : 'bg-surface-elevated border-strong hover:border-warning hover:bg-warning-hover/10'
        }`}
      >
        <div class="flex items-center justify-center gap-2">
          <div class="h-2 w-2 rounded-full bg-warning"></div>
          <span class="text-base font-medium text-accent-foreground">Skipped</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.noActionJobCount}
        </div>
      </button>

      <!-- error card -->
      <button
        onclick={() => toggleFilter('error')}
        class={`cursor-pointer rounded-surface border px-3 py-1.5 text-foreground ${
          activeFilters.has('error')
            ? 'border-error bg-error/10'
            : 'bg-surface-elevated border-strong hover:border-error hover:bg-error-hover/10'
        }`}
      >
        <div class="flex items-center justify-center gap-2">
          <div class="h-2 w-2 rounded-full bg-error"></div>
          <span class="text-base font-medium text-accent-foreground">Errors</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.errorJobCount}
        </div>
      </button>

      <!-- totalDownloads card -->
      <div class="data-list-stats">
        <div class="flex items-center justify-center gap-2">
          <Icon
            iconName="download-arrow"
            size={18}
            class="-mx-1 align-middle text-success"
          />
          <span class="text-base font-medium text-accent-foreground">Downloads</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.totalDownloads}
        </div>
      </div>

      <!-- totalSkips card -->
      <div class="data-list-stats">
        <div class="flex items-center justify-center gap-2">
          <Icon
            iconName="no-circle"
            size={16}
            class="align-middle text-warning"
          />
          <span class="text-base font-medium text-accent-foreground">Skipped</span>
        </div>
        <div class="mt-1 flex justify-center text-xl font-semibold text-primary">
          {jobStore.totalSkips}
        </div>
      </div>
    </div>

    <!-- Controls -->
    <div class="data-list-controls">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="outline-primary"
            size="sm"
            onclick={toggleSelectAll}
          >
            {allSelected ? 'Deselect All' : 'Select All'}
          </Button>

          {#if hasSelection}
            <Button
              name="Delete Selected Jobs"
              onclick={deleteSelectedJobs}
              aria-label="Delete Selected Jobs"
              variant="outline-danger"
              size="sm"
            >
              Delete Selected
            </Button>
          {/if}
        </div>

        <div class="flex items-center gap-3">
          <Tooltip content={`Sort ${sortNewestFirst ? 'oldest' : 'newest'} first`}>
            <Button
              onclick={toggleSort}
              aria-label={`Sort ${sortNewestFirst ? 'oldest' : 'newest'} first`}
              disabled={jobs.length === 0}
              variant="outline-primary"
              size="sm"
              title=""
            >
              <Icon
                iconName="sort"
                size={20}
                class={`${sortNewestFirst ? '' : 'rotate-180'}`}
              />
            </Button>
          </Tooltip>
          <Tooltip content={`Sort by date, ${sortNewestFirst ? 'newest' : 'oldest'} first`}>
            <Button
              onclick={() => setSortBy('time')}
              aria-label={`Sort by date, ${sortNewestFirst ? 'newest' : 'oldest'} first`}
              disabled={jobs.length === 0}
              variant={`${sortBy === 'time' ? 'primary' : 'outline-primary'}`}
              size="sm"
              title=""
            >
              <Icon
                iconName="date"
                class="h-5 w-5"
              />
            </Button>
          </Tooltip>
          <Tooltip content={`Sort by downloads, ${sortNewestFirst ? 'most' : 'fewest'} first`}>
            <Button
              onclick={() => setSortBy('downloads')}
              aria-label={`Sort by downloads, ${sortNewestFirst ? 'most' : 'fewest'} first`}
              disabled={jobs.length === 0}
              variant={`${sortBy === 'downloads' ? 'primary' : 'outline-primary'}`}
              size="sm"
              title=""
            >
              <Icon
                iconName="download-arrow"
                class="h-5 w-5"
              />
            </Button>
          </Tooltip>
        </div>

        <div class="flex items-center gap-2 sm:ml-auto">
          {#if jobStore.summary.retryableFailedCount > 0}
            <Button
              name="Retry All Failed Jobs"
              onclick={retryAllFailedJobs}
              aria-label="Retry All Failed Jobs"
              variant="outline-primary"
              size="sm"
              disabled={retryingFailedJobs}
            >
              {retryingFailedJobs ? 'Retrying...' : 'Retry All Failed'}
            </Button>
          {/if}
          <Button
            name="Delete All Jobs"
            onclick={deleteAllJobs}
            aria-label="Delete All Jobs"
            variant="outline-danger"
            size="sm"
          >
            Delete All
          </Button>
        </div>
      </div>
    </div>
  </div>

  <!-- Job list -->
  <div class="mt-2 overflow-y-auto">
    {#if jobs.length === 0}
      <div class="p-8 text-center text-foreground">No jobs to display</div>
    {:else}
      {#each jobs as job (job.id)}
        <div class="data-list-item mt-2 flex items-center justify-between">
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <Toggle
              checked={selectedJobs.has(job.id)}
              onchange={() => toggleJobSelection(job.id)}
              variant="primary"
              size="default"
            />
            <button
              onclick={() => handleJobClick(job)}
              class="flex min-w-0 flex-1 cursor-pointer flex-col text-left"
              aria-label={`View details for job ${job.url}`}
            >
              <div class="flex-grow">
                <div class="mb-1 flex items-center gap-2">
                  <!-- status circle -->
                  <div
                    class={`h-3 w-3 cursor-help rounded-full transition-transform hover:scale-125 ${isPausedJob(job) ? 'bg-warning' : getStatusColor(job.status, { emphasized: true })}`}
                    onmouseenter={(e) => showTooltip(e, getStatusTooltip(job))}
                    onmouseleave={hideTooltip}
                    role="tooltip"
                    aria-label={getStatusTooltip(job)}
                  ></div>
                  <!-- Job status text -->
                  <span class="text-sm font-medium text-primary">
                    {#if isPausedJob(job)}
                      <span class="text-warning">Paused</span>
                    {:else if getStatusText(job.status) === 'Skips'}
                      <span class="text-warning"> Skipped </span>
                    {:else}
                      <span
                        class:text-foreground={getStatusText(job.status) === 'Running'}
                        class:text-warning={getStatusText(job.status) === 'Waiting'}
                        class:text-success={getStatusText(job.status) === 'Success'}
                        class:text-error={getStatusText(job.status) === 'Error'}
                      >
                        {getStatusText(job.status)}
                      </span>
                    {/if}
                  </span>

                  <!-- Show download/skip counts for completed jobs -->
                  {#if job.status === 'success' || job.status === 'no_action'}
                    <span class="text-xs">
                      {#if job.downloadCount > 0}
                        <span class="text-success">
                          <Icon
                            iconName="download-arrow"
                            size={18}
                            class="inline -translate-y-px"
                          />{job.downloadCount}
                        </span>
                      {/if}
                      {#if job.skipCount > 0}
                        <span class="text-warning">
                          <Icon
                            iconName="no-circle"
                            size={14}
                            class="inline -translate-y-px"
                          />{job.skipCount}
                        </span>
                      {/if}
                    </span>
                  {/if}

                  <span class="text-xs text-muted-foreground">
                    {formatDuration(job.startTime, job.endTime)}
                  </span>

                  {#if job.retriedByJobId}
                    <span class="text-xs text-muted-foreground">Retried</span>
                  {:else if job.retryOfJobId}
                    <span class="text-xs text-muted-foreground">Retry</span>
                  {/if}
                </div>
                <p class="truncate text-sm text-foreground">
                  {job.url}
                </p>
              </div>

              <span class="mt-2 text-xs text-muted-foreground">
                {job.status === 'waiting' ? 'Queued' : 'Started'}: {new Date(
                  job.startTime,
                ).toLocaleString()}
                {#if job.endTime}
                  | Ended: {new Date(job.endTime).toLocaleString()}
                {/if}
              </span>
            </button>
          </div>
          {#if job.origin}
            <div class="flex flex-shrink-0 items-center gap-1.5">
              <Chip
                label="Scheduled"
                variant="outline-info"
                size="sm"
              />
              {#if job.origin.scheduleId !== null}
                <a
                  href={resolve('/schedules')}
                  class="max-w-32 truncate text-xs text-primary hover:underline"
                >
                  {job.origin.scheduleName}
                </a>
              {:else}
                <span class="max-w-32 truncate text-xs text-muted-foreground">
                  {job.origin.scheduleName}
                </span>
              {/if}
            </div>
          {/if}
          {#if job.status === 'running' && processState?.supported}
            <Button
              variant="outline-primary"
              size="sm"
              onclick={() => changeProcesses(!isPausedJob(job), job.id)}
              disabled={processBusy ||
                queueBusy ||
                !processState.controllableIds.includes(job.id) ||
                (isPausedJob(job) && processState.allHeld)}
            >
              {isPausedJob(job) ? 'Resume' : 'Pause'}
            </Button>
          {/if}
          <button
            onclick={(e) => deleteJob(e, job.id)}
            class="ml-4 cursor-pointer rounded-control p-1 text-error transition-colors hover:bg-error/50 hover:text-foreground"
            title="Delete job"
            aria-label={`Delete job ${job.url}`}
          >
            <Icon
              iconName="delete"
              size={20}
            />
          </button>
        </div>
      {/each}
    {/if}
  </div>

  <!-- Pagination -->
  {#if jobs.length > 0}
    <div class="mt-4 flex flex-col items-center gap-2 pb-2">
      <span class="text-xs text-muted-foreground">
        Showing {jobs.length} of {jobStore.listTotal}
      </span>
      {#if jobStore.hasMoreListJobs}
        <Button
          variant="outline-primary"
          size="sm"
          onclick={() => jobStore.loadMore()}
          loading={jobStore.listLoadingMore}
        >
          Load more
        </Button>
      {/if}
    </div>
  {/if}
</div>

<!-- Tooltip -->
{#if tooltip.visible}
  <div
    class="pointer-events-none fixed z-50 rounded-overlay bg-surface-elevated px-2 py-1 text-xs whitespace-nowrap text-foreground shadow-floating border-strong"
    style:left="{tooltip.x + 10}px"
    style:top="{tooltip.y - 30}px"
    transition:fade={{ duration: 150 }}
  >
    {tooltip.text}
  </div>
{/if}

<ConfirmModal
  show={showDeleteConfirm}
  title={deleteAction === 'all'
    ? 'Delete all jobs?'
    : deleteAction === 'selected'
      ? 'Delete selected jobs?'
      : 'Delete job?'}
  confirmText={deleteAction === 'all'
    ? 'Delete all jobs'
    : deleteAction === 'selected'
      ? `Delete ${selectedCount} jobs`
      : 'Delete job'}
  cancelText="Cancel"
  confirmVariant="outline-danger"
  onConfirm={confirmDelete}
  onCancel={cancelDelete}
>
  {#if deleteAction === 'selected'}
    <p class="mb-4 text-muted-foreground">
      This will permanently delete
      <span class="text-xl font-bold text-error">{selectedCount}</span>
      selected jobs.
    </p>
    <Info variant="error">This is a destructive action that cannot be reversed.</Info>
  {:else}
    <p class="mb-4 text-muted-foreground">This will permanently delete the job.</p>
    <Info variant="error">This action cannot be reversed.</Info>
  {/if}
</ConfirmModal>
