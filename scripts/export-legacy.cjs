/**
 * 离线迁移旧版 2D 扫雷。必须用 Electron 在私有的用户资料副本上运行。
 * electron scripts/export-legacy.cjs <profile-copy> <new-file.json>
 * profile-copy 只需要包含 Local Storage/leveldb。不要提交或分享导出结果。
 */
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const keys = ['settings', 'records', 'achievements', 'session'].map(name => 'classic-minesweeper:' + name);

function validateCopy(directory) {
  const profile = fs.realpathSync(directory);
  const database = fs.realpathSync(path.join(profile, 'Local Storage', 'leveldb'));
  const original = path.join(app.getPath('appData'), 'Classic Minesweeper');
  const forbidden = fs.existsSync(original) ? fs.realpathSync(original) : original;
  const relative = path.relative(forbidden, profile);
  if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw new Error();
  if (path.relative(profile, database) !== path.join('Local Storage', 'leveldb')) throw new Error();
  if (!fs.existsSync(path.join(database, 'CURRENT'))) throw new Error();
  for (const name of fs.readdirSync(database)) {
    const entry = fs.lstatSync(path.join(database, name));
    if (!entry.isFile() || entry.nlink > 1) throw new Error();
  }
  return profile;
}

async function run() {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination || fs.existsSync(destination)) throw new Error();
  const profile = validateCopy(source);
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-background-networking');
  await app.whenReady();

  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: false,
      spellcheck: false,
      offscreen: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  // 用空白本地页面进入原版的 file:// 存储域，不加载游戏代码或其他页面。
  const blank = path.join(profile, 'migration-' + randomUUID() + '.html');
  fs.writeFileSync(blank, `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'">`, { flag: 'wx' });
  await win.loadFile(blank);
  const values = await win.webContents.executeJavaScript(
    `(${JSON.stringify(keys)}).map(key => localStorage.getItem(key))`,
  );
  const result = {};
  keys.forEach((key, i) => {
    if (typeof values[i] === 'string') result[key] = values[i];
  });
  fs.writeFileSync(destination, JSON.stringify(result), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return Object.keys(result).length;
}

setTimeout(() => app.exit(3), 30000).unref();
run().then(count => app.exit(count ? 0 : 2), () => app.exit(1));
