// Pub/sub kecil supaya modul tidak saling import. Modul cukup emit/on event.
export function createEventBus() {
  const handlers = new Map();

  function on(event, fn) {
    if (!handlers.has(event)) handlers.set(event, new Set());
    handlers.get(event).add(fn);
    return () => off(event, fn); // mengembalikan fungsi unsubscribe
  }

  function off(event, fn) {
    handlers.get(event)?.delete(fn);
  }

  function once(event, fn) {
    const unsub = on(event, (payload) => {
      unsub();
      fn(payload);
    });
    return unsub;
  }

  function emit(event, payload) {
    // salin dulu supaya aman kalau handler unsubscribe saat dipanggil
    for (const fn of [...(handlers.get(event) ?? [])]) fn(payload);
  }

  return { on, off, once, emit };
}

// Satu bus bersama untuk seluruh app.
export const bus = createEventBus();
