# Bot de WhatsApp — SpecialCar Cartera

Envía automáticamente los WhatsApp de las cartas (preaviso y terminación) desde un número dedicado.
El código QR para vincular el número se escanea **en la página de cartera** (Cartas a afiliados → WhatsApp automático).

## Instalar en el PC de la oficina (una vez)
1. Instale **Node.js LTS** desde https://nodejs.org (siguiente, siguiente…).
2. Copie esta carpeta `whatsapp-bot` al PC (por ejemplo en `C:\SpecialCar\whatsapp-bot`).
3. Doble clic en **`iniciar.bat`**. La primera vez instala lo necesario y pide la **clave de la app de cartera** (la misma que pide la página; se guarda solo en este PC en `config.json`).
4. Abra la página de cartera → **✉️ Cartas a afiliados** → aparece el **QR**. En el celular del número dedicado: WhatsApp → ⋮ / Configuración → **Dispositivos vinculados** → **Vincular un dispositivo** → escanee.
5. Para que arranque solo al prender el PC: tecla Windows + R → `shell:startup` → pegue ahí un **acceso directo** a `iniciar.bat`.

La ventana negra debe quedar abierta (puede minimizarla). Si el PC se apaga, los mensajes esperan en la cola y salen cuando vuelva.

## Cómo envía
- Uno por uno, con pausas aleatorias de 30 a 90 segundos y "escribiendo…" antes de cada mensaje.
- Máximo **100 mensajes por día**, entre **7:00 y 19:00** (se cambia en `WhatsApp.gs`, constante `WA`).
- Si el número del afiliado no tiene WhatsApp, queda marcado con ese error y se le puede enviar la carta por correo.
- Cada envío queda como gestión de la placa y en la columna WhatsApp de la pestaña Cartas.

## Importante
Este bot usa WhatsApp Web (no es la API oficial de WhatsApp). Si WhatsApp detecta envíos masivos puede
**bloquear el número**: use una línea dedicada, no la personal ni la principal de la empresa.

## Problemas
- *"clave invalida"*: borre `config.json` y abra `iniciar.bat` otra vez para escribir la clave.
- Para vincular otro número: en la página, botón **Desvincular** (o borre la carpeta `sesion` con el bot cerrado).
