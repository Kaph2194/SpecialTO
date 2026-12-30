// Lógica de la cola de WhatsApp del bot de SpecialCar (separada para poder probarla sin WhatsApp real).
// El backend es el Apps Script de cartera (juridico@): botLatido, botTomar, botResultado.

export const espera = ms => new Promise(r => setTimeout(r, ms));
export const azar = (min, max) => Math.round(min + Math.random() * (max - min));

/** Llama al backend de Apps Script (POST como texto para evitar el preflight; sigue la redirección de Google). */
export function crearBackend(url, clave, fetchFn = fetch) {
  return async function backend(accion, datos = {}) {
    const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion, clave, ...datos }), redirect: 'follow' });
    const t = await r.text();
    let j;
    try { j = JSON.parse(t); } catch (e) { throw new Error('respuesta no válida del backend (HTTP ' + r.status + ')'); }
    if (j && j.error) throw new Error(j.error);
    return j;
  };
}

/**
 * Toma un mensaje de la cola y lo envía.
 * Devuelve { enviado:boolean, esperarSeg:number, motivo } para que el ciclo sepa cuánto esperar.
 */
export async function procesarSiguiente({ sock, backend, pausaMin = 30, pausaMax = 90, log = () => {} }) {
  const t = await backend('botTomar');
  const m = t && t.mensaje;
  if (!m) return { enviado: false, esperarSeg: 60, motivo: (t && t.motivo) || 'cola vacía' };
  const tel = String(m.telefono || '').replace(/\D/g, '');
  try {
    const consulta = await sock.onWhatsApp(tel);
    const r = consulta && consulta[0];
    if (!r || !r.exists) {
      await backend('botResultado', { id: m.id, ok: false, error: 'el número +' + tel + ' no tiene WhatsApp', reintentar: false });
      log('✗ ' + m.placa + ' +' + tel + ': no tiene WhatsApp');
      return { enviado: false, esperarSeg: azar(5, 15), motivo: 'sin WhatsApp' };
    }
    // como una persona: "escribiendo…" unos segundos antes de enviar
    try { await sock.sendPresenceUpdate('composing', r.jid); } catch (e) {}
    await espera(azar(2, 6) * 1000);
    let conArchivo = false;
    if (m.adjunto && m.adjunto.base64) {
      // el PDF de la carta como archivo, con el texto (y el enlace) como pie
      try {
        await sock.sendMessage(r.jid, { document: Buffer.from(m.adjunto.base64, 'base64'), mimetype: m.adjunto.mime || 'application/pdf',
          fileName: m.adjunto.nombre || 'carta.pdf', caption: m.texto });
        conArchivo = true;
      } catch (e) { log('! ' + m.placa + ': no se pudo adjuntar el PDF (' + (e && e.message || e) + '), se envía solo el texto'); }
    }
    if (!conArchivo) await sock.sendMessage(r.jid, { text: m.texto });
    try { await sock.sendPresenceUpdate('paused', r.jid); } catch (e) {}
    await backend('botResultado', { id: m.id, ok: true });
    log('✓ ' + m.placa + ' +' + tel + (conArchivo ? ' con PDF' : '') + (t.quedan ? ' (quedan ' + t.quedan + ')' : ''));
    return { enviado: true, esperarSeg: azar(pausaMin, pausaMax), motivo: 'enviado' };
  } catch (e) {
    const msg = String(e && e.message || e);
    try { await backend('botResultado', { id: m.id, ok: false, error: msg, reintentar: true }); } catch (e2) {}
    log('! ' + m.placa + ' +' + tel + ': ' + msg + ' (se reintentará)');
    return { enviado: false, esperarSeg: 60, motivo: 'error: ' + msg };
  }
}
