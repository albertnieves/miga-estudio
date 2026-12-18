# Inventario y compras a proveedores

[MIGA Estudio](../README.md) · [Pagos y reembolsos](PAGOS.md) · [Fases pendientes](../ROADMAP.md)

¿Qué podemos vender hoy? ¿Qué está reservado? ¿Qué falta por recibir y cuánto vale? El panel **Almacén** del CRM reúne estas decisiones por referencia de producto.

![Panel de ejemplo con pedidos de clientes y compras a proveedores](almacen.jpg)

## Recorrido de la demo

Desde la raíz del proyecto, con Node.js 24 o posterior, ejecuta ambos comandos.

```sh
npm ci
npm run demo
```

La terminal muestra una dirección local del CRM y una clave aleatoria de uso temporal. Inicia sesión y entra en **Almacén**. La aplicación usa una base en memoria, escucha en la interfaz local y simula los pagos. Al cerrar el proceso se pierden los cambios de esta demo. Para conservar una instalación propia con datos de prueba, usa `npm start`.

**1. Detecta una falta de existencias.** Busca `M02-MAN`, el sofá Nube de dos plazas en mandarina. Hay tres unidades físicas y dos reservadas. Queda una disponible. El mínimo es dos y el objetivo siete, por lo que la tienda propone comprar seis. Abre **Pedidos con reserva** y sigue la referencia hasta su ficha.

**2. Registra una compra.** Vuelve a **Almacén** y abre la misma referencia. En **Nueva compra a proveedor** introduce un proveedor ficticio, seis unidades, un coste unitario de 480 € sin IVA y una fecha prevista. Al guardar, hay seis unidades en camino y sigue quedando una disponible para vender. La recomendación desaparece porque el saldo previsto ya alcanza siete. La compra se registra internamente. La aplicación no contacta con el proveedor.

**3. Recibe una entrega parcial.** Filtra por **Recepciones atrasadas** y abre Lino en pistacho. En la demo inicial hay cinco unidades pendientes a 516 € cada una. Registra la recepción de dos. Las existencias físicas pasan de dos a cuatro y quedan tres en camino, valoradas en 1.548 € sin IVA. **Cancelar pendientes** cierra únicamente el resto de esa compra.

<img src="recepcion.jpg" width="320" alt="Recepción parcial de la compra de Lino desde el móvil">

**4. Prepara la revisión de compras.** Filtra por **Para reponer** y pulsa **Exportar CSV**. El archivo incluye solo las referencias filtradas, con unidades, mínimos, objetivos, cantidades sugeridas, coste pendiente y fecha de la próxima entrega. Usa UTF-8, separador de punto y coma y coma decimal. Excluye clientes, proveedores y texto libre.

Las tarjetas superiores siempre muestran los totales del almacén. El importe junto al buscador corresponde a las referencias visibles y suma todas sus compras abiertas, incluso si hay varios proveedores por referencia. Es el valor neto de las unidades pendientes de recepción. Para calcular deudas o pagos pendientes se necesitaría conciliar las facturas.

## Activación y movimientos

En una base nueva o anterior a la actualización, las 25 combinaciones empiezan **bajo pedido**, sin límite de venta. Para gestionar existencias abre una referencia, marca **Controlar existencias**, define mínimo y objetivo, guarda y registra el recuento inicial con su motivo. Mientras el saldo sea cero la variante aparecerá agotada. Los pedidos anteriores a la activación se mantienen como estaban. Descuenta sus compromisos pendientes al establecer el saldo inicial.

| Operación | Efecto |
| --- | --- |
| Añadir al carrito o pedir presupuesto | No retiene mercancía. |
| Tramitar un pedido | Valida y reserva todas las líneas controladas en una transacción. Si una falla, no se guarda ninguna. |
| Reintentar el mismo pedido | Reutiliza el registro y las reservas existentes. |
| Cancelación, caducidad o reembolso total antes de la salida | Libera las reservas. Conserva el saldo físico. |
| Pago aprobado o recogida preparada | Conserva las reservas hasta la salida. |
| Envío en camino o recogida entregada | Descuenta el saldo físico una vez y retira la reserva. |
| Reembolso después de la salida | No aumenta el inventario. Verifica la devolución física antes de introducir un recuento justificado. |
| Recepción de proveedor | Incrementa el saldo físico y reduce el pendiente por las unidades recibidas. |

**Disponible** equivale al saldo físico menos las reservas. Si el disponible más las entradas pendientes es menor o igual al mínimo, la recomendación es la diferencia hasta el objetivo. Incluso las entradas atrasadas se siguen contando hasta que se cancelan o se reciben. El panel señala los retrasos según la fecha de Madrid.

Cada referencia conserva un historial de movimientos. La ficha muestra los últimos 50. Los cambios manuales exigen la revisión vigente y el recuento físico nunca puede quedar por debajo de lo reservado. Ante un conflicto, cierra la ficha y pulsa **↻** para comprobar el nuevo estado antes de reintentar.

Las reservas pendientes de pago del simulador caducan a los 30 minutos y se liberan en la siguiente consulta de disponibilidad, pedidos o inventario. En Stripe Test se espera confirmación del proveedor. Si falta un evento de caducidad, usa **Consultar Stripe** en el pedido. Un reembolso parcial externo requiere revisión y conserva la reserva si aún no hubo salida. El panel no reparte un importe parcial entre productos.

## Otros comercios

| Comercio | Referencia equivalente | Qué habría que adaptar |
| --- | --- | --- |
| Iluminación | Lámpara, acabado y temperatura de luz | Catálogo, potencias, imágenes y condiciones de envío. |
| Colchonería | Modelo, medida y firmeza | Dimensiones, fabricación bajo pedido y recogida del producto anterior. |
| Bicicletas | Modelo, talla y color | Números de serie, montaje y garantías por unidad. |

La primera adaptación que probaría es iluminación. El control de variantes, disponibilidad y compras por unidades se puede reutilizar. Habría que separar el catálogo, los atributos y la marca del código específico de sofás antes de ofrecer otra instalación.

## Alcance de portfolio

La versión actual gestiona un almacén y una referencia por compra a proveedor, con un acceso compartido al CRM. La API pública de disponibilidad devuelve la referencia y el saldo disponible de las variantes controladas. Solo el CRM autenticado puede consultar proveedores, costes y movimientos. Se mantienen pendientes los permisos por operador, las copias y restauración probadas, los albaranes, las devoluciones por línea y la conciliación externa de pagos. La demo no está desplegada ni se ofrece comercialmente.
