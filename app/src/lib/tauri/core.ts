import { fileRegistry } from './file-registry';

const API_BASE = '/api';

function toSnakeCase(str: string): string {
  return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
}

function convertKeysToSnakeCase(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[toSnakeCase(key)] = value;
  }
  return result;
}

export async function invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> {
  const snakeArgs = args ? convertKeysToSnakeCase(args) : {};

  switch (command) {
    case 'cmd_connect': {
      const r = await fetch(`${API_BASE}/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      const data = await r.json();
      if (!data.ok && data.error) throw new Error(data.error);
      return true as T;
    }
    case 'cmd_check_connection': {
      const r = await fetch(`${API_BASE}/check-connection`);
      const data = await r.json();
      return data.ok as T;
    }
    case 'cmd_auth_request_code': {
      const r = await fetch(`${API_BASE}/auth/code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'Failed to send code');
      }
      return 'code_sent' as T;
    }
    case 'cmd_auth_sign_in': {
      const r = await fetch(`${API_BASE}/auth/signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'Sign in failed');
      }
      return r.json() as T;
    }
    case 'cmd_auth_check_password': {
      const r = await fetch(`${API_BASE}/auth/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'Password check failed');
      }
      return r.json() as T;
    }
    case 'cmd_auth_qr_login': {
      const r = await fetch(`${API_BASE}/auth/qr-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'QR login failed');
      }
      const data = await r.json();
      return data.url as T;
    }
    case 'cmd_auth_qr_poll': {
      const r = await fetch(`${API_BASE}/auth/qr-poll`);
      return r.json() as T;
    }
    case 'cmd_logout': {
      await fetch(`${API_BASE}/logout`, { method: 'POST' });
      return true as T;
    }
    case 'cmd_get_files': {
      const folderId = snakeArgs.folder_id;
      const url = folderId != null
        ? `${API_BASE}/files?folderId=${folderId}`
        : `${API_BASE}/files`;
      const r = await fetch(url);
      return r.json() as T;
    }
    case 'cmd_upload_file': {
      const { path: filePath, folder_id: folderId, transfer_id: transferId } = snakeArgs as {
        path: string; folder_id?: number | null; transfer_id?: string;
      };
      const fileObj = fileRegistry.get(filePath);
      if (!fileObj) throw new Error('File not found in registry: ' + filePath);
      const formData = new FormData();
      formData.append('file', fileObj, fileObj.name);
      if (folderId != null) formData.append('folderId', String(folderId));
      if (transferId) formData.append('transferId', transferId);
      const r = await fetch(`${API_BASE}/upload`, { method: 'POST', body: formData });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'Upload failed');
      }
      return 'File uploaded successfully' as T;
    }
    case 'cmd_download_file': {
      const { message_id: messageId, folder_id: folderId, save_path: savePath } = snakeArgs as {
        message_id: number; folder_id?: number | null; save_path?: string; transfer_id?: string;
      };
      const rawName = savePath?.split('/').pop() || savePath?.split('\\').pop() || 'download';
      const filename = rawName.startsWith('__webbrowser__/') ? rawName.slice('__webbrowser__/'.length) : rawName;
      const url = `${API_BASE}/download?messageId=${messageId}${folderId != null ? `&folderId=${folderId}` : ''}&filename=${encodeURIComponent(filename)}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error('Download failed');
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return 'Download successful' as T;
    }
    case 'cmd_delete_file': {
      const r = await fetch(`${API_BASE}/delete-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      return r.json() as T;
    }
    case 'cmd_move_files': {
      const r = await fetch(`${API_BASE}/move-files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      return r.json() as T;
    }
    case 'cmd_create_folder': {
      const r = await fetch(`${API_BASE}/create-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      if (!r.ok) {
        const data = await r.json();
        throw new Error(data.error || 'Failed to create folder');
      }
      return r.json() as T;
    }
    case 'cmd_delete_folder': {
      const r = await fetch(`${API_BASE}/delete-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      return r.json() as T;
    }
    case 'cmd_scan_folders': {
      const r = await fetch(`${API_BASE}/scan-folders`);
      return r.json() as T;
    }
    case 'cmd_search_global': {
      const r = await fetch(`${API_BASE}/search?query=${encodeURIComponent(snakeArgs.query as string)}`);
      return r.json() as T;
    }
    case 'cmd_get_preview': {
      const { message_id: messageId, folder_id: folderId } = snakeArgs;
      const url = `${API_BASE}/preview?messageId=${messageId}${folderId != null ? `&folderId=${folderId}` : ''}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error('Preview failed');
      const blob = await r.blob();
      return new Promise<T>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as T);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    case 'cmd_get_thumbnail': {
      const { message_id: messageId, folder_id: folderId } = snakeArgs;
      const url = `${API_BASE}/thumbnail?messageId=${messageId}${folderId != null ? `&folderId=${folderId}` : ''}`;
      try {
        const r = await fetch(url);
        if (!r.ok || r.status === 204) return '' as T;
        const blob = await r.blob();
        return new Promise<T>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as T);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } catch {
        return '' as T;
      }
    }
    case 'cmd_get_bandwidth': {
      const r = await fetch(`${API_BASE}/bandwidth`);
      return r.json() as T;
    }
    case 'cmd_get_stream_info': {
      return { token: 'web', base_url: '' } as T;
    }
    case 'cmd_cancel_transfer': {
      await fetch(`${API_BASE}/cancel-transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snakeArgs),
      });
      return true as T;
    }
    case 'cmd_is_network_available': {
      const r = await fetch(`${API_BASE}/network-status`);
      const data = await r.json();
      return data.ok as T;
    }
    case 'cmd_clean_cache': {
      return undefined as T;
    }
    case 'cmd_log': {
      console.log('[LOG]', snakeArgs.message);
      return undefined as T;
    }
    default:
      console.warn('Unknown command:', command);
      return undefined as T;
  }
}

export function convertFileSrc(path: string): string {
  return path;
}
