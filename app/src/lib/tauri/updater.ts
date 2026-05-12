export class Update {
  version: string;
  constructor(version: string) { this.version = version; }
  async downloadAndInstall(_cb?: (event: unknown) => void): Promise<void> {}
}

export async function check(): Promise<Update | null> {
  return null;
}
