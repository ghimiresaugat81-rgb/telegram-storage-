export async function readFile(_path: string): Promise<Uint8Array> {
  return new Uint8Array();
}

export async function writeFile(_path: string, _data: Uint8Array): Promise<void> {}

export async function exists(_path: string): Promise<boolean> {
  return false;
}
