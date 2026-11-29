/**
 * ADR 0031: single-flight flush controller — never PATCH the same card
 * concurrently; a request arriving mid-flight schedules exactly one
 * re-flush; after finish() no further flushes run.
 */

export interface CardFlushController {
  /** Ask for a flush (coalesced while one is in flight). */
  request(): void;
  /** Final flush; resolves when the last PATCH settled. */
  finish(): Promise<void>;
}

export function createCardFlushController(doFlush: () => Promise<void>): CardFlushController {
  let inflight: Promise<void> | null = null;
  let needsReflush = false;
  let closing = false;
  let finished = false;

  async function runSafeFlush(): Promise<void> {
    try {
      await doFlush();
    } catch (err) {
      console.error(
        `[card-flush] flush failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async function drain(): Promise<void> {
    // ponytail: single-slot queue; a burst during a PATCH collapses into
    // one trailing flush, not a queue of stale renders.
    while (needsReflush && !finished) {
      needsReflush = false;
      await runSafeFlush();
    }
  }

  function kick(): void {
    inflight = (async () => {
      try {
        await runSafeFlush();
        await drain();
      } finally {
        inflight = null;
      }
    })();
  }

  return {
    request(): void {
      if (finished || closing) return;
      if (inflight) {
        needsReflush = true;
        return;
      }
      kick();
    },
    async finish(): Promise<void> {
      // Stop accepting new requests immediately so nothing starts a concurrent
      // flush while we drain the in-flight + trailing write before seal().
      closing = true;
      while (inflight || needsReflush) {
        if (inflight) {
          await inflight;
        } else if (needsReflush) {
          needsReflush = false;
          kick();
          if (inflight) await inflight;
        }
      }
      finished = true;
    },
  };
}
