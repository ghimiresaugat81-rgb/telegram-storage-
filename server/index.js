const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');

const app = express();
const PORT = 3001;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

const upload = multer({ dest: path.join(__dirname, 'uploads') });

const STATE_FILE = path.join(__dirname, '.state.json');

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch {}
  return { apiId: null, apiHash: null, sessionStr: '' };
}

function saveState(state) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error('Failed to save state:', e.message);
  }
}

const appState = {
  client: null,
  apiId: null,
  apiHash: null,
  phoneCodeHash: null,
  phone: null,
  sessionStr: '',
  bandwidth: { date: new Date().toISOString().split('T')[0], up_bytes: 0, down_bytes: 0 },
  cancelledTransfers: new Set(),
  sseClients: [],
};

const persisted = loadState();
appState.apiId = persisted.apiId;
appState.apiHash = persisted.apiHash;
appState.sessionStr = persisted.sessionStr || '';

function emitSSE(eventName, data) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  appState.sseClients = appState.sseClients.filter(res => {
    try { res.write(msg); return true; } catch { return false; }
  });
}

async function getOrCreateClient(apiId, apiHash) {
  if (appState.client && appState.client.connected) return appState.client;
  const id = parseInt(apiId);
  const hash = apiHash || appState.apiHash;
  if (!id || !hash) throw new Error('API ID and API Hash are required');
  const session = new StringSession(appState.sessionStr || '');
  const client = new TelegramClient(session, id, hash, {
    connectionRetries: 3,
    useWSS: false,
  });
  await client.connect();
  appState.client = client;
  appState.apiId = id;
  appState.apiHash = hash;
  appState.sessionStr = session.save();
  saveState({ apiId: id, apiHash: hash, sessionStr: appState.sessionStr });
  return client;
}

async function resolvePeer(client, folderId) {
  if (!folderId || folderId === 'null' || folderId === 'home') {
    const me = await client.getMe();
    return me;
  }
  const id = typeof folderId === 'string' ? parseInt(folderId) : folderId;
  return await client.getInputEntity(id);
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write('event: connected\ndata: {}\n\n');
  appState.sseClients.push(res);
  req.on('close', () => {
    appState.sseClients = appState.sseClients.filter(c => c !== res);
  });
});

