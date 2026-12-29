// =====================================================================
// CARTAS A AFILIADOS — cruce de correspondencia por empresa de afiliación
// ---------------------------------------------------------------------
// Cruce: cartera (placa, deuda, periodos, correo, celular) + parque automotor
// (dirección y ciudad del propietario) + plantilla Word de la empresa.
// El backend (Cartas.gs, juridico@) llena la carta, la deja en PDF en Drive,
// la envía al correo del afiliado y la registra como gestión. Desde aquí se
// abre el WhatsApp de cada afiliado con el mensaje y el enlace a su carta
// (se envía con un clic en WhatsApp: semiautomático) y queda registrado.
// Depende de cartera.js y gestiones.js.
// =====================================================================

let cartasAfiliados = [];
try{ const c=localStorage.getItem('sc_cartas_v1'); if(c){ const p=JSON.parse(c); if(Array.isArray(p)) cartasAfiliados=p; } }catch(e){}
function guardarCartasLS(){ try{ localStorage.setItem('sc_cartas_v1',JSON.stringify(cartasAfiliados)); }catch(e){} }
function aplicarCartasBackend(lista){
  if(!Array.isArray(lista)) return;
  // un WhatsApp marcado aquí que el backend aún no confirma se conserva
  const wa=new Map(cartasAfiliados.filter(c=>c.whatsapp).map(c=>[c.id,c.whatsapp]));
  cartasAfiliados=lista.map(c=>(!c.whatsapp&&wa.has(c.id))?{...c,whatsapp:wa.get(c.id)}:c);
  guardarCartasLS();
}

const _lsGet=(k,d)=>{ try{ const v=localStorage.getItem(k); return v===null?d:v; }catch(e){ return d; } };
const _lsSet=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };

// Tipos de carta (las plantillas Word de cada tipo y empresa están en la carpeta de Drive de juridico@)
const TIPOS_CARTA = {
  preaviso:{ t:'Preaviso de desvinculación', corto:'Preaviso' },
  mutuo:{ t:'Terminación de mutuo acuerdo', corto:'Terminación', ayuda:'después del preaviso, si no hubo pago · para firmar y radicar ante MinTransporte' },
  requerimiento:{ t:'Requerimiento prejurídico', corto:'Requerimiento', ayuda:'cobro a nombre de COLREC · 5 días hábiles para pagar · no cambia el estado', general:true }
};
const MSG_WA_DEF = {
  preaviso:'Cordial saludo, {nombre}.\n\nLe escribimos del área jurídica de {empresa} respecto al vehículo de placa {placa}. Le enviamos la comunicación de preaviso de desvinculación{correo}. Puede verla aquí:\n{enlace}\n\nSegún nuestros registros, el vehículo presenta {periodos} periodo(s) vencido(s) por {valor}. Le agradecemos comunicarse con nosotros a la mayor brevedad.\n\nÁrea Jurídica – {empresa}',
  aviso:'Cordial saludo, {nombre}.\n\nLe escribimos del área jurídica de {empresa} respecto al vehículo de placa {placa}. Vencido el plazo del preaviso sin que se registre el pago, le enviamos el aviso de desvinculación{correo}. Puede verlo aquí:\n{enlace}\n\nEl vehículo presenta {periodos} periodo(s) vencido(s) por {valor}. Si desea evitar la desvinculación, comuníquese con nosotros de inmediato.\n\nÁrea Jurídica – {empresa}',
  requerimiento:'Cordial saludo, {nombre}.\n\nLe escribimos de COLREC – Consorcio Legal de Recaudo, en nombre de {empresa}, respecto al vehículo de placa {placa}. Le enviamos el requerimiento prejurídico de pago{correo} por {valor} ({periodos} periodo(s) vencido(s)). Puede verlo aquí:\n{enlace}\n\nCuenta con cinco (5) días hábiles para realizar el pago o presentar una propuesta de pago por escrito. Con gusto le atendemos para normalizar la obligación.\n\nCOLREC – Consorcio Legal de Recaudo',
  mutuo:'Cordial saludo, {nombre}.\n\nLe escribimos del área jurídica de {empresa} respecto al vehículo de placa {placa}. Vencido el plazo del preaviso sin que se registre el pago, le enviamos el documento de terminación del contrato de vinculación por mutuo acuerdo{correo}, para su firma y radicación ante el Ministerio de Transporte. Puede verlo aquí:\n{enlace}\n\nQuedamos atentos para coordinar la firma.\n\nÁrea Jurídica – {empresa}'
};
const tipoCartaActual = () => { const t=_lsGet('sc_cartas_tipo','preaviso'); return TIPOS_CARTA[t]?t:'preaviso'; };
const tipoDe = c => TIPOS_CARTA[c&&c.tipo]?c.tipo:'preaviso';
const msgWaDe = t => _lsGet('sc_cartas_wa_'+t, t==='preaviso'?_lsGet('sc_cartas_wa',MSG_WA_DEF.preaviso):MSG_WA_DEF[t]);

let _cartasInfo=null, _cartasSel=new Set(), _cartasOcupado=false, _cartasProgreso='';
const DIAS_CARTA_RECIENTE=30;

