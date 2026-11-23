/**
 * Viewport queue (SPEC §2 / AGENTS constraint 4).
 *
 * Only elements near the viewport are processed. `IntersectionObserver` gates
 * candidates, `MutationObserver` reports newly added nodes, and at most
 * `maxConcurrent` (2) tasks run at once. A keyed deduplication set prevents
 * rescanning the same text hash or image URL in one session.
 */

export const MAX_CONCURRENT_TASKS = 2;

export type ViewportTask = () => void | Promise<void>;

export type ViewportQueueOptions = {
  /** Default 2 (AGENTS constraint 4). */
  maxConcurrent?: number;
  /** Default '200px 0px'. */
  rootMargin?: string;
  /** Root observed for added nodes; omit to disable the mutation observer. */
  mutationRoot?: Node;
  onAddedNodes?: (added: HTMLElement[]) => void;
};

type Entry = {
  element: HTMLElement;
  key: string;
  task: ViewportTask;
};

export class ViewportQueue {
  private readonly maxConcurrent: number;
  private readonly pending: Entry[] = [];
  private readonly queued = new Map<HTMLElement, Entry>();
  private readonly handled = new Set<string>();
  private readonly intersection: IntersectionObserver | null;
  private readonly mutation: MutationObserver | null;
  private running = 0;
  private stopped = false;

  constructor(private readonly options: ViewportQueueOptions = {}) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? MAX_CONCURRENT_TASKS);

    if (typeof IntersectionObserver === 'undefined') {
      this.intersection = null;
    } else {
      this.intersection = new IntersectionObserver(
        (entries) => this.handleIntersections(entries),
        { rootMargin: options.rootMargin ?? '200px 0px' },
      );
    }

    const mutationRoot = options.mutationRoot;
    if (typeof MutationObserver === 'undefined' || !mutationRoot) {
      this.mutation = null;
    } else {
      this.mutation = new MutationObserver((records) => this.handleMutations(records));
      this.mutation.observe(mutationRoot, { childList: true, subtree: true });
    }
  }

  /**
   * Register a candidate. Returns `false` when the key was already handled or
   * the element is already queued.
   */
  enqueue(key: string, element: HTMLElement, task: ViewportTask): boolean {
    if (this.stopped || this.handled.has(key) || this.queued.has(element)) return false;

    const entry: Entry = { element, key, task };
    this.queued.set(element, entry);

    if (this.intersection) {
      this.intersection.observe(element);
    } else {
      this.pending.push(entry);
      this.pump();
    }

    return true;
  }

  isHandled(key: string): boolean {
    return this.handled.has(key);
  }

  /** Mark a key as seen without enqueueing it (cache hits, whitelisted items). */
  markHandled(key: string): void {
    this.handled.add(key);
  }

  get pendingCount(): number {
    return this.pending.length + this.running;
  }

  stop(): void {
    this.stopped = true;
    this.intersection?.disconnect();
    this.mutation?.disconnect();
  }

  destroy(): void {
    this.stop();
    this.pending.length = 0;
    this.queued.clear();
    this.handled.clear();
  }

  private handleIntersections(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;

      const element = entry.target as HTMLElement;
      const queued = this.queued.get(element);
      if (!queued) continue;

      this.intersection?.unobserve(element);
      this.queued.delete(element);

      if (this.handled.has(queued.key)) continue;
      this.pending.push(queued);
    }

    this.pump();
  }

  private handleMutations(records: MutationRecord[]): void {
    const onAddedNodes = this.options.onAddedNodes;
    if (!onAddedNodes) return;

    const added: HTMLElement[] = [];
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement) added.push(node);
      }
    }

    if (added.length > 0) onAddedNodes(added);
  }

  private pump(): void {
    while (!this.stopped && this.running < this.maxConcurrent && this.pending.length > 0) {
      const entry = this.pending.shift();
      if (!entry) break;
      if (this.handled.has(entry.key)) continue;

      this.handled.add(entry.key);
      this.running += 1;

      void Promise.resolve()
        .then(entry.task)
        .catch((error: unknown) => {
          console.error('[SlopShield] queued task failed', error);
        })
        .finally(() => {
          this.running -= 1;
          this.pump();
        });
    }
  }
}
