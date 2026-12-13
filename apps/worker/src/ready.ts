/** Message printed when a worker process starts. BullMQ queues arrive in Phase 8. */
export function readyMessage(queues: readonly string[]): string {
  return queues.length === 0
    ? 'worker ready (no queues yet)'
    : `worker ready: ${queues.join(', ')}`;
}
