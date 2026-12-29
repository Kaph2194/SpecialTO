/**
 * =====================================================================
 *  CARTAS A AFILIADOS (cruce de correspondencia) — SpecialCar
 * ---------------------------------------------------------------------
 *  Va en el MISMO proyecto de Apps Script que Cartera.gs (juridico@),
 *  como un archivo aparte: Archivos (+) > Secuencia de comandos > "Cartas".
 *
 *  Cruce:  reporte de cartera (placa, afiliado, deuda, empresa, correo, celular)
 *        + parque automotor   (dirección y ciudad del propietario, correo/celular de respaldo)
 *        + plantilla Word de la empresa de afiliación (una por empresa)
 *
 *  Plantillas: los .docx (con los campos «Fecha», «Propietario», «Placa»,
 *  «Direccion», «Ciudad») se guardan en la carpeta de Drive
 *  "SpecialCar Cartera - Plantillas de cartas" de juridico@. El nombre del
 *  archivo dice la empresa: PREAVISO_DESVINCULACION_SPECIAL_CAR_PREMIUM.docx, etc.
 *  Para cambiar la carta basta reemplazar el archivo: se vuelve a convertir solo.
 *
 *  Cada carta queda en PDF en "SpecialCar Cartera - Cartas enviadas/<Empresa>",
 *  se envía al correo del afiliado desde juridico@, queda en la pestaña "Cartas"
 *  y como gestión de cobro de la placa. El enlace del PDF es el que lleva el WhatsApp.
 * =====================================================================
 */

const CARTAS = {
  CARPETA_PLANTILLAS: 'SpecialCar Cartera - Plantillas de cartas',
  CARPETA_ENVIADAS: 'SpecialCar Cartera - Cartas enviadas',
  // Tipos de carta (hoy se usan preaviso y, si no hubo pago, terminación de mutuo acuerdo).
  // El nombre del Word en la carpeta de plantillas dice el tipo y la empresa:
  //   PREAVISO DESVINCULACION <EMPRESA>.docx · AVISO DESVINCULACION <EMPRESA>.docx · TERMINACION MUTUO ACUERDO <EMPRESA>.docx
  TIPOS: {
    preaviso: { nombre: 'Preaviso de desvinculación', estado: 'notificado', asunto: 'Preaviso de desvinculación – vehículo de placa {placa} – {empresa}' },
    aviso:    { nombre: 'Aviso de desvinculación', estado: 'desvinculacion', asunto: 'Aviso de desvinculación – vehículo de placa {placa} – {empresa}' },
    mutuo:    { nombre: 'Terminación de mutuo acuerdo', estado: 'desvinculacion', asunto: 'Terminación del contrato de vinculación por mutuo acuerdo – vehículo de placa {placa} – {empresa}',
                pedirFirma: true },
    // Cobro prejurídico a nombre de COLREC: UNA sola plantilla para todas las empresas
    // (REQUERIMIENTO PREJURIDICO DE PAGO COLREC.docx); no cambia el estado de la placa.
    requerimiento: { nombre: 'Requerimiento prejurídico de pago', estado: '', general: true, remitente: 'COLREC - Consorcio Legal de Recaudo',
                asunto: 'Requerimiento prejurídico de pago – vehículo de placa {placa} – {empresa}' }
  },
  // Quien firma el requerimiento de COLREC («Firmante», «CCFirmante», «Cargo»). Sin cédula no se imprime la línea "C.C. No."
  COLREC: { firmante: 'SANDRA RODRÍGUEZ', cedula: '', cargo: 'Representante Legal', direccion: 'Carrera 69 F No. 19 A – 91, Bogotá D.C.' },
  // NIT de cada empresa de afiliación («NitEmpresa»)
  NIT: { specialcar: '901.252.081', legality: '901.462.195', rodandoexpress: '901.393.272', rodandoexpressplus: '901.608.712',
         specialcarpremium: '901.890.846', specialcarexpress: '901.815.327' },
  // Dirección Territorial del Ministerio de Transporte de cada empresa («Territorial» en la carta de mutuo acuerdo)
  TERRITORIAL: { specialcarpremium: 'Cesar', specialcarexpress: 'Cesar', specialcar: 'Magdalena', legality: 'Magdalena', rodandoexpress: 'Magdalena', rodandoexpressplus: 'Magdalena' },
  CC: '',                        // copia de cada carta (p.ej. 'directortransporte@specialcar.com.co'); vacío = sin copia
  COMPARTIR_ENLACE: true,        // el PDF queda visible para quien tenga el enlace (lo necesita el WhatsApp)
  CAMBIAR_ESTADO: true,          // preaviso: Activo -> Notificado; aviso: Activo/Notificado -> Desvinculación
  SEGUNDOS_MAX: 240,             // cada llamada procesa cartas hasta este tiempo; la app pide el resto
  MAX_LINEAS_EN_BLANCO: 2        // Google Docs ocupa un poco más que Word: se compactan las líneas vacías seguidas para que la carta no pase a otra hoja
};

