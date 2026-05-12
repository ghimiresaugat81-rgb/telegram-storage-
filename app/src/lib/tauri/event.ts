export type UnlistenFn = () => void;

const listeners = new Map<string, Set<(payload: unknown) => void>>();

let sseConnection: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

function connectSSE() {
  if (sseConnection && sseConnection.readyState !== EventSource.CLOSED) return;

  sseConnection = new EventSource('/api/events');

  sseConnection.addEventListener('connected', () => {
    console.log('[SSE] Connected to event stream');
  });

  sseConnection.addEventListener('upload-progress', (e: MessageEvent) => {
    dispatch('upload-progress', JSON.parse(e.data));
  });

  sseConnection.addEventListener('download-progress', (e: MessageEvent) => {
    dispatch('download-progress', JSON.parse(e.data));
  });

  sseConnection.onerror = () => {
    sseConnection?.close();
    sseConnection = null;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connectSSE, 3000);
  };
}

function dispatch(event: string, payload: unknown) {
  const handlers = listeners.get(event);
  if (handlers) {
    handlers.forEach(fn => fn({ payload }));
  }
}

export async function listen<T>(
  event: string,
  handler: (event: { payload: T }) => void
): Promise<UnlistenFn> {
  if (!listeners.has(event)) {
    listeners.set(event, new Set());
  }
  const fn = handler as (payload: unknown) => void;
  listeners.get(event)!.add(fn);

  connectSSE();

  return () => {
    listeners.get(event)?.delete(fn);
  };
}

export async function emit(event: string, payload?: unknown): Promise<void> {
  dispatch(event, payload);
}
