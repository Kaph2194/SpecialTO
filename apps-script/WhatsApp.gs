/**
 * =====================================================================
 *  WHATSAPP AUTOMÁTICO (bot) — SpecialCar
 * ---------------------------------------------------------------------
 *  Va en el MISMO proyecto de Apps Script que Cartera.gs y Cartas.gs
 *  (juridico@), como un archivo aparte llamado "WhatsApp".
 *
 *  Cómo funciona:
 *   - La página de cartera pone los mensajes en la pestaña "ColaWhatsApp".
 *   - El bot (carpeta whatsapp-bot/ del repositorio, corre en un PC de la
 *     oficina) se conecta a WhatsApp con el QR, consulta esta cola por
 *     internet, envía uno por uno con pausas y reporta el resultado.
 *   - El QR para vincular el número lo publica el bot aquí y la página lo
 *     muestra; se escanea desde la ventana de cartas.
 *   - Cada envío queda como gestión de la placa y, si es de una carta, en
 *     la columna WhatsApp de la pestaña "Cartas".
 * =====================================================================
 */

const WA = {
  TOPE_DIARIO: 100,            // máximo de mensajes por día
  PAUSA_MIN_SEG: 30,           // pausa aleatoria entre mensajes
  PAUSA_MAX_SEG: 90,
  HORA_INICIO: 7,              // solo envía entre estas horas (Bogotá)
  HORA_FIN: 19,
  MAX_ADJUNTO_MB: 8,           // el PDF de la carta va como archivo si pesa menos de esto
  MINUTOS_BOT_APAGADO: 3,      // sin latido en este tiempo = bot apagado
  MINUTOS_REINTENTO: 10        // un mensaje "enviando" sin respuesta vuelve a intentarse
};

const ENC_COLA_WA = ['ID', 'Creado', 'Placa', 'Afiliado', 'Empresa', 'Teléfono', 'Mensaje', 'Carta', 'Estado', 'Intentos', 'Tomado', 'Enviado', 'Error', 'Usuario'];
function colWa_(n) { return ENC_COLA_WA.indexOf(n); }

function hojaColaWa_() { return hoja_('ColaWhatsApp', ENC_COLA_WA); }
function estadoBot_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('WA_ESTADO') || '{}'); } catch (e) { return {}; }
}
function guardarEstadoBot_(o) { PropertiesService.getScriptProperties().setProperty('WA_ESTADO', JSON.stringify(o)); }
function zonaWa_() { return (typeof CONFIG !== 'undefined' && CONFIG.ZONA) || 'America/Bogota'; }
function diaWa_(d) { return Utilities.formatDate(d || new Date(), zonaWa_(), 'yyyy-MM-dd'); }
function horaWa_() { return Number(Utilities.formatDate(new Date(), zonaWa_(), 'H')); }
function telWa_(t) { let d = String(t || '').replace(/\D/g, ''); if (d.length === 10 && d[0] === '3') d = '57' + d; return d.length >= 11 ? d : ''; }

function filasCola_() {
  const h = hojaColaWa_(), n = h.getLastRow() - 1;
  return { h: h, filas: n > 0 ? h.getRange(2, 1, n, ENC_COLA_WA.length).getValues() : [] };
}
function contarCola_(filas) {
  const hoy = diaWa_(), c = { pendiente: 0, enviando: 0, enviado: 0, error: 0, cancelado: 0, enviadosHoy: 0 };
  filas.forEach(f => {
    const e = String(f[colWa_('Estado')] || 'pendiente');
    c[e] = (c[e] || 0) + 1;
    const env = f[colWa_('Enviado')];
    if (e === 'enviado' && env instanceof Date && diaWa_(env) === hoy) c.enviadosHoy++;
  });
  return c;
}