app.post('/api/connect', async (req, res) => {
  try {
    const { apiId } = req.body;
    const storedHash = appState.apiHash;
    if (!storedHash) {
      return res.json({ ok: true, connected: false });
    }
    await getOrCreateClient(apiId, storedHash);
    const sessionStr = appState.client.session.save();
    appState.sessionStr = sessionStr;
    saveState({ apiId: appState.apiId, apiHash: appState.apiHash, sessionStr });
    res.json({ ok: true });
  } catch (e) {
    console.error('connect error:', e.message);
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/check-connection', async (req, res) => {
  try {
    if (!appState.client) return res.json({ ok: false });
    const me = await appState.client.getMe();
    res.json({ ok: !!me });
  } catch {
    res.json({ ok: false });
  }
});

app.post('/api/auth/code', async (req, res) => {
  try {
    const { phone, apiId, apiHash } = req.body;
    appState.apiHash = apiHash;
    const client = await getOrCreateClient(apiId, apiHash);
    const result = await client.sendCode({ apiId: parseInt(apiId), apiHash }, phone);
    appState.phoneCodeHash = result.phoneCodeHash;
    appState.phone = phone;
    const sessionStr = client.session.save();
    appState.sessionStr = sessionStr;
    saveState({ apiId: parseInt(apiId), apiHash, sessionStr });
    res.json({ ok: true });
  } catch (e) {
    console.error('sendCode error:', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/auth/signin', async (req, res) => {
  try {
    const { code } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    try {
      await client.invoke(new Api.auth.SignIn({
        phoneNumber: appState.phone,
        phoneCodeHash: appState.phoneCodeHash,
        phoneCode: code,
      }));
      const sessionStr = client.session.save();
      appState.sessionStr = sessionStr;
      saveState({ apiId: appState.apiId, apiHash: appState.apiHash, sessionStr });
      res.json({ success: true, next_step: 'dashboard' });
    } catch (e) {
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        res.json({ success: false, next_step: 'password' });
      } else {
        throw e;
      }
    }
  } catch (e) {
    console.error('signin error:', e.message);
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/auth/password', async (req, res) => {
  try {
    const { password } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const passwordInfo = await client.invoke(new Api.account.GetPassword());
    const { computeCheck } = require('telegram/Password');
    const srp = await computeCheck(passwordInfo, password);
    await client.invoke(new Api.auth.CheckPassword({ password: srp }));
    const sessionStr = client.session.save();
    appState.sessionStr = sessionStr;
    saveState({ apiId: appState.apiId, apiHash: appState.apiHash, sessionStr });
    res.json({ success: true, next_step: 'dashboard' });
  } catch (e) {
    console.error('password error:', e.message);
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/auth/qr-login', async (req, res) => {
  try {
    const { apiId, apiHash } = req.body;
    appState.apiHash = apiHash;
    const client = await getOrCreateClient(apiId, apiHash);
    const result = await client.invoke(new Api.auth.ExportLoginToken({
      apiId: parseInt(apiId),
      apiHash,
      exceptIds: [],
    }));
    if (result.className === 'auth.LoginToken') {
      const { Buffer } = require('buffer');
      const encoded = Buffer.from(result.token).toString('base64url');
      const url = `tg://login?token=${encoded}`;
      res.json({ url });
    } else if (result.className === 'auth.LoginTokenSuccess') {
      res.json({ url: '__authorized__' });
    } else {
      res.json({ url: '__authorized__' });
    }
  } catch (e) {
    console.error('qr-login error:', e.message);
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/auth/qr-poll', async (req, res) => {
  try {
    const client = appState.client;
    if (!client) return res.json({ success: false, next_step: 'waiting' });
    const authorized = await client.isUserAuthorized();
    if (authorized) {
      res.json({ success: true, next_step: 'dashboard' });
    } else {
      res.json({ success: false, next_step: 'waiting' });
    }
  } catch {
    res.json({ success: false, next_step: 'waiting' });
  }
});

app.post('/api/logout', async (req, res) => {
  try {
    if (appState.client) {
      try { await appState.client.invoke(new Api.auth.LogOut({})); } catch {}
      await appState.client.disconnect();
      appState.client = null;
    }
    appState.sessionStr = '';
    appState.apiId = null;
    appState.apiHash = null;
    appState.phoneCodeHash = null;
    appState.phone = null;
    saveState({ apiId: null, apiHash: null, sessionStr: '' });
    res.json({ ok: true });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/files', async (req, res) => {
  try {
    const { folderId } = req.query;
    const client = appState.client;
    if (!client) return res.json([]);
    const peer = await resolvePeer(client, folderId);
    const files = [];
    for await (const message of client.iterMessages(peer, { limit: 200 })) {
      if (message.media) {
        let name = 'Unknown', size = 0, mime_type = null, file_ext = null;
        if (message.media.document) {
          const doc = message.media.document;
          const attr = doc.attributes.find(a => a.className === 'DocumentAttributeFilename');
          name = attr ? attr.fileName : 'file';
          size = Number(doc.size);
          mime_type = doc.mimeType;
          file_ext = name.split('.').pop() || null;
        } else if (message.media.photo) {
          name = 'Photo.jpg';
          size = 0;
          mime_type = 'image/jpeg';
          file_ext = 'jpg';
        }
        files.push({
          id: message.id,
          folder_id: folderId ? parseInt(folderId) : null,
          name,
          size,
          mime_type,
          file_ext,
          created_at: new Date(message.date * 1000).toISOString(),
          icon_type: 'file',
        });
      }
    }
    res.json(files);
  } catch (e) {
    console.error('get files error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
  const transferId = req.body.transferId || '';
  const folderId = req.body.folderId || null;
  const tmpPath = req.file?.path;
  try {
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const peer = await resolvePeer(client, folderId);
    const fileBuffer = fs.readFileSync(tmpPath);
    const filename = req.file.originalname;
    const totalBytes = fileBuffer.length;
    emitSSE('upload-progress', { id: transferId, percent: 0, uploaded_bytes: 0, total_bytes: totalBytes, speed_bytes_per_sec: 0 });
    let lastEmit = Date.now();
    await client.sendFile(peer, {
      file: fileBuffer,
      fileName: filename,
      progressCallback: (progress) => {
        if (appState.cancelledTransfers.has(transferId)) return;
        const now = Date.now();
        if (now - lastEmit > 250) {
          const pct = Math.round(progress * 100);
          emitSSE('upload-progress', { id: transferId, percent: pct, uploaded_bytes: Math.round(progress * totalBytes), total_bytes: totalBytes, speed_bytes_per_sec: 0 });
          lastEmit = now;
        }
      },
    });
    appState.bandwidth.up_bytes += totalBytes;
    emitSSE('upload-progress', { id: transferId, percent: 100, uploaded_bytes: totalBytes, total_bytes: totalBytes, speed_bytes_per_sec: 0 });
    res.json({ ok: true });
  } catch (e) {
    console.error('upload error:', e.message);
    emitSSE('upload-progress', { id: transferId, percent: -1, error: e.message });
    res.status(500).json({ error: e.message });
  } finally {
    if (tmpPath) try { fs.unlinkSync(tmpPath); } catch {}
  }
});

app.get('/api/download', async (req, res) => {
  try {
    const { messageId, folderId, filename } = req.query;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const peer = await resolvePeer(client, folderId);
    const msgs = await client.getMessages(peer, { ids: [parseInt(messageId)] });
    const msg = msgs[0];
    if (!msg || !msg.media) return res.status(404).json({ error: 'Message not found' });
    const buffer = await client.downloadMedia(msg.media, {});
    if (!buffer) return res.status(404).json({ error: 'No media' });
    const fname = filename || 'download';
    appState.bandwidth.down_bytes += buffer.length;
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fname)}"`);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (e) {
    console.error('download error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/delete-file', async (req, res) => {
  try {
    const { messageId, folderId } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const peer = await resolvePeer(client, folderId);
    await client.deleteMessages(peer, [parseInt(messageId)], { revoke: true });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/move-files', async (req, res) => {
  try {
    const { messageIds, sourceFolderId, targetFolderId } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const sourcePeer = await resolvePeer(client, sourceFolderId);
    const targetPeer = await resolvePeer(client, targetFolderId);
    await client.forwardMessages(targetPeer, { messages: messageIds, fromPeer: sourcePeer });
    await client.deleteMessages(sourcePeer, messageIds, { revoke: true });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/create-folder', async (req, res) => {
  try {
    const { name } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const result = await client.invoke(new Api.channels.CreateChannel({
      broadcast: true,
      megagroup: false,
      title: `${name} [TD]`,
      about: 'Telegram Drive Storage Folder\n[telegram-drive-folder]',
    }));
    const chat = result.chats[0];
    await client.invoke(new Api.messages.SetHistoryTtl({
      peer: await client.getInputEntity(chat.id),
      period: 0,
    }));
    res.json({ id: Number(chat.id), name, parent_id: null });
  } catch (e) {
    console.error('create folder error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/delete-folder', async (req, res) => {
  try {
    const { folderId } = req.body;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const entity = await client.getInputEntity(parseInt(folderId));
    await client.invoke(new Api.channels.DeleteChannel({ channel: entity }));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/scan-folders', async (req, res) => {
  try {
    const client = appState.client;
    if (!client) return res.json([]);
    const folders = [];
    for await (const dialog of client.iterDialogs()) {
      const entity = dialog.entity;
      if (!entity || entity.className !== 'Channel') continue;
      if (!entity.broadcast) continue;
      const title = entity.title || '';
      if (title.toLowerCase().includes('[td]')) {
        const displayName = title.replace(/ \[TD\]/gi, '').replace(/\[TD\]/gi, '').trim();
        folders.push({ id: Number(entity.id), name: displayName, parent_id: null });
        continue;
      }
      try {
        const full = await client.invoke(new Api.channels.GetFullChannel({
          channel: await client.getInputEntity(entity.id),
        }));
        const about = full.fullChat?.about || '';
        if (about.includes('[telegram-drive-folder]')) {
          folders.push({ id: Number(entity.id), name: title, parent_id: null });
        }
      } catch {}
    }
    res.json(folders);
  } catch (e) {
    console.error('scan folders error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const { query } = req.query;
    const client = appState.client;
    if (!client) return res.json([]);
    const result = await client.invoke(new Api.messages.SearchGlobal({
      q: query,
      filter: new Api.InputMessagesFilterDocument(),
      minDate: 0,
      maxDate: 0,
      offsetRate: 0,
      offsetPeer: new Api.InputPeerEmpty(),
      offsetId: 0,
      limit: 50,
    }));
    const files = [];
    const messages = result.messages || [];
    for (const msg of messages) {
      if (msg.className !== 'Message' || !msg.media?.document) continue;
      const doc = msg.media.document;
      const attr = doc.attributes.find(a => a.className === 'DocumentAttributeFilename');
      const name = attr ? attr.fileName : 'Unknown';
      const folderId = msg.peerId?.channelId ? Number(msg.peerId.channelId) :
        msg.peerId?.userId ? Number(msg.peerId.userId) : null;
      files.push({
        id: msg.id,
        folder_id: folderId,
        name,
        size: Number(doc.size),
        mime_type: doc.mimeType,
        file_ext: name.split('.').pop() || null,
        created_at: new Date(msg.date * 1000).toISOString(),
        icon_type: 'file',
      });
    }
    res.json(files);
  } catch (e) {
    console.error('search error:', e.message);
    res.json([]);
  }
});

app.get('/api/preview', async (req, res) => {
  try {
    const { messageId, folderId } = req.query;
    const client = appState.client;
    if (!client) return res.status(400).json({ error: 'Not connected' });
    const peer = await resolvePeer(client, folderId);
    const msgs = await client.getMessages(peer, { ids: [parseInt(messageId)] });
    const msg = msgs[0];
    if (!msg || !msg.media) return res.status(404).json({ error: 'Not found' });
    const buffer = await client.downloadMedia(msg.media, {});
    if (!buffer) return res.status(404).json({ error: 'No media' });
    let mime = 'application/octet-stream';
    if (msg.media.document?.mimeType) mime = msg.media.document.mimeType;
    else if (msg.media.photo) mime = 'image/jpeg';
    appState.bandwidth.down_bytes += buffer.length;
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  } catch (e) {
    console.error('preview error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/thumbnail', async (req, res) => {
  try {
    const { messageId, folderId } = req.query;
    const client = appState.client;
    if (!client) return res.status(204).end();
    const peer = await resolvePeer(client, folderId);
    const msgs = await client.getMessages(peer, { ids: [parseInt(messageId)] });
    const msg = msgs[0];
    if (!msg || !msg.media) return res.status(204).end();
    const mimeType = msg.media.document?.mimeType || '';
    const isImage = mimeType.startsWith('image/') || msg.media.photo;
    if (!isImage) return res.status(204).end();
    const buffer = await client.downloadMedia(msg.media, { thumb: 0 });
    if (!buffer) return res.status(204).end();
    res.setHeader('Content-Type', mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(buffer);
  } catch {
    res.status(204).end();
  }
});

app.get('/api/stream/:folderId/:messageId', async (req, res) => {
  try {
    const { folderId, messageId } = req.params;
    const client = appState.client;
    if (!client) return res.status(503).send('Not connected');
    const peer = await resolvePeer(client, folderId === 'home' ? null : folderId);
    const msgs = await client.getMessages(peer, { ids: [parseInt(messageId)] });
    const msg = msgs[0];
    if (!msg || !msg.media) return res.status(404).send('Not found');
    const mime = msg.media.document?.mimeType || 'application/octet-stream';
    const size = msg.media.document ? Number(msg.media.document.size) : 0;
    res.setHeader('Content-Type', mime);
    if (size) res.setHeader('Content-Length', size);
    res.setHeader('Accept-Ranges', 'none');
    res.setHeader('Cache-Control', 'private, max-age=120');
    const buffer = await client.downloadMedia(msg.media, {});
    if (!buffer) return res.status(404).send('No media');
    appState.bandwidth.down_bytes += buffer.length;
    res.send(buffer);
  } catch (e) {
    console.error('stream error:', e.message);
    res.status(500).send(e.message);
  }
});

app.get('/api/bandwidth', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  if (appState.bandwidth.date !== today) {
    appState.bandwidth = { date: today, up_bytes: 0, down_bytes: 0 };
  }
  res.json(appState.bandwidth);
});

app.get('/api/network-status', async (req, res) => {
  try {
    const { createConnection } = require('net');
    const ok = await new Promise(resolve => {
      const sock = createConnection({ host: '149.154.167.50', port: 443 });
      sock.setTimeout(2000);
      sock.on('connect', () => { sock.destroy(); resolve(true); });
      sock.on('error', () => resolve(false));
      sock.on('timeout', () => { sock.destroy(); resolve(false); });
    });
    res.json({ ok });
  } catch {
    res.json({ ok: false });
  }
});

app.post('/api/cancel-transfer', (req, res) => {
  const { transferId } = req.body;
  appState.cancelledTransfers.add(transferId);
  setTimeout(() => appState.cancelledTransfers.delete(transferId), 30000);
  res.json({ ok: true });
});

app.get('/api/stream-info', (req, res) => {
  res.json({ token: 'web', base_url: '' });
});

app.post('/api/log', (req, res) => {
  console.log('[FRONTEND]', req.body.message);
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Telegram Drive server running on port ${PORT}`);
});