// ---------- Empresa <-> plantilla ----------
/** 'SPECIALCAR PREMIUM S.A.S' y 'PREAVISO_DESVINCULACION_SPECIAL_CAR_PREMIUM.docx' -> 'specialcarpremium' */
function claveEmpresa_(s) {
  return normalizar_(s)
    .replace(/\.(docx?|pdf)$/, '')
    .replace(/preaviso|aviso|desvinculacion|terminacion|mutuo|acuerdo|requerimiento|prejuridico|de pago|modelo|plantilla|empresa de transporte/g, ' ')
    .replace(/(^|[^a-z])transport(e|es)?(?=[^a-z]|$)/g, ' ')
    .replace(/[^a-z]/g, '')
    .replace(/sas$/, '');
}
function carpetaPorNombre_(nombre, prop) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(prop);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const it = DriveApp.getFoldersByName(nombre);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(nombre);
  props.setProperty(prop, f.getId());
  return f;
}
function carpetaPlantillas_() { return carpetaPorNombre_(CARTAS.CARPETA_PLANTILLAS, 'CARPETA_PLANTILLAS_ID'); }
function carpetaEnviadas_() { return carpetaPorNombre_(CARTAS.CARPETA_ENVIADAS, 'CARPETA_CARTAS_ID'); }

/** Tipo de carta según el nombre del archivo (sin palabra de tipo = preaviso, como las primeras plantillas). */
function tipoPlantilla_(nombre) {
  const n = normalizar_(nombre).replace(/[^a-z]+/g, ' ');
  if (/requerimiento|prejuridico/.test(n)) return 'requerimiento';
  if (/terminacion|mutuo/.test(n)) return 'mutuo';
  if (/preaviso/.test(n)) return 'preaviso';
  if (/(^| )aviso( |$)/.test(n)) return 'aviso';
  return 'preaviso';
}
function tipoCarta_(t) { return CARTAS.TIPOS[t] ? t : 'preaviso'; }
/** Clave de la plantilla para un tipo y empresa: la de la empresa o, si el tipo es general, la única ('tipo:*'). */
function clavePlantilla_(pl, tipo, empresa) { const k = tipo + ':' + claveEmpresa_(empresa); return pl[k] ? k : pl[tipo + ':*'] ? tipo + ':*' : k; }
/** { 'tipo:empresa': File } con la plantilla más reciente de cada tipo y empresa (Word o Google Docs). */
function plantillas_() {
  const out = {};
  const it = carpetaPlantillas_().getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    if (f.getMimeType() !== MimeType.GOOGLE_DOCS && !/\.docx$/i.test(f.getName())) continue;
    const t = tipoPlantilla_(f.getName()), e = CARTAS.TIPOS[t] && CARTAS.TIPOS[t].general ? '*' : claveEmpresa_(f.getName()), k = t + ':' + e;
    if (e && (!out[k] || f.getLastUpdated() > out[k].getLastUpdated())) out[k] = f;
  }
  return out;
}

/**
 * Word -> Google Docs (una vez por versión del archivo). Antes se quitan los campos de
 * combinación de correspondencia para que queden como texto «Campo» y se puedan reemplazar.
 */
function docPlantilla_(f) {
  if (f.getMimeType() === MimeType.GOOGLE_DOCS) return f.getId();
  const props = PropertiesService.getScriptProperties();
  const clave = 'PLANTILLA2_' + f.getId(), marca = String(f.getLastUpdated().getTime()) + '-' + CARTAS.MAX_LINEAS_EN_BLANCO + '-v4';
  const guardado = String(props.getProperty(clave) || '').split('|');
  if (guardado[0] === marca && guardado[1]) {
    try { if (!DriveApp.getFileById(guardado[1]).isTrashed()) return guardado[1]; } catch (e) {}
  }
  const convertidas = subcarpeta_(carpetaPlantillas_(), '_convertidas (no editar)');
  let blob = f.getBlob();
  try { blob = normalizarDocx_(blob); } catch (e) { console.warn('No se pudieron limpiar los campos de ' + f.getName() + ': se usa tal cual', e); }
  const tmp = convertidas.createFile(blob.setName('tmp_' + f.getName()));
  try {
    const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + tmp.getId() + '/copy?supportsAllDrives=true', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: JSON.stringify({ name: f.getName().replace(/\.docx$/i, '') + ' (convertida)', mimeType: MimeType.GOOGLE_DOCS, parents: [convertidas.getId()] })
    });
    if (r.getResponseCode() !== 200) throw new Error('No se pudo convertir la plantilla ' + f.getName() + ' (' + r.getResponseCode() + ')');
    const id = JSON.parse(r.getContentText()).id;
    try { compactarLineasEnBlanco_(id); } catch (e) { console.warn('No se pudieron compactar las líneas en blanco de ' + f.getName(), e); }
    if (guardado[1]) { try { DriveApp.getFileById(guardado[1]).setTrashed(true); } catch (e) {} }
    props.setProperty(clave, marca + '|' + id);
    return id;
  } finally { tmp.setTrashed(true); }
}

