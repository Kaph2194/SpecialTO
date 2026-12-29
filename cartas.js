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

const MSG_WA_CARTA_DEF = 'Cordial saludo, {nombre}.\n\nLe escribimos del área jurídica de {empresa} respecto al vehículo de placa {placa}. Le enviamos la comunicación de preaviso de desvinculación{correo}. Puede verla aquí:\n{enlace}\n\nSegún nuestros registros, el vehículo presenta {periodos} periodo(s) vencido(s) por {valor}. Le agradecemos comunicarse con nosotros a la mayor brevedad.\n\nÁrea Jurídica – {empresa}';
const _lsGet=(k,d)=>{ try{ const v=localStorage.getItem(k); return v===null?d:v; }catch(e){ return d; } };
const _lsSet=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };

let _cartasInfo=null, _cartasSel=new Set(), _cartasOcupado=false, _cartasProgreso='';
const DIAS_CARTA_RECIENTE=30;

// misma regla que el backend (Cartas.gs > claveEmpresa_)
function claveEmpresaCarta(s){
  return normalizarTexto(s).replace(/\.(docx?|pdf)$/,'').replace(/preaviso|desvinculacion|plantilla|empresa de transporte/g,' ')
    .replace(/(^|[^a-z])transport(e|es)?(?=[^a-z]|$)/g,' ').replace(/[^a-z]/g,'').replace(/sas$/,'');
}
function cartasDePlaca(placa){ return cartasAfiliados.filter(c=>c.placa===placa).sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))); }
function ultimaCarta(placa){ return cartasDePlaca(placa)[0]||null; }
function cartaReciente(placa){ const c=ultimaCarta(placa); return !!(c&&c.fecha&&(Date.now()-new Date(c.fecha).getTime())<DIAS_CARTA_RECIENTE*864e5); }
function contactoCarta(r){
  const info=_cartasInfo&&_cartasInfo.contactos||{}, c=info[r.placa]||{};
  const ok=s=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s||'').trim());
  return { direccion:c.direccion||'', ciudad:c.ciudad||'', correo:ok(r.correo)?String(r.correo).trim():ok(c.correo)?String(c.correo).trim():'', celular:r.celular||c.celular||'', enParque:!!info[r.placa] };
}
function telWhatsapp(cel){ let t=String(cel||'').replace(/\D/g,''); if(t.length===10&&t[0]==='3') t='57'+t; return t.length>=11?t:''; }
const tienePlantilla = r => !!(_cartasInfo&&_cartasInfo.plantillas&&_cartasInfo.plantillas[claveEmpresaCarta(r.empresa)]);

// ---------- Selección (por periodos vencidos y empresa) ----------
function _filtrosCartas(){
  return { min:Math.max(1,Number(_lsGet('sc_cartas_min','3'))||3), empresa:_lsGet('sc_cartas_empresa',''), todas:_lsGet('sc_cartas_todas','')==='1' };
}
function excluidaPorDefecto(r){
  const e=estadoPlacaDe(r.placa);
  if(e==='desvinculacion'||e==='radicado') return 'en '+ESTADOS_PLACA[e].t.toLowerCase();
  if(cartaReciente(r.placa)) return 'carta en los últimos '+DIAS_CARTA_RECIENTE+' días';
  return '';
}
function placasParaCartas(){
  const f=_filtrosCartas();
  return cartera.registros.filter(r=>(Number(r.periodosVencidos)||0)>=f.min&&(!f.empresa||r.empresa===f.empresa)&&(f.todas||!excluidaPorDefecto(r)))
    .sort((a,b)=>String(a.empresa).localeCompare(String(b.empresa))||(b.periodosVencidos-a.periodosVencidos)||(b.valorVencido-a.valorVencido));
}
function seleccionPorDefecto(){ _cartasSel=new Set(placasParaCartas().filter(r=>tienePlantilla(r)&&!excluidaPorDefecto(r)).map(r=>r.placa)); }

