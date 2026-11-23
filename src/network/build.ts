/**
 * Признак сетевой сборки. В обычной сборке Vite подставляет undefined,
 * поэтому сетевой UI и клиент не попадают в основной чанк.
 */
const env = (
  import.meta as ImportMeta & { env?: Record<string, string | undefined> }
).env;

export const IS_NETWORK_BUILD = env?.VITE_NETWORK === '1';