/** Deja como máximo CARTAS.MAX_LINEAS_EN_BLANCO párrafos vacíos seguidos en el cuerpo. */
function compactarLineasEnBlanco_(docId) {
  const max = CARTAS.MAX_LINEAS_EN_BLANCO;
  if (!(max >= 0)) return 0;
  const doc = DocumentApp.openById(docId), body = doc.getBody();
  const vacio = el => {
    if (el.getType() !== DocumentApp.ElementType.PARAGRAPH && el.getType() !== DocumentApp.ElementType.LIST_ITEM) return false;
    if (el.getText().trim() !== '') return false;
    for (let i = 0; i < el.getNumChildren(); i++) if (el.getChild(i).getType() !== DocumentApp.ElementType.TEXT) return false;   // imágenes, saltos, etc.
    return true;
  };
  let seguidos = 0, quitados = 0;
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i);
    if (vacio(el)) {
      seguidos++;
      if (seguidos > max && i < body.getNumChildren() - 1) { body.removeChild(el); i--; quitados++; continue; }
      // las líneas vacías que quedan se hacen más bajas (en Google Docs ocupan más que en Word)
      try { el.setSpacingBefore(0); el.setSpacingAfter(0); const a = {}; a[DocumentApp.Attribute.FONT_SIZE] = 7; el.setAttributes(a); } catch (e) {}
    } else seguidos = 0;
  }
  // las líneas vacías al final del documento crean una hoja en blanco: se quitan (Docs exige dejar el último párrafo, que queda mínimo)
  for (let i = body.getNumChildren() - 1; i >= 0; i--) {
    const el = body.getChild(i);
    if (!vacio(el)) break;
    if (i === body.getNumChildren() - 1 && i > 0 && vacio(body.getChild(i - 1))) { body.removeChild(body.getChild(i - 1)); quitados++; continue; }
    if (i === body.getNumChildren() - 1) { try { el.setSpacingBefore(0); el.setSpacingAfter(0); el.setLineSpacing(0.5); const a = {}; a[DocumentApp.Attribute.FONT_SIZE] = 1; el.setAttributes(a); } catch (e) {} }
    break;
  }
  doc.saveAndClose();
  return quitados;
}
/** Quita los MERGEFIELD (dejando su texto «Campo») y el origen de datos de la combinación. */
function normalizarDocx_(blob) {
  const partes = Utilities.unzip(blob.setContentType('application/zip'));
  const salida = partes.map(b => {
    const n = b.getName();
    if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(n)) return Utilities.newBlob(quitarCamposCombinacion_(b.getDataAsString('UTF-8')), 'application/xml', n);
    if (n === 'word/settings.xml') return Utilities.newBlob(b.getDataAsString('UTF-8').replace(/<w:mailMerge>[\s\S]*?<\/w:mailMerge>/, ''), 'application/xml', n);
    return b;
  });
  return Utilities.zip(salida, 'plantilla.docx').setContentType('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
function quitarCamposCombinacion_(xml) {
  // Campos simples: <w:fldSimple w:instr=" MERGEFIELD X ">…</w:fldSimple> -> su contenido
  xml = xml.replace(/<w:fldSimple\b[^>]*w:instr="\s*MERGEFIELD[^"]*"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, '$1');
  // Campos complejos: begin / instrText / separate / [resultado] / end, cada uno en su run
  const runs = [], re = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
  let m;
  while ((m = re.exec(xml))) runs.push({ ini: m.index, fin: m.index + m[0].length, txt: m[0] });
  const pila = [], borrar = new Set();
  runs.forEach((r, i) => {
    if (/<w:drawing|<mc:AlternateContent|<w:pict/.test(r.txt)) return;   // nunca tocar runs con imágenes o cuadros de texto
    const tipo = (r.txt.match(/w:fldCharType="(begin|separate|end)"/) || [])[1];
    if (tipo === 'begin') { pila.push({ instr: '', marcas: [i] }); return; }
    const actual = pila[pila.length - 1];
    if (!actual) return;
    const instr = r.txt.match(/<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/);
    if (instr) { actual.instr += instr[1]; actual.marcas.push(i); return; }
    if (tipo === 'separate') { actual.marcas.push(i); return; }
    if (tipo === 'end') {
      pila.pop(); actual.marcas.push(i);
      if (/^\s*MERGEFIELD\b/i.test(actual.instr)) actual.marcas.forEach(j => borrar.add(j));
    }
  });
  if (!borrar.size) return xml;
  let out = '', pos = 0;
  runs.forEach((r, i) => { if (borrar.has(i)) { out += xml.slice(pos, r.ini); pos = r.fin; } });
  return out + xml.slice(pos);
}

// ---------- Cruce con el parque automotor ----------
/** { PLACA: {direccion, ciudad, correo, celular} } desde la pestaña ParqueAutomotor. */
function contactosParque_() {
  const h = hoja_('ParqueAutomotor', ENC_PARQUE);
  const n = h.getLastRow() - 1, out = {};
  if (n < 1) return out;
  const c = nombre => ENC_PARQUE.indexOf(nombre);
  const iDir = c('Dirección de Residencia'), iCiu = c('Ciudad propietario'), iMail = c('Email'), iMail2 = c('Email Secundario'), iCel = c('Celular'), iTel = c('Teléfono');
  const t = v => String(v === null || v === undefined ? '' : v).trim();
  h.getRange(2, 1, n, ENC_PARQUE.length).getValues().forEach(f => {
    const placa = t(f[0]).toUpperCase();
    if (!placa) return;
    out[placa] = { direccion: t(f[iDir]), ciudad: t(f[iCiu]), correo: t(f[iMail]) || t(f[iMail2]), celular: t(f[iCel]) || t(f[iTel]) };
  });
  return out;
}
function correoValido_(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || '').trim()); }
function titulo_(s) { return String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()); }