// ---------- Ventana ----------
async function abrirCartas(){
  if(!cartera.registros.length) return mostrarToast('Primero carga la cartera','error');
  if(!CARTERA_BACKEND_ACTIVO) return mostrarToast('Las cartas se generan y envían desde juridico@: conecta el backend de cartera','error');
  _cartasInfo=null; _cartasProgreso='';
  abrirModalCartera('✉️ Cartas a afiliados — preaviso de desvinculación', '<div class="cartas-cargando">Consultando plantillas y cruzando con el parque automotor…</div>');
  document.getElementById('modalCartera').classList.add('modal-cartas');
  try{
    const info=await llamarBackendCartera({accion:'infoCartas'});
    _cartasInfo=info; aplicarCartasBackend(info.cartas);
  }catch(e){
    const msg=/accion desconocida/.test(e.message)?'El backend aún no tiene el módulo de cartas: agrega Cartas.gs y el Cartera.gs actualizado al proyecto de juridico@ y publica una versión nueva (ver CARTERA_SETUP.md).':e.message;
    document.getElementById('modalCarteraContenido').innerHTML=`<div class="cartas-aviso">${esc(msg)}</div>`; return;
  }
  seleccionPorDefecto(); renderCartas();
}
function cambiarFiltroCartas(campo,valor){
  _lsSet('sc_cartas_'+campo, campo==='todas'?(valor?'1':''):String(valor));
  seleccionPorDefecto(); renderCartas();
}
function toggleCarta(placa,on){
  on?_cartasSel.add(placa):_cartasSel.delete(placa); renderPieCartas();
  const t=document.getElementById('cartasTodas'), sel=placasParaCartas().filter(tienePlantilla);
  if(t) t.checked=sel.length>0&&sel.every(r=>_cartasSel.has(r.placa));
}
function toggleTodasCartas(on){ placasParaCartas().filter(tienePlantilla).forEach(r=>on?_cartasSel.add(r.placa):_cartasSel.delete(r.placa)); renderCartas(); }