// misma regla que el backend (Cartas.gs > claveEmpresa_)
function claveEmpresaCarta(s){
  return normalizarTexto(s).replace(/\.(docx?|pdf)$/,'').replace(/preaviso|aviso|desvinculacion|terminacion|mutuo|acuerdo|requerimiento|prejuridico|de pago|modelo|plantilla|empresa de transporte/g,' ')
    .replace(/(^|[^a-z])transport(e|es)?(?=[^a-z]|$)/g,' ').replace(/[^a-z]/g,'').replace(/sas$/,'');
}
function cartasDePlaca(placa,tipo){ return cartasAfiliados.filter(c=>c.placa===placa&&(!tipo||tipoDe(c)===tipo)).sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))); }
function ultimaCarta(placa,tipo){ return cartasDePlaca(placa,tipo||tipoCartaActual())[0]||null; }
function cartaReciente(placa,tipo){ const c=ultimaCarta(placa,tipo); return !!(c&&c.fecha&&(Date.now()-new Date(c.fecha).getTime())<DIAS_CARTA_RECIENTE*864e5); }
const diasDesde = iso => Math.floor((Date.now()-new Date(iso).getTime())/864e5);
/** Aviso: tiene preaviso de hace al menos N días y la deuda no bajó desde entonces (no hubo pago). */
function estadoAviso(r){
  const pre=ultimaCarta(r.placa,'preaviso'); if(!pre||!pre.fecha) return {ok:false, motivo:'sin preaviso'};
  const d=diasDesde(pre.fecha), min=_filtrosCartas().dias;
  if(d<min) return {ok:false, motivo:`preaviso hace ${d} día(s)`, pre};
  const antes=Number(pre.valorDeuda)||0, hoy=Number(r.valorVencido)||0;
  if(hoy<=0) return {ok:false, motivo:'ya no tiene deuda', pre};
  if(antes>0&&hoy<antes) return {ok:false, motivo:`abonó ${fmtCOP(antes-hoy)} desde el preaviso`, pre};
  return {ok:true, pre, dias:d};
}
function contactoCarta(r){
  const info=_cartasInfo&&_cartasInfo.contactos||{}, c=info[r.placa]||{};
  const ok=s=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s||'').trim());
  return { direccion:c.direccion||'', ciudad:c.ciudad||'', correo:ok(r.correo)?String(r.correo).trim():ok(c.correo)?String(c.correo).trim():'', celular:r.celular||c.celular||'', enParque:!!info[r.placa] };
}
function telWhatsapp(cel){ let t=String(cel||'').replace(/\D/g,''); if(t.length===10&&t[0]==='3') t='57'+t; return t.length>=11?t:''; }
// la plantilla de la empresa o, para tipos generales (requerimiento COLREC), la única 'tipo:*'
const plantillaDe = (tipo,empresa) => { const p=(_cartasInfo&&_cartasInfo.plantillas)||{}; return p[tipo+':'+claveEmpresaCarta(empresa)]||p[tipo+':*']||''; };
const tienePlantilla = (r,tipo) => !!plantillaDe(tipo||tipoCartaActual(), r.empresa);

// ---------- Selección (por periodos vencidos y empresa) ----------
function _filtrosCartas(){
  return { min:Math.max(1,Number(_lsGet('sc_cartas_min','3'))||3), dias:Math.max(0,Number(_lsGet('sc_cartas_dias','5'))||0), empresa:_lsGet('sc_cartas_empresa',''), todas:_lsGet('sc_cartas_todas','')==='1' };
}
function excluidaPorDefecto(r){
  const e=estadoPlacaDe(r.placa), tipo=tipoCartaActual();
  if(e==='radicado'||(e==='desvinculacion'&&tipo==='preaviso')) return 'en '+ESTADOS_PLACA[e].t.toLowerCase();
  if(cartaReciente(r.placa,tipo)) return TIPOS_CARTA[tipo].corto.toLowerCase()+' en los últimos '+DIAS_CARTA_RECIENTE+' días';
  if(tipo==='mutuo'){ const a=estadoAviso(r); if(!a.ok) return a.motivo; }
  return '';
}
function cumpleFiltroBase(r,f){
  if(f.empresa&&r.empresa!==f.empresa) return false;
  if(tipoCartaActual()==='mutuo') return !!ultimaCarta(r.placa,'preaviso');   // el aviso solo aplica a quien ya tuvo preaviso
  return (Number(r.periodosVencidos)||0)>=f.min;
}
function placasParaCartas(){
  const f=_filtrosCartas();
  return cartera.registros.filter(r=>cumpleFiltroBase(r,f)&&(f.todas||!excluidaPorDefecto(r)))
    .sort((a,b)=>String(a.empresa).localeCompare(String(b.empresa))||(b.periodosVencidos-a.periodosVencidos)||(b.valorVencido-a.valorVencido));
}
function seleccionPorDefecto(){ _cartasSel=new Set(placasParaCartas().filter(r=>tienePlantilla(r)&&!excluidaPorDefecto(r)).map(r=>r.placa)); }