// ---------- Registro ----------
const ENC_CARTAS = ['ID', 'Fecha', 'Placa', 'Afiliado', 'Identificación', 'Empresa', 'Tipo', 'Dirección', 'Ciudad', 'Correo', 'Enviada por correo', 'Celular', 'WhatsApp', 'PDF', 'Deuda', 'Periodos vencidos', 'Usuario'];
function leerCartas_() {
  const h = hoja_('Cartas', ENC_CARTAS);
  const n = h.getLastRow() - 1;
  if (n < 1) return [];
  const iso = v => v instanceof Date ? v.toISOString() : String(v || '');
  const porNombre = {}; Object.keys(CARTAS.TIPOS).forEach(t => porNombre[CARTAS.TIPOS[t].nombre] = t);
  return h.getRange(2, 1, n, ENC_CARTAS.length).getValues().filter(f => f[0]).map(f => ({
    id: String(f[0]), fecha: iso(f[1]), placa: String(f[2]).toUpperCase(), nombre: String(f[3] || ''), empresa: String(f[5] || ''), tipo: porNombre[String(f[6] || '')] || 'preaviso',
    direccion: String(f[7] || ''), ciudad: String(f[8] || ''), correo: String(f[9] || ''), enviadaCorreo: iso(f[10]), celular: String(f[11] || ''),
    whatsapp: iso(f[12]), pdf: String(f[13] || ''), valorDeuda: Number(f[14]) || 0, periodos: Number(f[15]) || 0, usuario: String(f[16] || '') }));
}

/** Para la ventana de cartas de la app: plantillas encontradas y datos del cruce por placa. */
function infoCartas_() {
  const pl = plantillas_(), plantillas = {};
  Object.keys(pl).forEach(k => plantillas[k] = pl[k].getName());
  return { ok: true, plantillas: plantillas, carpetaPlantillas: carpetaPlantillas_().getUrl(), carpetaEnviadas: carpetaEnviadas_().getUrl(),
    contactos: contactosParque_(), cartas: leerCartas_(), tipos: Object.keys(CARTAS.TIPOS).map(t => ({ clave: t, nombre: CARTAS.TIPOS[t].nombre })),
    territorial: CARTAS.TERRITORIAL };
}

