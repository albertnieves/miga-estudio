# MIGA Estudio

**Proyecto de portfolio · Node.js 24 · SQLite · Stripe Checkout · JavaScript · Playwright**

[Probar en local](#probar-en-local) · [Inventario y compras](docs/ALMACEN.md) · [Pagos y reembolsos](docs/PAGOS.md) · [Revisión técnica](docs/REVISION.md) · [Roadmap](ROADMAP.md)

Tienda y CRM de un estudio ficticio de sofás en Valencia. La web permite comparar Nube, Lino y Duna, medir el espacio disponible y elegir entre pedir un presupuesto o comprar varias piezas. El CRM reúne las consultas, los presupuestos, las fechas de seguimiento, los pedidos, las reservas de almacén y las compras a proveedores.

El proyecto se comparte exclusivamente en GitHub. La demo funciona en local con datos ficticios. No hay un servicio en producción ni una oferta comercial activa.

![Configurador de Nube en mandarina](docs/nube.jpg)

## Probar en local

Necesitas **Node.js 24 o posterior**. El servidor usa SQLite incluido en Node y el SDK oficial de Stripe. Desde la raíz del proyecto ejecuta lo siguiente.

```sh
npm ci
npm start
```

1. Abre la [tienda](http://127.0.0.1:3000/), elige una tapicería y pulsa **Añadir al carrito**. Puedes combinar piezas y cambiar las cantidades.
2. Pulsa **Tramitar pedido**. Introduce datos ficticios y elige recogida o envío. Sin claves se abre el simulador local. Prueba un rechazo y después aprueba el mismo pedido.
3. Entra en el [CRM](http://127.0.0.1:3000/crm). El primer arranque en desarrollo local genera una clave aleatoria en `.miga/clave-local`. Abre ese archivo en tu editor para copiarla.
4. En **Pedidos**, abre la ficha y avanza la entrega. Puedes reembolsar el pedido y comprobar el resultado desde [Mis pedidos](http://127.0.0.1:3000/compra#historial) en el navegador de la compra. Pulsa **↻** en el CRM para cargar cambios de otras ventanas.
5. Para probar la venta asistida, pulsa **Pedir presupuesto** junto al sofá o envía una consulta desde **Contacto**. Abre la solicitud en el CRM, asigna un responsable, indica el importe con IVA y el próximo seguimiento. Añade una nota y guarda. Vuelve a abrir la ficha para imprimir el presupuesto o guardarlo como PDF.

Usa el servidor de Node para trabajar con los formularios y el CRM. No sirvas la raíz del proyecto con un servidor de archivos estáticos. Podría exponer la base de datos o la clave local.

## Inventario y compras

![Control de inventario y compras en el CRM de MIGA](docs/almacen.jpg)

Para abrir una tienda de ejemplo con pedidos y existencias, ejecuta `npm run demo` después de `npm ci`. La terminal muestra una dirección local y una clave temporal. Abre **Almacén** en el CRM. La demo usa SQLite en memoria y se descarta al cerrar el proceso.

El panel distingue las piezas bajo pedido de las que tienen existencias limitadas. Cada combinación de modelo, tamaño y tapicería tiene una referencia. Puedes reconciliar el recuento físico, localizar pedidos que mantienen reservas, recibir compras por partes y descargar las referencias filtradas en CSV.

[Recorrido de la demo, reglas de reposición y adaptación a otros comercios](docs/ALMACEN.md)

## Compra de prueba

![Compra con dos sofás, IVA y envío peninsular](docs/compra.jpg)

La tienda recalcula los importes en el servidor y conserva una copia de cada línea en el pedido. La recogida en Valencia es gratuita. El envío peninsular cuesta 59 € por pedido y los precios incluyen un 21 % de IVA. Son condiciones de ejemplo.

El simulador funciona sin cuenta de terceros. Con claves de prueba, el servidor crea una sesión de Stripe Checkout y verifica el pago al volver y mediante eventos firmados. Consulta la [guía de Stripe](docs/PAGOS.md) para probar la integración. Los cobros reales están bloqueados.

![Ficha de pedido en el CRM con entrega, reembolso e historial](docs/pedido.jpg)

## Seguimiento comercial

![Panel comercial con datos de prueba](docs/crm.jpg)

- **Solicitudes** incluye las entradas de la web y las altas manuales del estudio. Permite buscar por contacto, modelo o responsable y filtrar por estado. Cada ficha conserva el mensaje original y el historial de cambios y notas.
- **Clientes** agrupa los pedidos y las solicitudes por correo electrónico. Cada solicitud conserva sus propios datos de contacto. Si corriges un correo, cambia su agrupación.
- **Pedidos** permite buscar por referencia, comprador o pieza, filtrar por pago, cancelar pedidos pendientes, gestionar la entrega y solicitar un reembolso total. Muestra los importes netos del simulador y de Stripe por separado.
- **Agenda** ordena los próximos contactos por fecha. El contador de pendientes incluye los vencidos y los de hoy según la hora de Madrid. Al ganar o perder una venta se elimina su seguimiento pendiente.
- **Importes** suma los presupuestos introducidos por el equipo, en céntimos. La estimación del catálogo se conserva por separado. Las solicitudes presupuestadas y ganadas requieren un importe positivo.
- **Presupuestos** imprime los datos guardados de una ficha con pieza e importe. Las notas internas quedan fuera del PDF. El correo y el teléfono abren las aplicaciones del dispositivo.

La aplicación no emite facturas fiscales ni envía correos automáticos. Las imágenes son conceptuales y los precios y medidas son orientativos.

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
  A --> F[Carrito y compra]
  F <-->|/api/checkout y /api/order| B
  B <-->|Sesiones, eventos y devoluciones| G[Stripe Test]
  C[CRM con sesión] <-->|/api/leads y /api/orders| B
  C <-->|/api/inventory| B
  B <-->|Fichas, pedidos, inventario e historial| D[(SQLite)]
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
| `MIGA_PAYMENTS` | `demo` para el simulador, `stripe` para Stripe Test y `off` para desactivar compras. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Clave de pruebas y secreto de firma del receptor local. Solo en el servidor. |
| `MIGA_URL` | Origen local de retorno de Stripe. Por defecto se deduce de `HOST` y `PORT`. |
| `NODE_ENV` | Con `production` exige clave explícita y activa cookies `Secure`. Requiere HTTPS en el navegador. |

El servidor está pensado para una instancia con almacenamiento persistente. Las sesiones duran ocho horas y se invalidan al reiniciar. El límite de intentos se aplica por dirección del socket, por lo que un proxy inverso puede compartir el límite entre usuarios.

Antes de usar datos reales, configura HTTPS, copias de seguridad y una política de privacidad y conservación adaptada al negocio. El acceso es compartido, sin permisos individuales. Para retirar una ficha, usa **Eliminar ficha**. Esto borra también su historial. Los pedidos y demás solicitudes del mismo correo se conservan.

## Desarrollo y pruebas

- `catalog.js` contiene modelos, tejidos, precios y estados compartidos. Conserva los identificadores de pieza y el orden de los tejidos para mantener las referencias históricas.
- `index.html`, `store.js` y `store.css` implementan la tienda. `crm.html`, `crm.js` y `crm.css` implementan el panel.
- `inventory.js` gestiona saldos, reservas y recepciones. `crm-inventory.js` e `inventory.css` implementan el panel de almacén. `demo.js` genera datos ficticios con la API local.
- `cart.js` y `compra.js` implementan el carrito y la compra. `orders.js` controla importes, persistencia, pagos y entregas. `crm-orders.js` muestra los pedidos.
- `server.js` sirve únicamente los recursos públicos permitidos y controla la API. El cliente usa JSON y la cabecera `X-Miga: 1` para las escrituras. El webhook de Stripe se verifica sobre el cuerpo original firmado.
- WebP y DM Sans se sirven desde el propio proyecto. [Licencia de la fuente](OFL.txt).

### Verificación

Las pruebas del servidor funcionan con Node.js. Las pruebas de navegador requieren las dependencias de desarrollo y Chromium. Ambas baterías crean servidores temporales y usan bases de prueba independientes de `.miga`.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:e2e
```

Si tienes Chromium instalado, puedes omitir la descarga y ejecutar `CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` en Linux.

| Pruebas | Qué cubren |
| --- | --- |
| [Servidor](server.test.js) | Acceso privado, validación, intentos de acceso, conflictos, reintentos, persistencia y caducidad al reiniciar. |
| [Pedidos](orders.test.js) | Importes, direcciones, privacidad, entrega, reintentos, cancelación, SDK de Stripe con transporte simulado, eventos firmados y reembolsos. |
| [Inventario](inventory.test.js) | Privacidad, compras parciales, importes, concurrencia, caducidad, reinicio, envíos, recogidas, cancelaciones y reembolsos. |
| [Navegador](e2e/miga.spec.js) | Almacén, exportación CSV, navegación entre reservas y pedidos, carrito, pago simulado, retorno desde una pasarela simulada de Stripe, entrega, devolución, solicitud, seguimiento, impresión, venta, cierre entre pestañas, caducidad, fallo de red, teclado y ocho tamaños de pantalla. |

---

developed by [albert nieves](https://github.com/albertnieves)