// ---------------------------------------------------------------------
// Para la página
// ---------------------------------------------------------------------
/** Estado del bot + resumen de la cola + QR si está esperando vinculación. */
function waEstado_() {
  const b = estadoBot_(), filas = filasCola_().filas;
  const vivo = !!b.latido && (Date.now() - new Date(b.latido).getTime()) < WA.MINUTOS_BOT_APAGADO * 60000;
  const porCarta = {};
  filas.forEach(f => { const c = String(f[colWa_('Carta')] || ''); if (c) porCarta[c] = { estado: String(f[colWa_('Estado')]), error: String(f[colWa_('Error')] || '') }; });
  const h = horaWa_();
  return { ok: true, bot: vivo ? (b.estado || 'desconectado') : 'apagado', qr: vivo && b.estado === 'qr' ? (b.qr || '') : '', numero: b.numero || '', latido: b.latido || '',
    cola: contarCola_(filas), tope: WA.TOPE_DIARIO, horario: WA.HORA_INICIO + ':00 a ' + WA.HORA_FIN + ':00', enHorario: h >= WA.HORA_INICIO && h < WA.HORA_FIN,
    porCarta: porCarta };
}

/** p.items = [{placa, nombre, empresa, telefono, mensaje, cartaId}] — no repite una carta que ya está en cola o enviada. */
function waEncolar_(p) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const cola = filasCola_(), h = cola.h;
    const yaEn = new Set(cola.filas.filter(f => ['pendiente', 'enviando', 'enviado'].indexOf(String(f[colWa_('Estado')])) >= 0 && f[colWa_('Carta')]).map(f => String(f[colWa_('Carta')])));
    const nuevas = [], omitidos = [];
    (p.items || []).forEach(it => {
      const tel = telWa_(it.telefono);
      if (!tel || !String(it.mensaje || '').trim()) { omitidos.push({ placa: it.placa, motivo: 'sin celular válido o sin mensaje' }); return; }
      if (it.cartaId && yaEn.has(String(it.cartaId))) { omitidos.push({ placa: it.placa, motivo: 'ya está en la cola' }); return; }
      const id = 'WA' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      nuevas.push([id, new Date(), String(it.placa || '').toUpperCase(), it.nombre || '', it.empresa || '', tel, String(it.mensaje), it.cartaId || '', 'pendiente', 0, '', '', '', p.usuario || CONFIG.CORREO_CARTERA]);
      if (it.cartaId) yaEn.add(String(it.cartaId));
    });
    if (nuevas.length) h.getRange(h.getLastRow() + 1, 1, nuevas.length, ENC_COLA_WA.length).setValues(nuevas);
    return { ok: true, encolados: nuevas.length, omitidos: omitidos, estado: waEstado_() };
  } finally { lock.releaseLock(); }
}

/** Cancela lo pendiente (todo, o los ids de mensaje dados). */
function waCancelar_(p) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const cola = filasCola_(), ids = p.ids ? new Set(p.ids.map(String)) : null;
    let n = 0;
    cola.filas.forEach((f, i) => {
      if (String(f[colWa_('Estado')]) !== 'pendiente') return;
      if (ids && !ids.has(String(f[0]))) return;
      cola.h.getRange(i + 2, colWa_('Estado') + 1).setValue('cancelado'); n++;
    });
    return { ok: true, cancelados: n, estado: waEstado_() };
  } finally { lock.releaseLock(); }
}

/** Pide al bot cerrar la sesión de WhatsApp (para vincular otro número). */
function waDesvincular_() {
  const b = estadoBot_(); b.orden = 'desvincular'; guardarEstadoBot_(b);
  return { ok: true };
}

// ---------------------------------------------------------------------
// Para el bot (whatsapp-bot/index.js)
// ---------------------------------------------------------------------
/** El bot informa su estado cada ~30 s: { estado:'qr'|'conectado'|'desconectado', qr, numero, version }. */
function botLatido_(p) {
  const b = estadoBot_(), orden = b.orden || '';
  guardarEstadoBot_({ estado: p.estado || 'desconectado', qr: p.qr || '', numero: p.numero || '', latido: new Date().toISOString(), version: p.version || '', orden: '' });
  return { ok: true, orden: orden, pausaMin: WA.PAUSA_MIN_SEG, pausaMax: WA.PAUSA_MAX_SEG };
}

