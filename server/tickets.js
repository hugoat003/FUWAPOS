/* FUWA POS — armado de los dos papeles que salen del sistema.

   comanda  → cocina. Qué preparar y para qué mesa. SIN precios: al cocinero no
              le sirven y ocupan la columna donde va la cantidad.
   ticket   → cliente. La cuenta completa, con todos los items (los de cocina y
              los de barra) porque es lo que se cobra.

   Las dos se arman desde el payload guardado en print_jobs, no desde la orden
   viva. Es deliberado: si un ticket se reintenta media hora después, tiene que
   salir igual que cuando se generó, aunque la orden ya se haya editado. */

import { Ticket, COLS_80 } from "./escpos.js";
import { FUWA_LOGO } from "./logo.js";

const Q = (n) => "Q" + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

const subtitulo = (l) =>
  [l.size && l.size.name, ...(l.mods || []).map((m) => m.name)].filter(Boolean).join(", ");

/* ------------------------------------------------------------- comanda */
export function buildComanda(p) {
  const t = new Ticket(COLS_80);

  t.align("center").bold(true);
  /* Doble alto y ancho: el cocinero lee esto de reojo desde la plancha.
     La cancelación además va subrayada y con banda de asteriscos arriba y
     abajo: es el único papel que pide DEJAR de hacer algo, y confundirlo con
     una comanda normal significa preparar justo lo que se acaba de cancelar. */
  if (p.cancelacion) {
    t.line("*".repeat(t.cols));
    t.size(0x11).underline(true).line("CANCELAR").underline(false).size(0x00);
    t.line("*".repeat(t.cols));
  } else {
    t.size(0x11).line(p.reimpresion ? "*** REIMPRESION ***" : p.agregado ? "*** AGREGADO ***" : "COMANDA");
    t.size(0x00);
  }

  t.size(0x11).line("#" + p.number).size(0x00);
  t.bold(false);

  if (p.table) t.size(0x01).bold(true).line("MESA " + p.table.label).bold(false).size(0x00);
  else t.line(p.orderType || "Para llevar");

  /* Pedido de PedidosYa: en grande, para que cocina sepa que va al repartidor
     (empaque para llevar) y lo distinga de un "para llevar" del mostrador. */
  if (p.peya) {
    t.size(0x11).bold(true).line("PEYA").bold(false).size(0x00);
    if (p.peya.ref) t.size(0x01).line("Pedido " + p.peya.ref).size(0x00);
  }

  t.line(p.time || "");
  t.align("left").rule("=");

  for (const l of p.lines) {
    t.bold(true).size(0x01);
    t.line((p.cancelacion ? "NO HACER: " : "") + l.qty + " x " + l.name);
    t.size(0x00).bold(false);
    /* Línea derivada: son opciones de otro plato que se preparan aquí. Sin esta
       referencia salen como un item suelto y nadie sabe con qué van. */
    if (l.parentName) t.wrap("para: " + l.parentName, 4);
    const sub = subtitulo(l);
    if (sub) t.wrap(sub, 4);
    /* La nota va destacada: es donde vienen las alergias y los "sin cebolla".
       En una línea derivada se aclara de qué plato viene, porque ahí la nota se
       escribió para el pedido entero y no para esta opción suelta. */
    if (l.note) t.bold(true).wrap((l.parentName ? "nota de " + l.parentName + ": " : ">> ") + l.note, 4).bold(false);
    t.line();
  }

  if (p.cancelacion && p.motivo) t.wrap("Motivo: " + p.motivo);

  t.rule("=");
  t.align("center").line(p.cashier || "");
  // La comanda NO abre cajón: en cocina no hay.
  return t.cut().build();
}

/* -------------------------------------------------------- ticket cliente */
export function buildTicket(p) {
  const t = new Ticket(COLS_80);

  t.align("center").raster(FUWA_LOGO).feed(1);
  t.bold(true).size(0x11).line(p.business || "FUWA").size(0x00);
  if (p.tagline) t.line(p.tagline);
  if (p.address) t.wrap(p.address);
  if (p.nit) t.line("NIT: " + p.nit);
  t.bold(false).feed(1);

  t.align("left");
  t.row("Orden #" + p.number, p.time || "");
  t.row(p.orderType || "", p.table ? "Mesa " + p.table.label : "");
  t.row("Atendio", p.cashier || "");
  t.rule();

  for (const l of p.lines) {
    const importe = Q(l.lineTotal);
    // El nombre puede no caber junto al precio; row() lo baja solo.
    t.row(l.qty + " " + l.name, importe);
    const sub = subtitulo(l);
    if (sub) t.wrap(sub, 4);
    if (l.note) t.wrap("* " + l.note, 4);
  }

  t.rule();

  /* Una cortesía no se cobró, así que el papel no puede leerse como un recibo:
     un "TOTAL Q0.00" seguido de "Gracias por su visita" es un comprobante de
     nada. Lo que sí sirve es dejar constancia de qué se regaló, cuánto valía en
     carta y a quién se le dio, para que el gerente pueda cuadrarlo después. */
  if (p.courtesy) {
    t.row("Valor en carta", Q(p.courtesy.value || 0));
    t.feed(1);
    t.align("center").bold(true).size(0x01).line("CORTESIA").size(0x00);
    t.line("consumo de personal").bold(false);
    if (p.courtesy.note) t.feed(1).wrap(p.courtesy.note);
    t.feed(1).align("left").row("Autorizo", p.cashier || "");
    t.feed(1).align("center");
    if (p.footer) t.wrap(p.footer);
    return t.cut().build(); // sin cajón: no entró dinero
  }

  t.row("Subtotal", Q(p.subtotal));
  if (p.tip > 0) t.row("Propina", Q(p.tip));
  t.bold(true).size(0x01).row("TOTAL", Q(p.total)).size(0x00).bold(false);
  t.feed(1);

  t.row("Forma de pago", p.method || "");
  if (p.received != null && p.method === "efectivo") {
    t.row("Recibido", Q(p.received));
    t.row("Cambio", Q(p.change));
  }

  t.feed(1).align("center");
  t.line("Gracias por su visita");
  if (p.footer) t.wrap(p.footer);

  // El cajón solo se abre si de verdad entró efectivo a la caja.
  if (p.method === "efectivo") t.drawer();
  return t.cut().build();
}

export function render(job) {
  const p = JSON.parse(job.payload);
  return job.kind === "comanda" ? buildComanda(p) : buildTicket(p);
}
