# Pagos de prueba y gestión de pedidos

[Volver a MIGA](../README.md) · [Código del servidor de pedidos](../orders.js) · [Pruebas](../orders.test.js)

El proyecto de portfolio funciona en local con datos ficticios. El modo Stripe usa la API de pruebas de Stripe Checkout para pagos con tarjeta en euros. Las pruebas automáticas ejecutan el SDK oficial con un transporte HTTP simulado. **Falta verificar el recorrido con una cuenta de Stripe Test** antes de dar por validada la integración externa.

## Demostración sin credenciales

Con Node.js 24, ejecuta `npm ci` y `npm start` sin variables de Stripe. Abre [la tienda](http://127.0.0.1:3000), añade varias piezas y tramita el pedido. El distintivo **Simulador local** identifica este modo. Puedes probar un rechazo, volver a intentarlo o cancelar. No se piden datos bancarios.

La demo admite hasta diez piezas en total, con recogida gratuita en Valencia o envío de 59 € por pedido a la España peninsular. El código postal se filtra por provincia. No se comprueba la existencia de la dirección. Los precios incluyen un IVA ilustrativo del 21 %. Para cambiar estas condiciones revisa [el catálogo](../catalog.js), la validación del servidor y las pruebas.

## Conectar Stripe Test

1. Prepara una cuenta de pruebas e instala la [CLI oficial de Stripe](https://docs.stripe.com/stripe-cli). Usa siempre la misma cuenta y el mismo entorno de pruebas para la CLI y la clave del servidor.
2. En un terminal inicia la sesión de la CLI y deja abierto el receptor de eventos.

```sh
stripe login
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,charge.refunded,refund.updated,refund.failed --forward-to http://127.0.0.1:3000/api/stripe/webhook
```

3. Crea un archivo local `.env` en la raíz, excluido de Git. Sustituye los marcadores por la clave secreta de pruebas del panel de Stripe y el secreto de firma que imprime **ese receptor** al iniciarse. No compartas el archivo, las claves ni capturas de la terminal.

```dotenv
MIGA_PAYMENTS=stripe
MIGA_URL=http://127.0.0.1:3000
STRIPE_SECRET_KEY=sk_test_REEMPLAZAR
STRIPE_WEBHOOK_SECRET=whsec_REEMPLAZAR
```

4. En otro terminal ejecuta `npm start`. Abre exactamente [http://127.0.0.1:3000](http://127.0.0.1:3000) y comprueba que la compra indica **Stripe · Pruebas**. Cambiar entre `localhost` y `127.0.0.1` cambia el almacenamiento del navegador. Si cambias el puerto, ajusta también `PORT`, `MIGA_URL` y el destino del receptor.
5. Tramita un pedido nuevo. La tienda envía a Stripe el correo ficticio, las líneas, el transporte y la referencia. Introduce los datos de [tarjeta de prueba](https://docs.stripe.com/testing) únicamente en la página de Stripe. Para un pago aprobado usa `4242 4242 4242 4242`, una fecha futura y un CVC de tres cifras. Para probar un rechazo usa `4000 0000 0000 0002`.
6. Verifica el resultado en el panel de pruebas de Stripe, en **Mis pedidos** y en **Pedidos** del [CRM](http://127.0.0.1:3000/crm). Comprueba que la CLI recibió una respuesta 200 al reenviar el evento. Repite el ensayo cerrando la pestaña antes del retorno y confirma que el evento actualiza el CRM.
7. Prueba la devolución desde **Reembolsar todo**. Si queda en curso, pulsa **Comprobar reembolso**. Contrasta el importe en Stripe y actualiza la vista del comprador. En otro pedido vuelve desde Stripe sin pagar y cancela desde la ficha de MIGA.

Al terminar, detén el receptor. Para usar de nuevo el simulador, retira las variables de Stripe y `MIGA_PAYMENTS` y reinicia el servidor. Cada pedido conserva su proveedor de origen. Conviene cerrar los pendientes antes de cambiar de modo.

## Decisiones de implementación

- **Importes.** El servidor valida las combinaciones, cantidades, datos de entrega y consentimiento. Calcula precios y transporte en céntimos y rechaza cualquier diferencia con el total mostrado. SQLite conserva los conceptos, medidas, cantidades, precios e IVA del pedido.
- **Acceso.** Cada carrito tiene una clave aleatoria de 256 bits. La base guarda su resumen SHA-256. La referencia de la URL es insuficiente para consultar el pedido. El navegador conserva las claves de los últimos 20 pedidos. Quien tenga acceso a ese perfil puede consultar sus estados y cancelar pedidos pendientes. Olvidar enlaces elimina el acceso local y conserva las fichas del CRM. No hay recuperación por correo ni cuenta de comprador.
- **Confirmación.** El servidor verifica la firma del cuerpo original del evento y descarta repeticiones por identificador. También consulta la sesión al volver. Antes de registrar el pago exige coincidencia de sesión, referencia, moneda, importe y modo de prueba, además del estado de pago confirmado. MIGA no recibe números de tarjeta.
- **Reintentos.** Si se corta la conexión, vuelve a tramitar el mismo carrito sin modificarlo. La misma clave recupera el pedido. Las peticiones de creación de sesión y reembolso incluyen claves de idempotencia. Una creación de sesión sin respuesta caduca al consultarla tras 24 horas. Modificar el carrito inicia una compra distinta.
- **Inventario.** El servidor reserva las piezas con [control de existencias](ALMACEN.md) al crear el pedido. El simulador libera las reservas pendientes tras 30 minutos al consultar el inventario o los pedidos. Stripe mantiene la reserva hasta confirmar el resultado.
- **Entrega.** Solo se puede avanzar un pedido pagado. Tras la preparación se marca en camino o listo para recoger y finalmente entregado. El panel registra cada cambio y rechaza ediciones con una revisión antigua. Para cancelar una sesión abierta, el servidor solicita primero su caducidad en Stripe.
- **Reembolsos.** El CRM solicita devoluciones totales. Los eventos de cargos reembolsados externamente pueden reflejar devoluciones parciales. Un pedido con devolución parcial requiere revisión manual. El neto resta lo reembolsado y excluye pendientes de pago, cancelados y caducados. Se muestra separado de los presupuestos ganados.

## Límites de esta versión

Con `MIGA_PAYMENTS=off` se desactivan las compras. Fuera del desarrollo local los pagos quedan desactivados por defecto. El servidor rechaza la activación del simulador o de Stripe fuera de ese entorno y rechaza las claves de producción para Stripe. No hay despliegue, cobros reales, transporte contratado, notificaciones automáticas ni facturación fiscal. El justificante imprimible es de prueba.

Antes de plantear un uso comercial hay que verificar los eventos de la cuenta de pruebas, la conciliación de eventos perdidos y devoluciones externas, y las condiciones legales, operativas y de seguridad del [roadmap](../ROADMAP.md).
