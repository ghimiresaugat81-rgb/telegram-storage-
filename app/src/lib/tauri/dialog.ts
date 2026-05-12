import { registerFile } from './file-registry';

export interface OpenDialogOptions {
  multiple?: boolean;
  directory?: boolean;
  title?: string;
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface SaveDialogOptions {
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export async function open(options: OpenDialogOptions = {}): Promise<string | string[] | null> {
  return new Promise((resolve) => {
    if (options.directory) {
      resolve(null);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options.multiple ?? false;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    document.body.appendChild(input);

    let resolved = false;

    const cleanup = () => {
      if (!resolved) {
        resolved = true;
        setTimeout(() => input.remove(), 100);
      }
    };

    input.addEventListener('change', () => {
      const files = input.files;
      if (!files || files.length === 0) {
        resolve(null);
        cleanup();
        return;
      }
      const paths: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const key = `__webfile__${Date.now()}_${i}_${file.name}`;
        registerFile(key, file);
        paths.push(key);
      }
      cleanup();
      if (options.multiple) {
        resolve(paths);
      } else {
        resolve(paths[0]);
      }
    });

    window.addEventListener('focus', () => {
      setTimeout(() => {
        if (!resolved && (!input.files || input.files.length === 0)) {
          resolved = true;
          resolve(null);
          input.remove();
        }
      }, 500);
    }, { once: true });

    input.click();
  });
}

export async function save(options: SaveDialogOptions = {}): Promise<string | null> {
  const defaultPath = options.defaultPath || 'download';
  const filename = defaultPath.split('/').pop() || defaultPath.split('\\').pop() || 'download';
  return `__webbrowser__/${filename}`;
}