// ---------- Ventana ----------
async function abrirCartas(){
  if(!cartera.registros.length) return mostrarToast('Primero carga la cartera','error');
  if(!CARTERA_BACKEND_ACTIVO) return mostrarToast('Las cartas se generan y envían desde juridico@: conecta el backend de cartera','error');
  _cartasInfo=null; _cartasProgreso='';
  abrirModalCartera('✉️ Cartas a afiliados', '<div class="cartas-cargando">Consultando plantillas y cruzando con el parque automotor…</div>');
  document.getElementById('modalCartera').classList.add('modal-cartas');
  try{
    const info=await llamarBackendCartera({accion:'infoCartas'});
    _cartasInfo=info; aplicarCartasBackend(info.cartas);
  }catch(e){
    const msg=/accion desconocida/.test(e.message)?'El backend aún no tiene el módulo de cartas: agrega Cartas.gs y el Cartera.gs actualizado al proyecto de juridico@ y publica una versión nueva (ver CARTERA_SETUP.md).':e.message;
    document.getElementById('modalCarteraContenido').innerHTML=`<div class="cartas-aviso">${esc(msg)}</div>`; return;
  }
  seleccionPorDefecto(); renderCartas();
  refrescarWa();
}
function cambiarFiltroCartas(campo,valor){
  _lsSet('sc_cartas_'+campo, campo==='todas'?(valor?'1':''):String(valor));
  if(campo==='tipo') _lsSet('sc_cartas_todas','');
  seleccionPorDefecto(); renderCartas();
}
function toggleCarta(placa,on){
  on?_cartasSel.add(placa):_cartasSel.delete(placa); renderPieCartas();
  const t=document.getElementById('cartasTodas'), sel=placasParaCartas().filter(r=>tienePlantilla(r));
  if(t) t.checked=sel.length>0&&sel.every(r=>_cartasSel.has(r.placa));
}
function toggleTodasCartas(on){ placasParaCartas().filter(r=>tienePlantilla(r)).forEach(r=>on?_cartasSel.add(r.placa):_cartasSel.delete(r.placa)); renderCartas(); }

