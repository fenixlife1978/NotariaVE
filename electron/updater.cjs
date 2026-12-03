'use strict';

const { app, dialog, shell, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const RELEASE_API = 'https://api.github.com/repos/fenixlife1978/NotariaVE/releases/latest';
const UPDATE_DIR = path.join(os.tmpdir(), 'NotariaVE-Updates');
let checking = false;
let promptOpen = false;
let updateCheckTimer;

function compareVersions(a, b) {
  const parse = value => String(value).replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map(n => Number(n) || 0);
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1; }
  return 0;
}
async function downloadVerified(url, destination, expectedSize) {
  const response = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'NotariaVE-Desktop-Updater' }, signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!response.ok || !response.body) throw new Error('GitHub no entregó el instalador (HTTP ' + response.status + ').');
  const temp = destination + '.part';
  const { pipeline } = require('node:stream/promises');
  const { Readable } = require('node:stream');
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temp));
  const size = fs.statSync(temp).size;
  if (expectedSize && size !== Number(expectedSize)) { fs.rmSync(temp, { force: true }); throw new Error('El tamaño del instalador no coincide con el archivo del release.'); }
  fs.renameSync(temp, destination);
}
async function checkForUpdate() {
  if (!app.isPackaged || process.platform !== 'win32' || checking) return;
  checking = true;
  try {
    const response = await fetch(RELEASE_API, { headers: { 'User-Agent': 'NotariaVE-Desktop-Updater', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Consulta de publicación falló (HTTP ' + response.status + ').');
    const release = await response.json();
    if (release.draft || release.prerelease || !release.tag_name) return;
    const latest = String(release.tag_name).replace(/^v/i, '');
    if (compareVersions(latest, app.getVersion()) <= 0) return;
    const name = 'Notaria.VE.Setup.' + latest + '.exe';
    const asset = (release.assets || []).find(a => a.name === name && /^https:\/\/github\.com\/fenixlife1978\/NotariaVE\/releases\/download\//.test(a.browser_download_url || ''));
    if (!asset) throw new Error('La publicación ' + latest + ' no contiene el instalador esperado.');
    fs.mkdirSync(UPDATE_DIR, { recursive: true });
    const installer = path.join(UPDATE_DIR, name);
    if (!fs.existsSync(installer) || (asset.size && fs.statSync(installer).size !== Number(asset.size))) {
      fs.rmSync(installer, { force: true });
      await downloadVerified(asset.browser_download_url, installer, asset.size);
    }
    if (promptOpen) return;
    promptOpen = true;
    const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
    const choice = await dialog.showMessageBox(win || undefined, {
      type: 'info', title: 'Actualización de Notaría VE disponible',
      message: 'La versión ' + latest + ' se descargó en segundo plano.',
      detail: 'Versión instalada: ' + app.getVersion() + '. Guarda los documentos abiertos. Puedes instalar ahora o continuar trabajando y actualizar más tarde.',
      buttons: ['Instalar ahora', 'Más tarde'], defaultId: 1, cancelId: 1, noLink: true
    });
    if (choice.response === 0) {
      const error = await shell.openPath(installer);
      if (error) dialog.showErrorBox('Notaría VE', 'No se pudo abrir el instalador: ' + error);
      else app.quit();
    }
  } catch (error) { console.warn('[Notaría VE updater] Actualización pendiente:', error?.message || error); }
  finally { promptOpen = false; checking = false; }
}
function startAutomaticUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  setTimeout(() => void checkForUpdate(), 15000).unref?.();
  updateCheckTimer = setInterval(() => void checkForUpdate(), 6 * 60 * 60 * 1000);
  updateCheckTimer.unref?.();
}
function stopAutomaticUpdates() { if (updateCheckTimer) clearInterval(updateCheckTimer); }
module.exports = { startAutomaticUpdates, stopAutomaticUpdates };
