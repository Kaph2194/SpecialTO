// =====================================================================
// Bot de WhatsApp — SpecialCar Cartera
// ---------------------------------------------------------------------
// Corre en un PC de la oficina (iniciar.bat). Se conecta a WhatsApp con el
// QR que se muestra en la página de cartera (ventana "Cartas a afiliados"),
// consulta la cola en el Apps Script de juridico@ y envía los mensajes uno
// por uno, con pausas y dentro del horario y el tope diario que fija el backend.
// La sesión queda guardada en la carpeta "sesion" (no se vuelve a pedir el QR).
// =====================================================================
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { crearBackend, procesarSiguiente, espera } from './envio.js';

const VERSION = '1.1.0';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO_CONFIG = path.join(DIR, 'config.json');
const CARPETA_SESION = path.join(DIR, 'sesion');
const URL_POR_DEFECTO = 'https://script.google.com/macros/s/AKfycbx6Q374vDrAG6Nvz8yRrAaYwAyJuPeaXlZT3R5aQKbkwGJrmrLATRV57s9vAvALRXk/exec';

const log = (...a) => console.log(new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }), '·', ...a);

async function leerConfig() {
  if (fs.existsSync(ARCHIVO_CONFIG)) return JSON.parse(fs.readFileSync(ARCHIVO_CONFIG, 'utf8'));
  // primera vez: pide la clave de la app (CLAVE_APP) y la guarda solo en este PC
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\nConfiguración inicial del bot de WhatsApp de SpecialCar');
  const clave = (await rl.question('Escriba la clave de la app de cartera (la misma que pide la página): ')).trim();
  rl.close();
  const cfg = { webappUrl: URL_POR_DEFECTO, clave };
  fs.writeFileSync(ARCHIVO_CONFIG, JSON.stringify(cfg, null, 2));
  console.log('Guardado en config.json.\n');
  return cfg;
}

const cfg = await leerConfig();
const backend = crearBackend(cfg.webappUrl || URL_POR_DEFECTO, cfg.clave);
let sock = null, estado = 'desconectado', qrActual = '', numero = '', pausaMin = 30, pausaMax = 90, fallos = 0;

async function latido() {
  try {
    const r = await backend('botLatido', { estado, qr: qrActual, numero, version: VERSION });
    if (r.pausaMin) pausaMin = r.pausaMin;
    if (r.pausaMax) pausaMax = r.pausaMax;
    if (r.orden === 'desvincular' && sock) {
      log('La página pidió desvincular este número: cerrando la sesión de WhatsApp…');
      try { await sock.logout(); } catch (e) { borrarSesion(); reconectar(1000); }
    }
  } catch (e) {
    log('No se pudo hablar con el backend:', e.message, /clave/.test(e.message) ? '→ revise la clave en config.json' : '');
  }
}

function borrarSesion() { try { fs.rmSync(CARPETA_SESION, { recursive: true, force: true }); } catch (e) {} }
let reconectando = null;
function reconectar(ms) { clearTimeout(reconectando); reconectando = setTimeout(() => conectar().catch(e => { log('Error al conectar:', e.message); reconectar(15000); }), ms); }

async function conectar() {
  const { state, saveCreds } = await useMultiFileAuthState(CARPETA_SESION);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch (e) {}
  sock = makeWASocket({ auth: state, version, logger: pino({ level: 'silent' }), browser: Browsers.windows('SpecialCar Cartera'), markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', u => {
    if (u.qr) {
      qrActual = u.qr; estado = 'qr';
      log('Esperando vinculación: escanee el código QR en la página de cartera (Cartas a afiliados → WhatsApp automático).');
      latido();
    }
    if (u.connection === 'open') {
      estado = 'conectado'; qrActual = ''; fallos = 0;
      numero = String((sock.user && sock.user.id) || '').split(':')[0].split('@')[0];
      log('✅ Conectado a WhatsApp con el número +' + numero);
      latido();
    }
    if (u.connection === 'close') {
      const codigo = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
      const antes = estado;
      estado = 'desconectado';
      if (codigo === DisconnectReason.loggedOut) {
        log('La sesión de WhatsApp se cerró (desde el celular o desde la página). Se pedirá un QR nuevo.');
        numero = ''; borrarSesion(); reconectar(2000);
      } else {
        fallos++;
        const seg = codigo === DisconnectReason.restartRequired ? 0.5 : Math.min(60, 5 * fallos);   // sin internet: cada vez espera más (máx. 1 min)
        log('Conexión cerrada (código ' + (codigo || '?') + '). Reconectando en ' + seg + ' s…' + (fallos >= 3 ? ' ¿El PC tiene internet?' : ''));
        reconectar(seg * 1000);
      }
      if (antes !== estado) latido();
    }
  });
}

async function cicloEnvio() {
  for (;;) {
    if (estado !== 'conectado' || !sock) { await espera(10000); continue; }
    let r;
    try { r = await procesarSiguiente({ sock, backend, pausaMin, pausaMax, log }); }
    catch (e) { log('Error consultando la cola:', e.message); r = { esperarSeg: 60 }; }
    await espera((r.esperarSeg || 60) * 1000);
  }
}

process.on('unhandledRejection', e => log('Error:', e && e.message || e));
log('Bot de WhatsApp SpecialCar v' + VERSION + ' iniciado. No cierre esta ventana.');
await conectar();
setInterval(latido, 30000);
latido();
cicloEnvio();