function renderCartas(){
  const cont=document.getElementById('modalCarteraContenido'); if(!cont||!_cartasInfo||!document.getElementById('modalCartera').classList.contains('modal-cartas')) return;
  const f=_filtrosCartas(), tipo=tipoCartaActual(), lista=placasParaCartas(), conPlantilla=lista.filter(r=>tienePlantilla(r));
  const empresas=[...new Set(cartera.registros.map(r=>r.empresa).filter(Boolean))].sort();
  const porEmp={};
  lista.forEach(r=>{ const c=contactoCarta(r), e=porEmp[r.empresa]||(porEmp[r.empresa]={n:0,v:0,sinCorreo:0,sinDir:0,sinCel:0,plantilla:tienePlantilla(r)});
    e.n++; e.v+=Number(r.valorVencido)||0; if(!c.correo) e.sinCorreo++; if(!c.direccion) e.sinDir++; if(!telWhatsapp(c.celular)) e.sinCel++; });
  const faltan=TIPOS_CARTA[tipo].general?(plantillaDe(tipo,'')?[]:['COLREC']):empresas.filter(e=>!plantillaDe(tipo,e));
  const prefijo={preaviso:'PREAVISO DESVINCULACION',aviso:'AVISO DESVINCULACION',mutuo:'TERMINACION MUTUO ACUERDO',requerimiento:'REQUERIMIENTO PREJURIDICO DE PAGO'}[tipo];
  const scroll=(cont.querySelector('.cartas-tabla-wrap')||{}).scrollTop||0;
  cont.innerHTML=`
    <div class="cartas-tipos">${Object.keys(TIPOS_CARTA).map(t=>`<button class="cartas-tipo ${t===tipo?'activo':''}" onclick="cambiarFiltroCartas('tipo','${t}')" ${_cartasOcupado?'disabled':''}><b>${esc(TIPOS_CARTA[t].t)}</b>${TIPOS_CARTA[t].ayuda?`<span>${esc(TIPOS_CARTA[t].ayuda)}</span>`:''}</button>`).join('')}</div>
    <div id="cartasWa" class="wa-panel"></div>
    <div class="cartas-filtros">
      ${tipo==='mutuo'
        ?`<label>Días desde el preaviso ≥ <input type="number" min="0" max="90" value="${f.dias}" onchange="cambiarFiltroCartas('dias',this.value)" class="cartas-num"></label><span class="td-sub">y sin pago (la deuda no bajó desde el preaviso)</span>`
        :`<label>Periodos vencidos ≥ <input type="number" min="1" max="60" value="${f.min}" onchange="cambiarFiltroCartas('min',this.value)" class="cartas-num"></label>`}
      <label>Empresa <select onchange="cambiarFiltroCartas('empresa',this.value)"><option value="">Todas</option>${empresas.map(e=>`<option ${e===f.empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label>
      <label class="cartas-check"><input type="checkbox" ${f.todas?'checked':''} onchange="cambiarFiltroCartas('todas',this.checked)"> Mostrar también las que no aplican hoy (con carta reciente, radicadas${tipo==='mutuo'?', con abono o sin cumplir el plazo':''})</label>
      <span class="cartas-links"><a href="${esc(_cartasInfo.carpetaPlantillas)}" target="_blank" rel="noopener">📁 Plantillas</a> · <a href="${esc(_cartasInfo.carpetaEnviadas)}" target="_blank" rel="noopener">📁 Cartas enviadas</a></span>
    </div>
    ${faltan.length?`<div class="cartas-aviso">Falta la plantilla de <b>${esc(TIPOS_CARTA[tipo].t.toLowerCase())}</b> de: <b>${faltan.map(esc).join(', ')}</b>. Sube el Word a la carpeta <a href="${esc(_cartasInfo.carpetaPlantillas)}" target="_blank" rel="noopener">📁 Plantillas</a> con un nombre como <b>${esc(prefijo)} ${esc(faltan[0])}.docx</b>.</div>`:''}
    <table class="cartas-resumen"><thead><tr><th>Empresa (plantilla)</th><th class="num">Placas</th><th class="num">Deuda</th><th class="num">Sin correo</th><th class="num">Sin dirección</th><th class="num">Sin celular</th></tr></thead><tbody>
      ${Object.keys(porEmp).sort().map(e=>{const x=porEmp[e];return `<tr><td>${x.plantilla?'✅':'⛔'} ${esc(e)}</td><td class="num">${x.n}</td><td class="num">${fmtCOP(x.v)}</td><td class="num ${x.sinCorreo?'warn':''}">${x.sinCorreo}</td><td class="num ${x.sinDir?'warn':''}">${x.sinDir}</td><td class="num ${x.sinCel?'warn':''}">${x.sinCel}</td></tr>`;}).join('')||'<tr><td colspan="6" class="td-sub">Ninguna placa cumple el filtro</td></tr>'}
    </tbody></table>
    <details class="cartas-wa-plantilla"><summary>💬 Texto del WhatsApp para ${esc(TIPOS_CARTA[tipo].t.toLowerCase())} (editable)</summary>
      <textarea id="cartasMsgWa" class="gest-mensaje" rows="7" onchange="_lsSet('sc_cartas_wa_${tipo}',this.value)">${esc(msgWaDe(tipo))}</textarea>
      <div class="td-sub">Campos: {nombre} {empresa} {placa} {enlace} {periodos} {valor} {correo}. <button class="link-btn" onclick="document.getElementById('cartasMsgWa').value=MSG_WA_DEF['${tipo}'];_lsSet('sc_cartas_wa_${tipo}',MSG_WA_DEF['${tipo}'])">Restaurar</button></div>
    </details>
    <div class="cartas-tabla-wrap"><table class="cartas-tabla"><thead><tr>
      <th><input type="checkbox" id="cartasTodas" title="Seleccionar todas" ${conPlantilla.length&&conPlantilla.every(r=>_cartasSel.has(r.placa))?'checked':''} ${_cartasOcupado?'disabled':''} onchange="toggleTodasCartas(this.checked)"></th>
      <th>Placa</th><th>Afiliado / empresa</th><th class="num">Per.</th><th class="num">Deuda</th><th>Dirección (parque)</th><th>Correo / celular</th><th>${tipo==='mutuo'?'Preaviso / terminación':'Última carta ('+esc(TIPOS_CARTA[tipo].corto.toLowerCase())+')'}</th><th></th></tr></thead><tbody>
      ${lista.map(filaCarta).join('')||`<tr><td colspan="9" class="td-sub" style="padding:14px">${tipo==='mutuo'?'Ninguna placa con preaviso vencido y sin pago.':'Ninguna placa con esos periodos vencidos.'}</td></tr>`}
    </tbody></table></div>
    <div id="cartasProgreso" class="cartas-progreso">${esc(_cartasProgreso)}</div>`;
  const w=cont.querySelector('.cartas-tabla-wrap'); if(w) w.scrollTop=scroll;
  renderPanelWa();
  renderPieCartas();
}
function filaCarta(r){
  const c=contactoCarta(r), u=ultimaCarta(r.placa), pl=tienePlantilla(r), excl=excluidaPorDefecto(r), tipo=tipoCartaActual();
  const pre=tipo==='mutuo'?ultimaCarta(r.placa,'preaviso'):null;
  const tel=telWhatsapp(c.celular);
  return `<tr class="${excl?'fila-excluida':''}">
    <td><input type="checkbox" ${_cartasSel.has(r.placa)?'checked':''} ${pl&&!_cartasOcupado?'':'disabled'} onchange="toggleCarta('${esc(r.placa)}',this.checked)" title="${pl?'':'Sin plantilla para esta empresa'}"></td>
    <td><b>${esc(r.placa)}</b><div class="td-sub">${esc(ESTADOS_PLACA[estadoPlacaDe(r.placa)].t)}${excl?' · '+esc(excl):''}</div></td>
    <td>${esc(r.nombre)}<div class="td-sub">${esc(r.empresa)}</div></td>
    <td class="num">${Number(r.periodosVencidos)||0}</td>
    <td class="num">${fmtCOP(r.valorVencido)}</td>
    <td>${c.direccion?esc(c.direccion)+(c.ciudad?`<div class="td-sub">${esc(c.ciudad)}</div>`:''):`<span class="warn">${c.enParque?'Sin dirección':'No está en el parque'}</span>`}</td>
    <td>${c.correo?esc(c.correo):'<span class="warn">Sin correo</span>'}<div class="td-sub">${tel?esc(c.celular):'<span class="warn">Sin celular válido</span>'}</div></td>
    <td>${pre?`<div class="td-sub">Preaviso ${esc(fmtFechaHora(pre.fecha).slice(0,10))} (hace ${diasDesde(pre.fecha)} d) · deuda entonces ${fmtCOP(pre.valorDeuda)}</div>`:''}${u?`${tipo==='mutuo'?'Terminación ':''}${esc(fmtFechaHora(u.fecha).slice(0,10))}<div class="td-sub">${u.pdf?`<a href="${esc(u.pdf)}" target="_blank" rel="noopener">📄 PDF</a> · `:''}${u.enviadaCorreo?'✉️ enviada':'✉️ no enviada'} · ${textoWaCarta(u)}</div>`:(pre?'':'<span class="td-sub">—</span>')}</td>
    <td>${u&&u.pdf&&tel?`<button class="btn-notif btn-wa" onclick="whatsappCarta('${esc(u.id)}')" ${_cartasOcupado?'disabled':''} title="Abre WhatsApp con el mensaje y el enlace de la carta">💬</button>`:''}</td>
  </tr>`;
}
// Cartas del tipo actual de los últimos 30 días sin WhatsApp (aunque ya no salgan en la lista por tener carta reciente)
function pendientesWhatsapp(){
  const tipo=tipoCartaActual(), emp=_filtrosCartas().empresa, vistas=new Set();
  return cartasAfiliados.filter(c=>tipoDe(c)===tipo).sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))).filter(c=>{
    if(vistas.has(c.placa)) return false; vistas.add(c.placa);           // solo la más reciente de cada placa
    const r=cartera.registros.find(x=>x.placa===c.placa)||{};
    if(emp&&(r.empresa||c.empresa)!==emp) return false;
    return c.pdf&&!c.whatsapp&&!waPorCarta(c.id)&&c.fecha&&diasDesde(c.fecha)<=DIAS_CARTA_RECIENTE&&telWhatsapp(c.celular||contactoCarta(r).celular);
  });
}
// Orden: 1) generar la carta (PDF)  2) WhatsApp con el enlace  3) correo con el PDF
function pendientesCorreo(){
  const tipo=tipoCartaActual(), emp=_filtrosCartas().empresa, vistas=new Set();
  return cartasAfiliados.filter(c=>tipoDe(c)===tipo).sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))).filter(c=>{
    if(vistas.has(c.placa)) return false; vistas.add(c.placa);
    const r=cartera.registros.find(x=>x.placa===c.placa)||{};
    if(emp&&(r.empresa||c.empresa)!==emp) return false;
    if(!c.pdf||c.enviadaCorreo||!c.fecha||diasDesde(c.fecha)>DIAS_CARTA_RECIENTE) return false;
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(c.correo||'').trim())) return false;
    const wa=waPorCarta(c.id);
    return !!c.whatsapp || !telWhatsapp(c.celular||contactoCarta(r).celular) || (wa&&wa.estado==='error');   // primero el WhatsApp (salvo que no tenga celular o no tenga WhatsApp)
  });
}
function renderPieCartas(){
  const pie=document.getElementById('modalCarteraFooter'); if(!pie||!_cartasInfo||!document.getElementById('modalCartera').classList.contains('modal-cartas')) return;
  const n=_cartasSel.size, wa=pendientesWhatsapp().length, co=pendientesCorreo().length, ocup=_cartasOcupado;
  pie.innerHTML=`<button class="btn btn-outline-dark" onclick="cerrarModalCartera()" ${ocup?'disabled':''}>Cerrar</button>
    <button class="btn btn-dark" onclick="generarCartasSeleccion(false)" ${n&&!ocup?'':'disabled'} title="Crea la carta en PDF de cada placa seleccionada (todavía no envía nada)">1 · 📄 Generar cartas (${n})</button>
    <button class="btn btn-wa" onclick="encolarWhatsapp()" ${wa&&!ocup?'':'disabled'} title="El bot envía los WhatsApp solo, uno por uno, con el mensaje y el enlace de cada carta">2 · 🤖 Enviar WhatsApp automático (${wa})</button>
    <button class="btn btn-outline-dark btn-wa-manual" onclick="siguienteWhatsapp()" ${wa&&!ocup?'':'disabled'} title="Abrir el siguiente WhatsApp manualmente en WhatsApp Web">💬 Manual</button>
    <button class="btn btn-dark" onclick="enviarCorreosCartas()" ${co&&!ocup?'':'disabled'} title="Envía la carta en PDF al correo de quienes ya recibieron el WhatsApp (o no tienen celular)">3 · ✉️ Enviar por correo (${co})</button>`;
}
async function enviarCorreosCartas(){
  if(_cartasOcupado) return;
  const lista=pendientesCorreo(); if(!lista.length) return;
  const sinWa=pendientesWhatsapp().length;
  if(!confirm(`Se enviarán ${lista.length} carta(s) de ${TIPOS_CARTA[tipoCartaActual()].t.toLowerCase()} por correo desde ${CARTERA_CORREOS.cartera}, a quienes ya recibieron el WhatsApp o no tienen celular.`+(sinWa?`\n(${sinWa} siguen pendientes de WhatsApp y no se incluyen.)`:'')+'\n\n¿Continuar?')) return;
  _cartasOcupado=true; let hechas=0, cola=lista.map(c=>c.id), vueltas=0; const errores=[];
  try{
    while(cola.length&&vueltas++<lista.length+5){
      const lote=cola.splice(0,8);
      _cartasProgreso=`⏳ Enviando correos… ${hechas} de ${lista.length}. No cierres esta ventana.`; renderCartas();
      let r;
      try{ r=await llamarBackendCartera({accion:'enviarCorreoCartas',ids:lote,usuario:CARTERA_CORREOS.cartera}); }
      catch(e){ lote.forEach(id=>errores.push({placa:(cartasAfiliados.find(c=>c.id===id)||{}).placa,error:e.message})); continue; }
      (r.hechas||[]).forEach(h=>{ const c=cartasAfiliados.find(x=>x.id===h.id); if(c) c.enviadaCorreo=h.fecha||new Date().toISOString(); hechas++; });
      (r.errores||[]).forEach(x=>errores.push(x));
      if(r.pendientes&&r.pendientes.length) cola=r.pendientes.concat(cola);
      guardarCartasLS();
    }
  }finally{
    _cartasOcupado=false;
    _cartasProgreso=`✅ ${hechas} correo(s) enviados.`+(errores.length?` ⚠️ ${errores.length} con error: `+errores.map(e=>`${e.placa} (${e.error})`).join('; '):'');
    renderCartas();
    mostrarToast(`${hechas} correo(s) enviados`+(errores.length?`, ${errores.length} con error`:''),errores.length?'error':'success');
    cargarCarteraDesdeBackend(true);
  }
}

// ---------- Generar y enviar ----------
async function generarCartasSeleccion(enviarCorreo){
  if(_cartasOcupado) return;
  const placas=placasParaCartas().filter(r=>_cartasSel.has(r.placa)).map(r=>r.placa);
  if(!placas.length) return;
  const tipo=tipoCartaActual(), nombreTipo=TIPOS_CARTA[tipo].t.toLowerCase();
  const cambioEstado={preaviso:'\nLas placas en estado Activo pasan a Notificado.',mutuo:'\nLas placas en Activo o Notificado pasan a Desvinculación.'}[tipo]||'';
  const conCorreo=placas.filter(p=>contactoCarta(cartera.registros.find(r=>r.placa===p)).correo).length;
  const txt=enviarCorreo
    ?`Se generarán ${placas.length} carta(s) de ${nombreTipo} y se enviarán por correo desde ${CARTERA_CORREOS.cartera} a ${conCorreo} afiliado(s)`+(placas.length-conCorreo?` (${placas.length-conCorreo} sin correo: solo PDF)`:'')+'.'+cambioEstado+'\n\n¿Continuar?'
    :`Se generarán ${placas.length} carta(s) de ${nombreTipo} en PDF, sin enviar correos.${cambioEstado}\n\n¿Continuar?`;
  if(!confirm(txt)) return;
  _cartasOcupado=true; const errores=[]; let hechas=0, cola=placas.slice(), vueltas=0;
  const LOTE=4;
  try{
    while(cola.length&&vueltas++<placas.length+5){
      const lote=cola.splice(0,LOTE);
      _cartasProgreso=`⏳ Generando cartas… ${hechas} de ${placas.length} listas. No cierres esta ventana.`; renderCartas();
      let r;
      try{ r=await llamarBackendCartera({accion:'generarCartas',tipo,placas:lote,enviarCorreo:!!enviarCorreo,usuario:CARTERA_CORREOS.cartera}); }
      catch(e){ lote.forEach(p=>errores.push({placa:p,error:e.message})); continue; }
      (r.hechas||[]).forEach(h=>{
        const reg=cartera.registros.find(x=>x.placa===h.placa)||{};
        const ahora=new Date().toISOString();
        cartasAfiliados.push({ id:h.id, tipo, fecha:ahora, placa:h.placa, nombre:reg.nombre, empresa:reg.empresa, correo:h.correo, enviadaCorreo:h.enviadaCorreo?ahora:'',
          celular:h.celular, whatsapp:'', pdf:h.pdf, direccion:h.direccion, ciudad:h.ciudad, valorDeuda:reg.valorVencido, periodos:reg.periodosVencidos });
        const ea=estadoPlacaDe(h.placa);
        if(tipo==='preaviso'&&ea==='activo') estadosPlaca[h.placa]={estado:'notificado',radicado:'',fecha:ahora,usuario:CARTERA_CORREOS.cartera};
        if(tipo==='mutuo'&&(ea==='activo'||ea==='notificado')) estadosPlaca[h.placa]={estado:'desvinculacion',radicado:'',fecha:ahora,usuario:CARTERA_CORREOS.cartera};
        _cartasSel.delete(h.placa); hechas++;
      });
      (r.errores||[]).forEach(x=>errores.push(x));
      if(r.pendientes&&r.pendientes.length) cola=r.pendientes.concat(cola);
      guardarCartasLS();
    }
  }finally{
    _cartasOcupado=false;
    _cartasProgreso=`✅ ${hechas} carta(s) ${enviarCorreo?'generadas y enviadas':'generadas'}.`+(hechas?' Paso 2: envía los WhatsApp con «Siguiente WhatsApp»; paso 3: «Enviar por correo».':'')+
      (errores.length?` ⚠️ ${errores.length} con error: `+errores.map(e=>`${e.placa} (${e.error})`).join('; '):'');
    renderCartas();
    mostrarToast(`${hechas} carta(s) listas`+(errores.length?`, ${errores.length} con error`:''),errores.length?'error':'success');
    cargarCarteraDesdeBackend(true);
  }
}

// ---------- WhatsApp (semiautomático: se abre con el texto y se envía con un clic) ----------
function textoWhatsappCarta(u,r){
  const nombre=String(r.nombre||u.nombre||'').toLowerCase().replace(/(^|\s)\S/g,c=>c.toUpperCase());
  const t=tipoDe(u), el=document.getElementById('cartasMsgWa');
  const plantilla=(el&&t===tipoCartaActual()&&el.value)||msgWaDe(t);
  const val={ nombre, empresa:r.empresa||u.empresa||'', placa:u.placa, enlace:u.pdf, periodos:String(Number(r.periodosVencidos)||0), valor:fmtCOP(r.valorVencido),
    correo:u.correo?` (también se la enviaremos a su correo ${u.correo})`:'' };
  return plantilla.replace(/\{(\w+)\}/g,(m,k)=>k in val?val[k]:m);
}
function whatsappCarta(id){
  const u=cartasAfiliados.find(c=>c.id===id); if(!u) return;
  const r=cartera.registros.find(x=>x.placa===u.placa)||{};
  const cel=u.celular||contactoCarta(r).celular, tel=telWhatsapp(cel);
  if(!tel) return mostrarToast('El afiliado no tiene un celular válido','error');
  const msg=textoWhatsappCarta(u,r);
  abrirWhatsapp(tel,msg);
  u.whatsapp=new Date().toISOString(); guardarCartasLS();
  registrarGestion({placa:u.placa,medio:'WhatsApp',resultado:'Mensaje enviado',mensaje:msg,nota:`WhatsApp con la carta de ${TIPOS_CARTA[tipoDe(u)].t.toLowerCase()} a ${cel}`});
  llamarBackendCartera({accion:'marcarWhatsappCarta',id:u.id}).catch(e=>console.warn('marcar WhatsApp carta',e));
  renderCartas();
}
function siguienteWhatsapp(){
  const u=pendientesWhatsapp()[0];
  if(!u) return mostrarToast('No quedan WhatsApp pendientes en esta lista','info');
  whatsappCarta(u.id);
}

// =====================================================================
// WhatsApp automático (bot en el PC de la oficina, ver whatsapp-bot/LEEME.md)
// La página encola los mensajes en el backend; el bot los toma y los envía.
// El QR para vincular el número lo publica el bot y se dibuja aquí.
// =====================================================================
let _wa=null, _waTimer=null, _waCargando=false, _waQrDibujado='';
const URL_LIB_QR='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
function waPorCarta(id){ return (_wa&&_wa.porCarta&&_wa.porCarta[id])||null; }
function textoWaCarta(u){
  if(u.whatsapp) return '💬 enviado';
  const w=waPorCarta(u.id);
  if(w&&(w.estado==='pendiente'||w.estado==='enviando')) return '🤖 en cola del bot';
  if(w&&w.estado==='error') return `<span class="warn" title="${esc(w.error)}">💬 ${esc(/no tiene WhatsApp/.test(w.error)?'no tiene WhatsApp':'error al enviar')}</span>`;
  return '💬 pendiente';
}
function cargarLibQr(){
  if(window.QRCode) return Promise.resolve();
  return new Promise((ok,mal)=>{ const s=document.createElement('script'); s.src=URL_LIB_QR; s.onload=ok; s.onerror=()=>mal(new Error('no se pudo cargar el dibujo del QR')); document.head.appendChild(s); });
}
function ventanaCartasAbierta(){ const m=document.getElementById('modalCartera'); return !!(m&&m.classList.contains('modal-cartas')&&!m.classList.contains('hidden')); }
async function refrescarWa(){
  if(_waCargando||!ventanaCartasAbierta()) return;
  _waCargando=true;
  const firma=w=>w&&w.porCarta?Object.keys(w.porCarta).sort().map(k=>k+':'+w.porCarta[k].estado).join('|'):'';
  const enviadosAntes=_wa&&_wa.cola?_wa.cola.enviado:null, firmaAntes=firma(_wa);
  try{ _wa=await llamarBackendCartera({accion:'waEstado'}); }
  catch(e){ _wa={error:e.message}; }
  finally{ _waCargando=false; }
  if(enviadosAntes!==null&&_wa.cola&&_wa.cola.enviado!==enviadosAntes){
    // el bot envió algo: traer las marcas de WhatsApp de las cartas y las gestiones
    try{ await cargarCarteraDesdeBackend(true); }catch(e){}
    renderCartas();
  } else if(firma(_wa)!==firmaAntes) renderCartas();          // cambió el estado de algún mensaje: redibujar las filas
  else { renderPanelWa(); renderPieCartas(); }
  clearTimeout(_waTimer);
  if(ventanaCartasAbierta()){
    const activo=_wa&&_wa.cola&&(_wa.cola.pendiente+_wa.cola.enviando)>0;
    _waTimer=setTimeout(refrescarWa,(_wa&&_wa.bot==='qr'?4:activo?15:30)*1000);
  }
}
function renderPanelWa(){
  const el=document.getElementById('cartasWa'); if(!el) return;
  const w=_wa;
  if(!w){ el.innerHTML='<span class="td-sub">🤖 Consultando el bot de WhatsApp…</span>'; return; }
  if(w.error){
    el.className='wa-panel wa-error';
    el.innerHTML=/accion desconocida/.test(w.error)?'🤖 WhatsApp automático: falta instalar <b>WhatsApp.gs</b> en el proyecto de juridico@ (ver CARTERA_SETUP.md).':`🤖 No se pudo consultar el bot: ${esc(w.error)}`;
    return;
  }
  const c=w.cola||{}, cola=(c.pendiente||0)+(c.enviando||0);
  const resumen=`En cola: <b>${cola}</b> · enviados hoy: <b>${c.enviadosHoy||0}</b> de ${w.tope} · horario ${esc(w.horario||'')}${c.error?` · <span class="warn">${c.error} con error</span>`:''}`;
  if(w.bot==='conectado'){
    el.className='wa-panel wa-ok';
    el.innerHTML=`<div><b>🟢 WhatsApp automático conectado</b> · número +${esc(w.numero)}<div class="td-sub">${resumen}${!w.enHorario&&cola?' · fuera de horario: sigue enviando desde las '+esc(String(w.horario).split(' ')[0]):''}</div></div>
      <div class="wa-acciones">${cola?'<button class="link-btn" onclick="cancelarColaWa()">Cancelar los pendientes</button> · ':''}<button class="link-btn" onclick="desvincularWa()">Desvincular número</button></div>`;
    _waQrDibujado='';
  } else if(w.bot==='qr'&&w.qr){
    el.className='wa-panel wa-qr';
    if(_waQrDibujado!==w.qr||!el.querySelector('#waQr canvas, #waQr img')){
      el.innerHTML=`<div id="waQr" class="wa-qr-img"></div>
        <div><b>🟡 Vincule el número de WhatsApp que enviará los mensajes</b>
          <ol class="wa-pasos"><li>En el celular del <b>número dedicado</b>, abra WhatsApp.</li><li>Toque ⋮ (o Configuración) → <b>Dispositivos vinculados</b> → <b>Vincular un dispositivo</b>.</li><li>Escanee este código. Se renueva solo cada pocos segundos.</li></ol>
          <div class="td-sub">${resumen}</div></div>`;
      cargarLibQr().then(()=>{ const q=document.getElementById('waQr'); if(!q) return; q.innerHTML=''; new QRCode(q,{text:w.qr,width:200,height:200,correctLevel:QRCode.CorrectLevel.L}); _waQrDibujado=w.qr; })
        .catch(e=>{ const q=document.getElementById('waQr'); if(q) q.textContent=e.message; });
    }
  } else if(w.bot==='apagado'){
    el.className='wa-panel wa-apagado';
    el.innerHTML=`<div><b>🔴 El bot de WhatsApp está apagado</b>${w.latido?' (última señal '+esc(fmtFechaHora(w.latido))+')':''}
      <div class="td-sub">Abra <b>iniciar.bat</b> en el PC de la oficina (carpeta whatsapp-bot). Los mensajes que ponga en cola salen cuando se encienda. ${resumen}</div></div>`;
    _waQrDibujado='';
  } else {
    el.className='wa-panel';
    el.innerHTML=`<div><b>🟠 El bot se está conectando a WhatsApp…</b><div class="td-sub">${resumen}</div></div>`;
  }
}
async function encolarWhatsapp(){
  if(_cartasOcupado) return;
  const lista=pendientesWhatsapp(); if(!lista.length) return;
  const bot=_wa&&_wa.bot;
  const aviso=bot==='conectado'?'':bot==='qr'?'\n\nOjo: el bot está esperando que vincule el número (código QR). Los mensajes saldrán cuando lo escanee.':'\n\nOjo: el bot está apagado. Los mensajes quedan en cola y salen cuando se encienda en el PC de la oficina.';
  if(!confirm(`El bot enviará ${lista.length} WhatsApp con el mensaje y el enlace de cada carta, uno por uno (pausas de 30 a 90 segundos, máximo ${(_wa&&_wa.tope)||100} por día, de ${(_wa&&_wa.horario)||'7:00 a 19:00'}).${aviso}\n\n¿Continuar?`)) return;
  const items=lista.map(u=>{ const r=cartera.registros.find(x=>x.placa===u.placa)||{};
    return { placa:u.placa, nombre:r.nombre||u.nombre||'', empresa:r.empresa||u.empresa||'', telefono:telWhatsapp(u.celular||contactoCarta(r).celular), mensaje:textoWhatsappCarta(u,r), cartaId:u.id }; });
  _cartasOcupado=true; renderPieCartas();
  try{
    const r=await llamarBackendCartera({accion:'waEncolar',items,usuario:CARTERA_CORREOS.cartera});
    _wa=r.estado||_wa;
    _cartasProgreso=`🤖 ${r.encolados} WhatsApp en la cola del bot.`+(r.omitidos&&r.omitidos.length?` ${r.omitidos.length} omitidos: `+r.omitidos.map(o=>`${o.placa} (${o.motivo})`).join('; '):'')+' Cuando salgan, sigue el paso 3 (correo).';
    mostrarToast(`${r.encolados} WhatsApp en cola`,'success');
  }catch(e){ mostrarToast('No se pudo poner en cola: '+e.message,'error'); }
  finally{ _cartasOcupado=false; renderCartas(); _waCargando=false; refrescarWa(); }
}
async function cancelarColaWa(){
  if(!confirm('¿Cancelar todos los WhatsApp que aún no han salido?')) return;
  try{ const r=await llamarBackendCartera({accion:'waCancelar'}); _wa=r.estado||_wa; mostrarToast(`${r.cancelados} mensaje(s) cancelados`,'success'); }
  catch(e){ mostrarToast(e.message,'error'); }
  renderCartas();
}
async function desvincularWa(){
  if(!confirm('¿Desvincular el número de WhatsApp del bot? Para volver a enviar habrá que escanear un código QR nuevo.')) return;
  try{ await llamarBackendCartera({accion:'waDesvincular'}); mostrarToast('El bot cerrará la sesión en unos segundos','success'); }
  catch(e){ mostrarToast(e.message,'error'); }
  setTimeout(refrescarWa,5000);
}