/** Entrega el siguiente mensaje si hay cupo y está en horario. */
function botTomar_() {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const cola = filasCola_(), filas = cola.filas, c = contarCola_(filas), hora = horaWa_();
    // Fuera de horario solo salen los mensajes de PRUEBA (a números internos, ver probarEnvioCartas)
    const enHorario = hora >= WA.HORA_INICIO && hora < WA.HORA_FIN, esPrueba = f => String(f[colWa_('Usuario')]) === 'PRUEBA';
    if (!enHorario && !filas.some(f => esPrueba(f) && String(f[colWa_('Estado')]) === 'pendiente'))
      return { ok: true, mensaje: null, motivo: 'fuera de horario (' + WA.HORA_INICIO + ' a ' + WA.HORA_FIN + ')' };
    if (c.enviadosHoy >= WA.TOPE_DIARIO) return { ok: true, mensaje: null, motivo: 'tope diario de ' + WA.TOPE_DIARIO + ' alcanzado' };
    const ahora = Date.now();
    let i = filas.findIndex(f => String(f[colWa_('Estado')]) === 'enviando' && f[colWa_('Tomado')] instanceof Date &&
      ahora - f[colWa_('Tomado')].getTime() > WA.MINUTOS_REINTENTO * 60000 && Number(f[colWa_('Intentos')]) < 3);
    if (!enHorario) i = -1;
    if (i < 0) i = filas.findIndex(f => String(f[colWa_('Estado')]) === 'pendiente' && (enHorario || esPrueba(f)));
    if (i < 0) return { ok: true, mensaje: null, motivo: 'cola vacía' };
    const f = filas[i];
    cola.h.getRange(i + 2, colWa_('Estado') + 1, 1, 3).setValues([['enviando', Number(f[colWa_('Intentos')]) + 1, new Date()]]);
    const texto = String(f[colWa_('Mensaje')]);
    return { ok: true, mensaje: { id: String(f[0]), placa: String(f[colWa_('Placa')]), telefono: String(f[colWa_('Teléfono')]), texto: texto, adjunto: adjuntoWa_(texto) }, quedan: Math.max(0, c.pendiente - 1) };
  } finally { lock.releaseLock(); }
}

/** El PDF de la carta (el enlace de Drive que va en el mensaje) para que el bot lo mande como archivo. null si no hay o falla. */
function adjuntoWa_(texto) {
  const m = String(texto || '').match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([-\w]{20,})/);
  if (!m) return null;
  try {
    const b = DriveApp.getFileById(m[1]).getBlob();
    if (b.getContentType() !== 'application/pdf' || b.getBytes().length > WA.MAX_ADJUNTO_MB * 1048576) return null;
    return { nombre: b.getName(), mime: 'application/pdf', base64: Utilities.base64Encode(b.getBytes()) };
  } catch (e) { console.warn('adjunto ' + m[1] + ': ' + e); return null; }
}

/** El bot reporta: { id, ok, error, reintentar } */
function botResultado_(p) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let fila = null;
  try {
    const cola = filasCola_(), i = cola.filas.findIndex(f => String(f[0]) === String(p.id));
    if (i < 0) throw new Error('mensaje no encontrado');
    fila = cola.filas[i];
    const r = i + 2;
    if (p.ok) {
      cola.h.getRange(r, colWa_('Estado') + 1).setValue('enviado');
      cola.h.getRange(r, colWa_('Enviado') + 1, 1, 2).setValues([[new Date(), '']]);
    } else {
      const otraVez = p.reintentar && Number(fila[colWa_('Intentos')]) < 3;
      cola.h.getRange(r, colWa_('Estado') + 1).setValue(otraVez ? 'pendiente' : 'error');
      cola.h.getRange(r, colWa_('Error') + 1).setValue(String(p.error || 'error'));
    }
  } finally { lock.releaseLock(); }
  if (p.ok && String(fila[colWa_('Usuario')]) !== 'PRUEBA') {
    const cartaId = String(fila[colWa_('Carta')] || ''), tel = String(fila[colWa_('Teléfono')]);
    if (cartaId) { try { marcarWhatsappCarta_({ id: cartaId }); } catch (e) { console.warn('carta ' + cartaId, e); } }
    guardarGestion_({ id: 'GW' + fila[0], fecha: new Date().toISOString(), placa: String(fila[colWa_('Placa')]), nombre: fila[colWa_('Afiliado')], empresa: fila[colWa_('Empresa')],
      medio: 'WhatsApp', resultado: 'Mensaje enviado', usuario: 'Bot WhatsApp', nota: 'Enviado automáticamente a +' + tel + (cartaId ? ' con el enlace de la carta' : ''),
      mensaje: String(fila[colWa_('Mensaje')]) });
  }
  tocarVersion_();
  return { ok: true };
}