// ---------- Generación y envío ----------
function cuerpoCorreoCarta_(r, tipo) {
  const p = 'margin:0 0 12px;font:14px/1.5 Arial,sans-serif;color:#1f2937', t = CARTAS.TIPOS[tipo];
  if (tipo === 'requerimiento') return '<div style="max-width:620px">' +
    '<p style="' + p + '">Señor(a) <b>' + esc_(titulo_(r.nombre)) + '</b>,</p>' +
    '<p style="' + p + '">En nombre y por encargo de <b>' + esc_(r.empresa) + '</b>, le enviamos adjunto el <b>requerimiento prejurídico de pago</b> de las obligaciones del vehículo de placa <b>' + esc_(r.placa) + '</b>' +
      (r.valorVencido > 0 ? ', por un valor de <b>' + cop_(r.valorVencido) + '</b>' : '') + '.</p>' +
    '<p style="' + p + '">Cuenta con <b>cinco (5) días hábiles</b> desde el recibo de esta comunicación para realizar el pago o presentar los soportes o una propuesta de pago por escrito, respondiendo este correo o en ' + esc_(CARTAS.COLREC.direccion) + ' (9:00 a.m. a 4:00 p.m.).</p>' +
    '<p style="' + p + '">Atentamente,<br><b>' + esc_(titulo_(CARTAS.COLREC.firmante)) + '</b><br>Consorcio Legal de Recaudo COLREC S.A.S.<br>' + CONFIG.CORREO_CARTERA + '</p></div>';
  return '<div style="max-width:620px">' +
    '<p style="' + p + '">Señor(a) <b>' + esc_(titulo_(r.nombre)) + '</b>,</p>' +
    (t.pedirFirma
      ? '<p style="' + p + '">Adjuntamos el documento de <b>terminación del contrato de vinculación por mutuo acuerdo</b> del vehículo de placa <b>' + esc_(r.placa) + '</b> con <b>' + esc_(r.empresa) + '</b>, para radicar ante el Ministerio de Transporte.</p>' +
        '<p style="' + p + '">Le solicitamos revisarlo, firmarlo y devolverlo respondiendo este correo, o acercarse a nuestras oficinas para la firma.</p>'
      : '<p style="' + p + '">Adjuntamos la comunicación de <b>' + esc_(t.nombre.toLowerCase()) + '</b> del vehículo de placa <b>' + esc_(r.placa) + '</b>, emitida por <b>' + esc_(r.empresa) + '</b>.</p>' +
        (r.valorVencido > 0 ? '<p style="' + p + '">Según nuestros registros, el vehículo presenta <b>' + (r.periodosVencidos || 0) + ' periodo(s) vencido(s)</b> por un valor de <b>' + cop_(r.valorVencido) + '</b>.</p>' : '') +
        '<p style="' + p + '">Le solicitamos leer la carta adjunta y comunicarse con nosotros respondiendo este correo o al +57 601 5730521.</p>') +
    '<p style="' + p + '">Atentamente,<br><b>Área Jurídica</b><br>' + esc_(r.empresa) + '<br>' + CONFIG.CORREO_CARTERA + '</p></div>';
}
function reemplazarEnDoc_(doc, valores) {
  const secciones = [];
  const padre = doc.getBody().getParent();
  for (let i = 0; i < padre.getNumChildren(); i++) secciones.push(padre.getChild(i));
  const enTodo = (patron, valor) => secciones.forEach(s => { try { s.replaceText(patron, String(valor).replace(/\$/g, '\\$')); } catch (e) {} });
  // «Direccion»,«Ciudad» juntos: si falta uno no queda la coma suelta
  enTodo('«\\s*Direcci[oó]n\\s*»\\s*,\\s*«\\s*Ciudad\\s*»', [valores.Direccion, valores.Ciudad].filter(String).join(', '));
  Object.keys(valores).forEach(k => enTodo('«\\s*' + (k === 'Direccion' ? 'Direcci[oó]n' : k) + '\\s*»', valores[k]));
}

/** 1250000 -> 'UN MILLÓN DOSCIENTOS CINCUENTA MIL' (pesos colombianos, sin decimales) */
function numeroEnLetras_(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (n === 0) return 'CERO';
  const U = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE',
    'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO',
    'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
  const D = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
  const C = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];
  const menorMil = x => {
    if (x === 100) return 'CIEN';
    const c = Math.floor(x / 100), r = x % 100;
    const dec = r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' Y ' + U[r % 10] : '');
    return [C[c], dec].filter(String).join(' ');
  };
  const partes = [];
  const millones = Math.floor(n / 1e6), miles = Math.floor((n % 1e6) / 1000), resto = n % 1000;
  if (millones) partes.push(millones === 1 ? 'UN MILLÓN' : (millones >= 1000 ? numeroEnLetras_(millones) : menorMil(millones)) + ' MILLONES');
  if (miles) partes.push(miles === 1 ? 'MIL' : menorMil(miles) + ' MIL');
  if (resto) partes.push(menorMil(resto));
  // "un millón de pesos" / "dos millones de pesos" cuando no hay miles ni unidades
  return partes.join(' ') + (millones && !miles && !resto ? ' DE' : '');
}

