# MIGA Estudio

**Proyecto de portfolio · Node.js 24 · SQLite · JavaScript · Playwright**

[Probar en local](#probar-en-local) · [Revisión técnica](docs/REVISION.md) · [Roadmap](ROADMAP.md)

Tienda y CRM de un estudio ficticio de sofás en Valencia. La web permite comparar Nube, Lino y Duna, medir el espacio disponible y enviar una solicitud al equipo. El CRM reúne las consultas, los presupuestos y las fechas de seguimiento.

El proyecto se comparte exclusivamente en GitHub. La demo funciona en local con datos ficticios. No hay un servicio en producción ni una oferta comercial activa.

![Configurador de Nube en mandarina](docs/nube.jpg)

## Probar en local

Necesitas **Node.js 24 o posterior**. El servidor usa SQLite incluido en Node. No requiere instalar paquetes ni compilar.

```sh
npm start
```

1. Abre la [tienda](http://127.0.0.1:3000/), elige un sofá y pulsa **Pedir presupuesto**. Usa datos de prueba. También puedes enviar una consulta sin elegir sofá desde **Contacto**.
2. Entra en el [CRM](http://127.0.0.1:3000/crm). En desarrollo local, el primer arranque genera una clave aleatoria en `.miga/clave-local`. Abre ese archivo en tu editor para copiarla.
3. Abre la solicitud, asigna un responsable, indica el importe con IVA y el próximo seguimiento. Añade una nota y guarda. Vuelve a abrir la ficha para imprimir el presupuesto o guardarlo como PDF.
4. Si tienes el panel abierto al enviar otra solicitud, pulsa **↻** para actualizarlo.

Usa el servidor de Node para trabajar con los formularios y el CRM. No sirvas la raíz del proyecto con un servidor de archivos estáticos. Podría exponer la base de datos o la clave local.

## Seguimiento comercial

![Panel comercial con datos de prueba](docs/crm.jpg)

- **Solicitudes** incluye las entradas de la web y las altas manuales del estudio. Permite buscar por contacto, modelo o responsable y filtrar por estado. Cada ficha conserva el mensaje original y el historial de cambios y notas.
- **Clientes** agrupa las solicitudes por correo electrónico. Cada solicitud conserva sus propios datos de contacto. Si corriges un correo, cambia su agrupación.
- **Agenda** ordena los próximos contactos por fecha. El contador de pendientes incluye los vencidos y los de hoy según la hora de Madrid. Al ganar o perder una venta se elimina su seguimiento pendiente.
- **Importes** suma los presupuestos introducidos por el equipo, en céntimos. La estimación del catálogo se conserva por separado. Las solicitudes presupuestadas y ganadas requieren un importe positivo.
- **Presupuestos** imprime los datos guardados de una ficha con pieza e importe. Las notas internas quedan fuera del PDF. El correo y el teléfono abren las aplicaciones del dispositivo.

La aplicación acepta solicitudes y guarda el consentimiento de la web. No cobra, reserva existencias, envía correos automáticos ni confirma pedidos. Las imágenes son conceptuales y los precios y medidas son orientativos.

## Colección y medidas

<p>
  <img src="docs/mandarina.jpg" width="32%" alt="Nube en mandarina">
  <img src="docs/pistacho.jpg" width="32%" alt="Lino en pistacho">
  <img src="docs/azul.jpg" width="32%" alt="Duna en azul Klein">
</p>

En móvil puedes deslizar el dedo o pulsar las miniaturas. **Mi selección** guarda una única combinación en el navegador y permite editarla, imprimirla o descargarla en JSON. Los datos del formulario se envían al servidor al pulsar **Enviar solicitud**.

En una pared de 260 cm, Nube de dos plazas deja 36 cm a cada lado. Al cambiar al modelo de tres plazas faltan 4 cm.

![Vista en planta de Nube de 188 cm en una pared de 260 cm](docs/medidas.jpg)

## Arquitectura

```mermaid
flowchart LR
  A[Configurador] -->|POST /api/requests| B[API Node.js]
  C[CRM con sesión] <-->|/api/leads| B
  B <-->|Fichas e historial| D[(SQLite)]
  E[Catálogo compartido] --> A
  E --> B
  E --> C
```

El servidor calcula el precio orientativo a partir del modelo. Cada formulario incorpora una clave para poder repetir un envío si se pierde la respuesta. El CRM usa una revisión por ficha para detectar cambios simultáneos y registra la actualización y su nota en una misma transacción.

## Configuración

`npm start` admite variables de entorno y un archivo local `.env`. No subas secretos, datos de clientes ni copias de seguridad al repositorio.

| Variable | Uso |
| --- | --- |
| `HOST` | Dirección de escucha. Por defecto `127.0.0.1`. |
| `PORT` | Puerto HTTP. Por defecto `3000`. |
| `MIGA_PASSWORD` | Clave compartida del equipo de 16 caracteres como mínimo. Obligatoria fuera del desarrollo en `127.0.0.1`. Usa un secreto aleatorio. |
| `MIGA_DATA` | Directorio persistente de `miga.sqlite`. Por defecto `.miga`. |
| `NODE_ENV` | Con `production` exige clave explícita y activa cookies `Secure`. Requiere HTTPS en el navegador. |

El servidor está pensado para una instancia con almacenamiento persistente. Las sesiones duran ocho horas y se invalidan al reiniciar. El límite de intentos se aplica por dirección del socket, por lo que un proxy inverso puede compartir el límite entre usuarios.

Antes de usar datos reales, configura HTTPS, copias de seguridad y una política de privacidad y conservación adaptada al negocio. El acceso es compartido, sin permisos individuales. Para retirar una ficha, usa **Eliminar ficha**. Esto borra también su historial, pero las demás solicitudes del mismo correo se gestionan por separado.

## Desarrollo y pruebas

- `catalog.js` contiene modelos, tejidos, precios y estados compartidos. Conserva los identificadores de pieza y el orden de los tejidos para mantener las referencias históricas.
- `index.html`, `store.js` y `store.css` implementan la tienda. `crm.html`, `crm.js` y `crm.css` implementan el panel.
- `server.js` sirve únicamente los recursos públicos permitidos y controla la API. Las operaciones de escritura requieren JSON y la cabecera `X-Miga: 1`.
- WebP y DM Sans se sirven desde el propio proyecto. [Licencia de la fuente](OFL.txt).

### Verificación

Las pruebas del servidor funcionan con Node.js. Las pruebas de navegador requieren las dependencias de desarrollo y Chromium. Ambas baterías crean servidores temporales y usan bases de prueba independientes de `.miga`.

```sh
npm test
npm ci
npx playwright install chromium
npm run test:e2e
```

Si tienes Chromium instalado, puedes omitir la descarga y ejecutar `CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` en Linux.

| Pruebas | Qué cubren |
| --- | --- |
| [Servidor](server.test.js) | Acceso privado, validación, intentos de acceso, conflictos, reintentos, persistencia y caducidad al reiniciar. |
| [Navegador](e2e/miga.spec.js) | Configuración, solicitud, seguimiento, impresión, venta, cierre entre pestañas, caducidad, fallo de red, teclado y ocho tamaños de pantalla. |

---

developed by [albert nieves](https://github.com/albertnieves)
