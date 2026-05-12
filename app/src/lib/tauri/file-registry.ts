export const fileRegistry = new Map<string, File>();

export function registerFile(key: string, file: File): void {
  fileRegistry.set(key, file);
}

export function getFile(key: string): File | undefined {
  return fileRegistry.get(key);
}

export function unregisterFile(key: string): void {
  fileRegistry.delete(key);
}