/** Crea el PDF de una placa. Devuelve { archivo (File), blob }. */
function cedula_(s) { const d = String(s || '').replace(/\D/g, ''); return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(s || ''); }
function crearPdfCarta_(r, contacto, plantillaId, tipo) {
  tipo = tipoCarta_(tipo);
  const enviadas = subcarpeta_(carpetaEnviadas_(), r.empresa || 'Sin empresa');
  const nombre = CARTAS.TIPOS[tipo].nombre + ' - ' + r.placa + ' - ' + titulo_(r.nombre) + ' - ' + hoyISO_();
  const copia = DriveApp.getFileById(plantillaId).makeCopy('tmp ' + nombre, enviadas);
  try {
    const doc = DocumentApp.openById(copia.getId());
    const valor = Math.round(Number(r.valorVencido) || 0), per = Number(r.periodosVencidos) || 0, C = CARTAS.COLREC;
    const correo = correoValido_(r.correo) ? String(r.correo).trim() : correoValido_(contacto.correo) ? String(contacto.correo).trim() : '';
    reemplazarEnDoc_(doc, { Fecha: fechaLarga_(), Propietario: String(r.nombre || '').toUpperCase(), Placa: r.placa,
      Direccion: String(contacto.direccion || '').toUpperCase(), Ciudad: String(contacto.ciudad || '').toUpperCase(),
      Cedula: cedula_(r.identificacion), Territorial: CARTAS.TERRITORIAL[claveEmpresa_(r.empresa)] || '____________________',
      // Requerimiento prejurídico (COLREC)
      Correo: correo || 'No registra', Celular: String(r.celular || contacto.celular || '').trim() || 'No registra',
      Empresa: String(r.empresa || '').toUpperCase(), NitEmpresa: CARTAS.NIT[claveEmpresa_(r.empresa)] || '____________',
      Valor: String(valor).replace(/\B(?=(\d{3})+(?!\d))/g, '.'), ValorLetras: numeroEnLetras_(valor) + ' PESOS',
      // "16 periodos vencidos desde 03/10/2025" (fin del último periodo pagado)
      Periodo: per + ' periodo' + (per === 1 ? '' : 's') + ' vencido' + (per === 1 ? '' : 's') + ((String(r.ultimoPeriodo || '').match(/\d{1,2}\/\d{1,2}\/\d{4}/g) || []).slice(-1).map(d => ' desde ' + d)[0] || ''),
      Firmante: C.firmante, CCFirmante: C.cedula ? 'C.C. No. ' + cedula_(C.cedula) : '', Cargo: C.cargo });
    doc.saveAndClose();
    const blob = copia.getAs('application/pdf').setName(nombre + '.pdf');
    const archivo = enviadas.createFile(blob);
    if (CARTAS.COMPARTIR_ENLACE) { try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { console.warn('No se pudo compartir con enlace (política del dominio)', e); } }
    return { archivo: archivo, blob: blob };
  } finally { copia.setTrashed(true); }
}

/**
 * p = { placas:[...], tipo:'preaviso'|'aviso'|'mutuo', enviarCorreo:true|false, usuario }
 * Procesa en orden hasta SEGUNDOS_MAX y devuelve lo hecho y lo que quedó pendiente.
 */
