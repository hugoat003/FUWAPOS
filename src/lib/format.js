/* FUWA POS — helpers de formato y cálculo de líneas del carrito. */

// Moneda (Quetzal)
export function money(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return "Q" + v.toFixed(2);
}

// Hora corta para la gráfica del dashboard (8 -> "8a", 15 -> "3p")
export function fmtHour(h) {
  h = +h;
  const ap = h >= 12 ? "p" : "a";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return hr + ap;
}

// Precio unitario de una línea ya configurada (base + tamaño + modificadores)
export function lineUnit(line) {
  let p = line.basePrice;
  if (line.size) p += line.size.delta;
  (line.mods || []).forEach((m) => (p += m.delta));
  return p;
}

export function lineTotal(line) {
  return lineUnit(line) * line.qty;
}

/* --------------------------------------------------------------- cortesía

   Comida que se regala al personal. Se prepara, se imprime y descuenta el
   inventario igual que cualquier orden — lo único que no pasa es el cobro:
   entra Q0 y el costo de los ingredientes queda como consumo del negocio,
   igual que un gasto.

   No es un método de pago aunque viaje en el mismo campo: es la ausencia de
   uno. Por eso todo lo que suma dinero (arqueo, ticket promedio, ingresos)
   tiene que excluirla explícitamente y no confiar en que su total sea cero.

   Vive en este módulo porque lo necesitan las dos orillas: las pantallas para
   pintarla distinto y el servidor (server/db.js) para forzar el importe a cero
   sin creerle a la tablet. */
export const CORTESIA = "cortesia";
export const esCortesia = (payment) => !!payment && payment.method === CORTESIA;

/* Nombre del método para pantallas y ticket. Lo desconocido cae a "Tarjeta",
   que es la regla que ya usaban el arqueo y el servidor. */
export function methodLabel(method) {
  if (method === "efectivo") return "Efectivo";
  if (method === CORTESIA) return "Cortesía";
  return "Tarjeta";
}

// Suma lo cobrado en órdenes válidas (no anuladas) por método de pago,
// desglosando los pagos divididos en sus partes.
function sumByMethod(orders, keep) {
  return orders
    .filter((o) => !o.voided && !esCortesia(o.payment))
    .reduce((s, o) => {
      const parts = o.payment.split ? o.payment.parts : [{ method: o.payment.method, total: o.payment.total }];
      return s + parts.filter((p) => keep(p.method)).reduce((s2, p) => s2 + p.total, 0);
    }, 0);
}
export const cashFromOrders = (orders) => sumByMethod(orders, (m) => m === "efectivo");
// Todo lo que no es efectivo cuenta como tarjeta (misma regla que el servidor).
// La cortesía ya quedó fuera en sumByMethod: no es dinero de ninguna forma.
export const cardFromOrders = (orders) => sumByMethod(orders, (m) => m !== "efectivo");

/* Lo regalado al personal en un conjunto de órdenes: `value` a precio de carta
   (lo que se dejó de vender) y `cost` en ingredientes (lo que costó de verdad).
   Ambos los estampa el servidor al cobrar; aquí solo se suman. */
export function courtesyFromOrders(orders) {
  let value = 0, cost = 0, count = 0;
  for (const o of orders || []) {
    if (o.voided || !esCortesia(o.payment)) continue;
    count += 1;
    value += Number(o.payment.courtesy?.value) || 0;
    cost += Number(o.payment.courtesy?.cost) || 0;
  }
  return { count, value: Math.round(value * 100) / 100, cost: Math.round(cost * 100) / 100 };
}

/* Movimientos de efectivo de la caja registrados como gastos. Las salidas
   restan y las entradas suman; el resto de métodos ("otro") no toca la caja. */
export function cashMovesFromExpenses(expenses) {
  let out = 0;
  let cashIn = 0;
  for (const e of expenses || []) {
    if (e.method !== "efectivo") continue;
    if ((e.kind || "salida") === "entrada") cashIn += e.amount;
    else out += e.amount;
  }
  return { cashExpenses: out, cashIn };
}

// Efectivo disponible en caja ahora mismo (para no dejarla en negativo).
export function availableCashNow(openingCash, orders, expenses) {
  const { cashExpenses, cashIn } = cashMovesFromExpenses(expenses);
  return openingCash + cashFromOrders(orders) + cashIn - cashExpenses;
}