function renderCartas(){
  const cont=document.getElementById('modalCarteraContenido'); if(!cont||!_cartasInfo) return;
  const f=_filtrosCartas(), lista=placasParaCartas(), conPlantilla=lista.filter(tienePlantilla);
  const empresas=[...new Set(cartera.registros.map(r=>r.empresa).filter(Boolean))].sort();
  const porEmp={};
  lista.forEach(r=>{ const c=contactoCarta(r), e=porEmp[r.empresa]||(porEmp[r.empresa]={n:0,v:0,sinCorreo:0,sinDir:0,sinCel:0,plantilla:tienePlantilla(r)});
    e.n++; e.v+=Number(r.valorVencido)||0; if(!c.correo) e.sinCorreo++; if(!c.direccion) e.sinDir++; if(!telWhatsapp(c.celular)) e.sinCel++; });
  const faltan=empresas.filter(e=>!_cartasInfo.plantillas[claveEmpresaCarta(e)]);
  const scroll=(cont.querySelector('.cartas-tabla-wrap')||{}).scrollTop||0;
  cont.innerHTML=`
    <div class="cartas-filtros">
      <label>Periodos vencidos ≥ <input type="number" min="1" max="60" value="${f.min}" onchange="cambiarFiltroCartas('min',this.value)" class="cartas-num"></label>
      <label>Empresa <select onchange="cambiarFiltroCartas('empresa',this.value)"><option value="">Todas</option>${empresas.map(e=>`<option ${e===f.empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label>
      <label class="cartas-check"><input type="checkbox" ${f.todas?'checked':''} onchange="cambiarFiltroCartas('todas',this.checked)"> Mostrar también placas con carta reciente o en desvinculación / radicado</label>
      <span class="cartas-links"><a href="${esc(_cartasInfo.carpetaPlantillas)}" target="_blank" rel="noopener">📁 Plantillas</a> · <a href="${esc(_cartasInfo.carpetaEnviadas)}" target="_blank" rel="noopener">📁 Cartas enviadas</a></span>
    </div>
    ${faltan.length?`<div class="cartas-aviso">Falta la plantilla de: <b>${faltan.map(esc).join(', ')}</b>. Sube el Word de cada empresa a la carpeta <a href="${esc(_cartasInfo.carpetaPlantillas)}" target="_blank" rel="noopener">📁 Plantillas</a> (el nombre del archivo debe decir la empresa, p.ej. PREAVISO_DESVINCULACION_SPECIAL_CAR.docx).</div>`:''}
    <table class="cartas-resumen"><thead><tr><th>Empresa (plantilla)</th><th class="num">Placas</th><th class="num">Deuda</th><th class="num">Sin correo</th><th class="num">Sin dirección</th><th class="num">Sin celular</th></tr></thead><tbody>
      ${Object.keys(porEmp).sort().map(e=>{const x=porEmp[e];return `<tr><td>${x.plantilla?'✅':'⛔'} ${esc(e)}</td><td class="num">${x.n}</td><td class="num">${fmtCOP(x.v)}</td><td class="num ${x.sinCorreo?'warn':''}">${x.sinCorreo}</td><td class="num ${x.sinDir?'warn':''}">${x.sinDir}</td><td class="num ${x.sinCel?'warn':''}">${x.sinCel}</td></tr>`;}).join('')||'<tr><td colspan="6" class="td-sub">Ninguna placa cumple el filtro</td></tr>'}
    </tbody></table>
    <details class="cartas-wa-plantilla"><summary>💬 Texto del WhatsApp (editable)</summary>
      <textarea id="cartasMsgWa" class="gest-mensaje" rows="7" onchange="_lsSet('sc_cartas_wa',this.value)">${esc(_lsGet('sc_cartas_wa',MSG_WA_CARTA_DEF))}</textarea>
      <div class="td-sub">Campos: {nombre} {empresa} {placa} {enlace} {periodos} {valor} {correo}. <button class="link-btn" onclick="document.getElementById('cartasMsgWa').value=MSG_WA_CARTA_DEF;_lsSet('sc_cartas_wa',MSG_WA_CARTA_DEF)">Restaurar</button></div>
    </details>
    <div class="cartas-tabla-wrap"><table class="cartas-tabla"><thead><tr>
      <th><input type="checkbox" id="cartasTodas" title="Seleccionar todas" ${conPlantilla.length&&conPlantilla.every(r=>_cartasSel.has(r.placa))?'checked':''} ${_cartasOcupado?'disabled':''} onchange="toggleTodasCartas(this.checked)"></th>
      <th>Placa</th><th>Afiliado / empresa</th><th class="num">Per.</th><th class="num">Deuda</th><th>Dirección (parque)</th><th>Correo / celular</th><th>Última carta</th><th></th></tr></thead><tbody>
      ${lista.map(filaCarta).join('')||'<tr><td colspan="9" class="td-sub" style="padding:14px">Ninguna placa con esos periodos vencidos.</td></tr>'}
    </tbody></table></div>
    <div id="cartasProgreso" class="cartas-progreso">${esc(_cartasProgreso)}</div>`;
  const w=cont.querySelector('.cartas-tabla-wrap'); if(w) w.scrollTop=scroll;
  renderPieCartas();
}
function filaCarta(r){
  const c=contactoCarta(r), u=ultimaCarta(r.placa), pl=tienePlantilla(r), excl=excluidaPorDefecto(r);
  const tel=telWhatsapp(c.celular);
  return `<tr class="${excl?'fila-excluida':''}">
    <td><input type="checkbox" ${_cartasSel.has(r.placa)?'checked':''} ${pl&&!_cartasOcupado?'':'disabled'} onchange="toggleCarta('${esc(r.placa)}',this.checked)" title="${pl?'':'Sin plantilla para esta empresa'}"></td>
    <td><b>${esc(r.placa)}</b><div class="td-sub">${esc(ESTADOS_PLACA[estadoPlacaDe(r.placa)].t)}${excl?' · '+esc(excl):''}</div></td>
    <td>${esc(r.nombre)}<div class="td-sub">${esc(r.empresa)}</div></td>
    <td class="num">${Number(r.periodosVencidos)||0}</td>
    <td class="num">${fmtCOP(r.valorVencido)}</td>
    <td>${c.direccion?esc(c.direccion)+(c.ciudad?`<div class="td-sub">${esc(c.ciudad)}</div>`:''):`<span class="warn">${c.enParque?'Sin dirección':'No está en el parque'}</span>`}</td>
    <td>${c.correo?esc(c.correo):'<span class="warn">Sin correo</span>'}<div class="td-sub">${tel?esc(c.celular):'<span class="warn">Sin celular válido</span>'}</div></td>
    <td>${u?`${esc(fmtFechaHora(u.fecha).slice(0,10))}<div class="td-sub">${u.pdf?`<a href="${esc(u.pdf)}" target="_blank" rel="noopener">📄 PDF</a> · `:''}${u.enviadaCorreo?'✉️ enviada':'✉️ no enviada'} · ${u.whatsapp?'💬 enviado':'💬 pendiente'}</div>`:'<span class="td-sub">—</span>'}</td>
    <td>${u&&u.pdf&&tel?`<button class="btn-notif btn-wa" onclick="whatsappCarta('${esc(u.id)}')" ${_cartasOcupado?'disabled':''} title="Abre WhatsApp con el mensaje y el enlace de la carta">💬</button>`:''}</td>
  </tr>`;
}
function pendientesWhatsapp(){
  return placasParaCartas().map(r=>({r,u:ultimaCarta(r.placa)})).filter(x=>x.u&&x.u.pdf&&!x.u.whatsapp&&telWhatsapp(x.u.celular||contactoCarta(x.r).celular)).map(x=>x.u);
}
function renderPieCartas(){
  const pie=document.getElementById('modalCarteraFooter'); if(!pie||!_cartasInfo) return;
  const n=_cartasSel.size, wa=pendientesWhatsapp().length, ocup=_cartasOcupado;
  pie.innerHTML=`<button class="btn btn-outline-dark" onclick="cerrarModalCartera()" ${ocup?'disabled':''}>Cerrar</button>
    <button class="btn btn-outline-dark" onclick="generarCartasSeleccion(false)" ${n&&!ocup?'':'disabled'} title="Crea los PDF sin enviar correos">📄 Solo generar PDF (${n})</button>
    <button class="btn btn-dark" onclick="generarCartasSeleccion(true)" ${n&&!ocup?'':'disabled'} title="Crea el PDF y lo envía al correo del afiliado desde juridico@">✉️ Generar y enviar por correo (${n})</button>
    <button class="btn btn-wa" onclick="siguienteWhatsapp()" ${wa&&!ocup?'':'disabled'} title="Abre el WhatsApp del siguiente afiliado que ya tiene carta y aún no tiene mensaje">💬 Siguiente WhatsApp (${wa})</button>`;
}

// ---------- Generar y enviar ----------
async function generarCartasSeleccion(enviarCorreo){
  if(_cartasOcupado) return;
  const placas=placasParaCartas().filter(r=>_cartasSel.has(r.placa)).map(r=>r.placa);
  if(!placas.length) return;
  const conCorreo=placas.filter(p=>contactoCarta(cartera.registros.find(r=>r.placa===p)).correo).length;
  const txt=enviarCorreo
    ?`Se generarán ${placas.length} carta(s) de preaviso y se enviarán por correo desde ${CARTERA_CORREOS.cartera} a ${conCorreo} afiliado(s)`+(placas.length-conCorreo?` (${placas.length-conCorreo} sin correo: solo PDF)`:'')+'.\nLas placas en estado Activo pasan a Notificado.\n\n¿Continuar?'
    :`Se generarán ${placas.length} carta(s) en PDF, sin enviar correos.\nLas placas en estado Activo pasan a Notificado.\n\n¿Continuar?`;
  if(!confirm(txt)) return;
  _cartasOcupado=true; const errores=[]; let hechas=0, cola=placas.slice(), vueltas=0;
  const LOTE=4;
  try{
    while(cola.length&&vueltas++<placas.length+5){
      const lote=cola.splice(0,LOTE);
      _cartasProgreso=`⏳ Generando cartas… ${hechas} de ${placas.length} listas. No cierres esta ventana.`; renderCartas();
      let r;
      try{ r=await llamarBackendCartera({accion:'generarCartas',placas:lote,enviarCorreo:!!enviarCorreo,usuario:CARTERA_CORREOS.cartera}); }
      catch(e){ lote.forEach(p=>errores.push({placa:p,error:e.message})); continue; }
      (r.hechas||[]).forEach(h=>{
        const reg=cartera.registros.find(x=>x.placa===h.placa)||{};
        const ahora=new Date().toISOString();
        cartasAfiliados.push({ id:h.id, fecha:ahora, placa:h.placa, nombre:reg.nombre, empresa:reg.empresa, correo:h.correo, enviadaCorreo:h.enviadaCorreo?ahora:'',
          celular:h.celular, whatsapp:'', pdf:h.pdf, direccion:h.direccion, ciudad:h.ciudad, valorDeuda:reg.valorVencido, periodos:reg.periodosVencidos });
        if(estadoPlacaDe(h.placa)==='activo') estadosPlaca[h.placa]={estado:'notificado',radicado:'',fecha:ahora,usuario:CARTERA_CORREOS.cartera};
        _cartasSel.delete(h.placa); hechas++;
      });
      (r.errores||[]).forEach(x=>errores.push(x));
      if(r.pendientes&&r.pendientes.length) cola=r.pendientes.concat(cola);
      guardarCartasLS();
    }
  }finally{
    _cartasOcupado=false;
    _cartasProgreso=`✅ ${hechas} carta(s) ${enviarCorreo?'generadas y enviadas':'generadas'}.`+(hechas?' Ahora envía los WhatsApp con «Siguiente WhatsApp».':'')+
      (errores.length?` ⚠️ ${errores.length} con error: `+errores.map(e=>`${e.placa} (${e.error})`).join('; '):'');
    renderCartas();
    mostrarToast(`${hechas} carta(s) listas`+(errores.length?`, ${errores.length} con error`:''),errores.length?'error':'success');
    cargarCarteraDesdeBackend(true);
  }
}

// ---------- WhatsApp (semiautomático: se abre con el texto y se envía con un clic) ----------
function textoWhatsappCarta(u,r){
  const nombre=String(r.nombre||u.nombre||'').toLowerCase().replace(/(^|\s)\S/g,c=>c.toUpperCase());
  const plantilla=(document.getElementById('cartasMsgWa')||{}).value||_lsGet('sc_cartas_wa',MSG_WA_CARTA_DEF);
  const val={ nombre, empresa:r.empresa||u.empresa||'', placa:u.placa, enlace:u.pdf, periodos:String(Number(r.periodosVencidos)||0), valor:fmtCOP(r.valorVencido),
    correo:u.enviadaCorreo&&u.correo?` a su correo (${u.correo})`:'' };
  return plantilla.replace(/\{(\w+)\}/g,(m,k)=>k in val?val[k]:m);
}
function whatsappCarta(id){
  const u=cartasAfiliados.find(c=>c.id===id); if(!u) return;
  const r=cartera.registros.find(x=>x.placa===u.placa)||{};
  const cel=u.celular||contactoCarta(r).celular, tel=telWhatsapp(cel);
  if(!tel) return mostrarToast('El afiliado no tiene un celular válido','error');
  const msg=textoWhatsappCarta(u,r);
  window.open(`https://wa.me/${tel}?text=${encodeURIComponent(msg)}`,'_blank','noopener');
  u.whatsapp=new Date().toISOString(); guardarCartasLS();
  registrarGestion({placa:u.placa,medio:'WhatsApp',resultado:'Mensaje enviado',mensaje:msg,nota:`WhatsApp con la carta de preaviso a ${cel}`});
  llamarBackendCartera({accion:'marcarWhatsappCarta',id:u.id}).catch(e=>console.warn('marcar WhatsApp carta',e));
  renderCartas();
}
function siguienteWhatsapp(){
  const u=pendientesWhatsapp()[0];
  if(!u) return mostrarToast('No quedan WhatsApp pendientes en esta lista','info');
  whatsappCarta(u.id);
}