function generarCartas_(p) {
  const inicio = Date.now();
  const placas = (p.placas || []).map(x => String(x).toUpperCase().trim()).filter(String);
  if (!placas.length) throw new Error('No hay placas seleccionadas');
  const regs = {}; leerCartera_().forEach(r => regs[r.placa] = r);
  const contactos = contactosParque_(), pl = plantillas_(), estados = leerEstados_();
  const docs = {}, hechas = [], errores = [], pendientes = [];
  const h = hoja_('Cartas', ENC_CARTAS);
  const usuario = p.usuario || CONFIG.CORREO_CARTERA;
  const tipo = tipoCarta_(p.tipo), T = CARTAS.TIPOS[tipo];
  placas.forEach(placa => {
    if (Date.now() - inicio > CARTAS.SEGUNDOS_MAX * 1000) { pendientes.push(placa); return; }
    try {
      const r = regs[placa];
      if (!r) throw new Error('no está en el reporte de cartera');
      const k = clavePlantilla_(pl, tipo, r.empresa);
      if (!pl[k]) throw new Error('no hay plantilla de ' + T.nombre.toLowerCase() + ' para la empresa ' + r.empresa);
      if (!docs[k]) docs[k] = docPlantilla_(pl[k]);
      const c = contactos[placa] || {};
      const correo = correoValido_(r.correo) ? String(r.correo).trim() : correoValido_(c.correo) ? String(c.correo).trim() : '';
      const celular = String(r.celular || c.celular || '').trim();
      const pdf = crearPdfCarta_(r, c, docs[k], tipo);
      let enviada = '';
      if (p.enviarCorreo && correo) {
        const asunto = T.asunto.replace('{placa}', r.placa).replace('{empresa}', r.empresa);
        const op = { htmlBody: cuerpoCorreoCarta_(r, tipo), attachments: [pdf.blob], name: T.remitente || r.empresa + ' - Jurídico', replyTo: CONFIG.CORREO_CARTERA };
        if (CARTAS.CC) op.cc = CARTAS.CC;
        MailApp.sendEmail(correo, asunto, 'Adjuntamos el documento de ' + T.nombre.toLowerCase() + ' del vehículo ' + r.placa + '.', op);
        enviada = new Date();
      }
      const id = 'CT' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const url = pdf.archivo.getUrl();
      h.appendRow([id, new Date(), placa, r.nombre, r.identificacion, r.empresa, T.nombre, c.direccion || '', c.ciudad || '', correo, enviada, celular, '', url,
        Number(r.valorVencido) || 0, Number(r.periodosVencidos) || 0, usuario]);
      guardarGestion_({ id: 'GE' + id, fecha: new Date().toISOString(), placa: placa, nombre: r.nombre, empresa: r.empresa, medio: 'Notificación escrita',
        resultado: enviada ? 'Carta enviada por correo' : 'Carta generada', valorDeuda: r.valorVencido, periodos: r.periodosVencidos, usuario: usuario,
        nota: T.nombre + (enviada ? ' enviada a ' + correo : correo ? ' (sin enviar por correo)' : ' (el afiliado no tiene correo)') +
          (c.direccion ? ' · Dirección: ' + c.direccion + (c.ciudad ? ', ' + c.ciudad : '') : ' · sin dirección en el parque automotor'),
        mensaje: 'Carta: ' + url });
      const estAct = (estados[placa] || {}).estado || 'activo';
      if (CARTAS.CAMBIAR_ESTADO && T.estado === 'notificado' && estAct === 'activo') guardarEstadoPlaca_({ placa: placa, estado: 'notificado', usuario: usuario });
      if (CARTAS.CAMBIAR_ESTADO && T.estado === 'desvinculacion' && (estAct === 'activo' || estAct === 'notificado')) guardarEstadoPlaca_({ placa: placa, estado: 'desvinculacion', usuario: usuario });
      hechas.push({ id: id, tipo: tipo, placa: placa, pdf: url, correo: correo, enviadaCorreo: !!enviada, celular: celular, direccion: c.direccion || '', ciudad: c.ciudad || '' });
    } catch (e) {
      console.warn('Carta ' + placa, e);
      errores.push({ placa: placa, error: String(e && e.message || e) });
    }
  });
  tocarVersion_();
  return { ok: true, hechas: hechas, errores: errores, pendientes: pendientes };
}

/**
 * Paso 3 (después del WhatsApp): envía por correo cartas ya generadas, con su mismo PDF.
 * p = { ids:[id de la pestaña Cartas], usuario }
 */