/**
 * PRUEBA de envío (para ejecutar desde el editor): genera la carta real de 2 placas, pero la envía
 * SOLO a un número y un correo internos — nunca al afiliado. No queda como gestión ni en la pestaña Cartas.
 * Los WhatsApp de prueba salen aunque sea fuera de horario.
 */
function probarEnvioCartas(telefono, correo) {
  // destino de la prueba: argumentos, o propiedades PRUEBA_TELEFONO / PRUEBA_CORREO, o los valores por defecto
  const pr = PropertiesService.getScriptProperties();
  const TIPO = 'requerimiento', CUANTAS = 2,
    TELEFONO = String(telefono || pr.getProperty('PRUEBA_TELEFONO') || '3134911448'),
    CORREO = String(correo || pr.getProperty('PRUEBA_CORREO') || CONFIG.CORREO_CARTERA);
  const pl = plantillas_(), contactos = contactosParque_(), vistas = {}, items = [];
  const regs = leerCartera_().filter(r => r.periodosVencidos >= 3 && (r.celular || (contactos[r.placa] || {}).celular));
  regs.forEach(r => { if (items.length < CUANTAS && !vistas[r.empresa] && pl[clavePlantilla_(pl, TIPO, r.empresa)]) { vistas[r.empresa] = 1; items.push(r); } });
  const T = CARTAS.TIPOS[TIPO], adjuntos = [], cola = [];
  items.forEach(r => {
    const pdf = crearPdfCarta_(r, contactos[r.placa] || {}, docPlantilla_(pl[clavePlantilla_(pl, TIPO, r.empresa)]), TIPO);
    pdf.archivo.setName('PRUEBA - ' + pdf.archivo.getName());
    adjuntos.push(pdf.blob);
    const nombre = titulo_(String(r.nombre || '').split(/\s+/).slice(0, 2).join(' '));
    cola.push({ placa: r.placa, nombre: r.nombre, empresa: r.empresa, telefono: TELEFONO,
      mensaje: '[PRUEBA - este mensaje iría a ' + (r.celular || (contactos[r.placa] || {}).celular) + ']\n\nCordial saludo, ' + nombre + '.\n\nLe escribimos de COLREC – Consorcio Legal de Recaudo, en nombre de ' + r.empresa +
        ', respecto al vehículo de placa ' + r.placa + '. Le enviamos el requerimiento prejurídico de pago por ' + cop_(r.valorVencido) + ' (' + r.periodosVencidos + ' periodo(s) vencido(s)). Puede verlo aquí:\n' +
        pdf.archivo.getUrl() + '\n\nCuenta con cinco (5) días hábiles para realizar el pago o presentar una propuesta de pago por escrito.\n\nCOLREC – Consorcio Legal de Recaudo' });
  });
  const e = waEncolar_({ items: cola, usuario: 'PRUEBA' });
  MailApp.sendEmail(CORREO, '[PRUEBA] ' + T.asunto.replace('{placa}', items.map(r => r.placa).join(', ')).replace('{empresa}', 'varias'),
    'Prueba', { htmlBody: '<p style="font:13px Arial;color:#991b1b"><b>PRUEBA</b> — así le llegaría el correo a cada afiliado (no se envió a ellos).</p>' + items.map(r => cuerpoCorreoCarta_(r, TIPO)).join('<hr>'),
      name: T.remitente || CONFIG.NOMBRE_REMITENTE, attachments: adjuntos });
  console.log('Prueba: ' + items.map(r => r.placa + ' (' + r.empresa + ')').join(', ') + ' · WhatsApp en cola para ' + TELEFONO + ': ' + e.encolados + ' · correo a ' + CORREO);
}
