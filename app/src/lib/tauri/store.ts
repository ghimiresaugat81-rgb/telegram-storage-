class WebStore {
  private prefix: string;

  constructor(filename: string) {
    this.prefix = `tdrive:${filename}:`;
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = localStorage.getItem(this.prefix + key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    localStorage.setItem(this.prefix + key, JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    localStorage.removeItem(this.prefix + key);
  }

  async save(): Promise<void> {
  }
}

export async function load(filename: string): Promise<WebStore> {
  return new WebStore(filename);
}

export class Store extends WebStore {
  static async load(filename: string): Promise<WebStore> {
    return new WebStore(filename);
  }
}