function enviarCorreoCartas_(p) {
  const inicio = Date.now(), ids = (p.ids || []).map(String);
  if (!ids.length) throw new Error('No hay cartas para enviar');
  const h = hoja_('Cartas', ENC_CARTAS), n = h.getLastRow() - 1;
  const filas = n > 0 ? h.getRange(2, 1, n, ENC_CARTAS.length).getValues() : [];
  const col = nombre => ENC_CARTAS.indexOf(nombre);
  const regs = {}; leerCartera_().forEach(r => regs[r.placa] = r);
  const porNombre = {}; Object.keys(CARTAS.TIPOS).forEach(t => porNombre[CARTAS.TIPOS[t].nombre] = t);
  const usuario = p.usuario || CONFIG.CORREO_CARTERA, hechas = [], errores = [], pendientes = [];
  ids.forEach(id => {
    if (Date.now() - inicio > CARTAS.SEGUNDOS_MAX * 1000) { pendientes.push(id); return; }
    const i = filas.findIndex(f => String(f[0]) === id);
    try {
      if (i < 0) throw new Error('carta no encontrada');
      const f = filas[i], placa = String(f[col('Placa')]).toUpperCase();
      if (f[col('Enviada por correo')]) { hechas.push({ id: id, placa: placa, yaEnviada: true }); return; }
      const correo = String(f[col('Correo')] || '').trim();
      if (!correoValido_(correo)) throw new Error('sin correo válido');
      const tipo = porNombre[String(f[col('Tipo')])] || 'preaviso', T = CARTAS.TIPOS[tipo];
      const r = regs[placa] || { placa: placa, nombre: f[col('Afiliado')], empresa: f[col('Empresa')], valorVencido: Number(f[col('Deuda')]) || 0, periodosVencidos: Number(f[col('Periodos vencidos')]) || 0 };
      const url = String(f[col('PDF')] || ''), m = url.match(/\/d\/([-\w]+)/) || url.match(/[?&]id=([-\w]+)/);
      if (!m) throw new Error('la carta no tiene PDF');
      const blob = DriveApp.getFileById(m[1]).getBlob();
      const op = { htmlBody: cuerpoCorreoCarta_(r, tipo), attachments: [blob], name: T.remitente || r.empresa + ' - Jurídico', replyTo: CONFIG.CORREO_CARTERA };
      if (CARTAS.CC) op.cc = CARTAS.CC;
      MailApp.sendEmail(correo, T.asunto.replace('{placa}', placa).replace('{empresa}', r.empresa), 'Adjuntamos el documento de ' + T.nombre.toLowerCase() + ' del vehículo ' + placa + '.', op);
      const ahora = new Date();
      h.getRange(i + 2, col('Enviada por correo') + 1).setValue(ahora);
      guardarGestion_({ id: 'GM' + id, fecha: ahora.toISOString(), placa: placa, nombre: r.nombre, empresa: r.empresa, medio: 'Correo', resultado: 'Carta enviada por correo',
        valorDeuda: r.valorVencido, periodos: r.periodosVencidos, usuario: usuario, nota: T.nombre + ' enviada a ' + correo, mensaje: 'Carta: ' + f[col('PDF')] });
      hechas.push({ id: id, placa: placa, fecha: ahora.toISOString() });
    } catch (e) { errores.push({ id: id, placa: i >= 0 ? String(filas[i][col('Placa')]) : '', error: String(e && e.message || e) }); }
  });
  tocarVersion_();
  return { ok: true, hechas: hechas, errores: errores, pendientes: pendientes };
}

/** La app abrió el WhatsApp de una carta: se marca la fecha (la gestión la registra la app). */
function marcarWhatsappCarta_(p) {
  const h = hoja_('Cartas', ENC_CARTAS);
  const n = h.getLastRow() - 1;
  const ids = n > 0 ? h.getRange(2, 1, n, 1).getValues().map(f => String(f[0])) : [];
  const i = ids.indexOf(String(p.id || ''));
  if (i < 0) throw new Error('Carta no encontrada');
  h.getRange(i + 2, ENC_CARTAS.indexOf('WhatsApp') + 1).setValue(new Date());
  tocarVersion_();
  return { ok: true };
}

// ---------- Para probar desde el editor ----------
/** Genera la carta de una placa SIN enviarla y deja el enlace en el registro de ejecución. */
function probarCarta() {
  const PLACA = '';   // opcional: escribir una placa, p.ej. 'ABC123'; vacío = la primera con deuda
  const regs = leerCartera_();
  const r = PLACA ? regs.filter(x => x.placa === PLACA)[0] : regs.filter(x => x.periodosVencidos > 0)[0];
  if (!r) throw new Error('No hay cartera cargada (o la placa no está)');
  const TIPO = 'preaviso';   // 'preaviso' | 'mutuo' | 'requerimiento'
  const pl = plantillas_(), k = clavePlantilla_(pl, TIPO, r.empresa);
  console.log('Plantillas encontradas: ' + Object.keys(pl).map(x => x + ' <- ' + pl[x].getName()).join(' | ') + '  — carpeta: ' + carpetaPlantillas_().getUrl());
  if (!pl[k]) throw new Error('Falta la plantilla ' + k + ' en ' + carpetaPlantillas_().getUrl());
  const pdf = crearPdfCarta_(r, contactosParque_()[r.placa] || {}, docPlantilla_(pl[k]), TIPO);
  pdf.archivo.setName('PRUEBA - ' + pdf.archivo.getName());
  console.log('Carta de prueba (' + TIPO + ', ' + r.placa + ', ' + r.empresa + ', sin enviar): ' + pdf.archivo.getUrl());
}
