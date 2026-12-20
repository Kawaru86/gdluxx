/* Custom gdluxx artwork completion tracking, GPL-2.0. */
export const MAX_PIXIV_COMPLETIONS = 15000;

export function isPixivPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) &&
      ['pixiv.net', 'www.pixiv.net'].includes(parsed.hostname) &&
      !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Only after-download events are emitted. Never infer completion from a
 * filename, a skipped file, a download attempt, or a job's exit status.
 */
export class PixivCompletionTracker {
  private remainder = '';
  private discardLine = false;
  private readonly partial = new Map<string, { count: number; pages: Set<number> }>();
  private readonly completed = new Set<string>();
  private readonly prefix: string;

  constructor(jobId: string) {
    this.prefix = 'GDLUXX_PIXIV_DONE_' + jobId + '|';
  }

  get args(): string[] {
    return ['--Print', 'after:' + this.prefix + '{category}|{id}|{num}|{page_count}|{type}'];
  }

  accept(chunk: string): string[] {
    // PTY chunks do not necessarily end on line boundaries. Reject long
    // lines, even when the next chunk happens to begin with a marker.
    const result: string[] = [];
    for (const part of chunk.split(/([\r\n])/)) {
      if (part === '\r' || part === '\n') {
        if (!this.discardLine) {
          const id = this.acceptLine(this.remainder);
          if (id) result.push(id);
        }
        this.remainder = '';
        this.discardLine = false;
      } else if (!this.discardLine) {
        this.remainder += part;
        if (this.remainder.length > 4096) {
          this.remainder = '';
          this.discardLine = true;
        }
      }
    }
    return result;
  }

  private acceptLine(line: string): string | undefined {
    // eslint-disable-next-line no-control-regex
    const clean = line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').trim();
    if (!clean.startsWith(this.prefix)) return;
    const data = /^pixiv\|([1-9]\d{0,15})\|(\d{1,4})\|(\d{1,4})\|(illust|manga)$/
      .exec(clean.slice(this.prefix.length));
    if (!data) return; // Ugoira conversion needs separate verification.
    const [, id, indexText, countText] = data;
    const index = Number(indexText);
    const count = Number(countText);
    if (count < 1 || count > 1000 || index >= count || this.completed.has(id)) return;
    if (this.completed.size >= MAX_PIXIV_COMPLETIONS) return;
    let work = this.partial.get(id);
    if (!work) {
      if (this.partial.size >= 512) return;
      work = { count, pages: new Set() };
      this.partial.set(id, work);
    }
    if (work.count !== count) {
      // Conflicting metadata: never report this artwork complete.
      work.count = -1;
      return;
    }
    work.pages.add(index);
    if (work.pages.size !== count) return;
    this.partial.delete(id);
    this.completed.add(id);
    return id;
  }
}
