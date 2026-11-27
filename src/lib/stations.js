/* FUWA POS — a dónde va cada item de una orden.

   Hay dos destinos de preparación y se comportan de forma DISTINTA a propósito:

     cocina → sale una comanda por la impresora térmica de la cocina.
              No hay pantalla ni usuario: el cocinero trabaja con el papel.
     barra  → aparece en el tablero (KDS) del barista.
              No se imprime nada: el papel ahí sobra y se acumula.

   El destino lo pone la categoría del producto, y un grupo de opciones puede
   desviar SUS opciones a la otra estación: así el café que incluye un desayuno
   llega a barra aunque el plato se haga en cocina. Ver splitForPrep.

   El ticket del cliente es un tercer camino que NO usa esta división: lleva
   todos los items, porque es la cuenta que se cobra.

   Importado por el cliente y por el servidor. El servidor es quien decide de
   verdad (una tablet con el menú viejo no puede desviar un item), pero el
   cliente usa las mismas funciones para poder mostrar "esto va a cocina" antes
   de enviar. */

export const STATIONS = ["barra", "cocina"];

/* Un café vende sobre todo bebidas, así que una categoría sin destino asignado
   cae en barra. Es la opción segura: un item que va a barra por error se ve en
   pantalla y alguien reacciona; uno que va a cocina por error se imprime en un
   cuarto donde quizá no hay nadie mirando. */
export const DEFAULT_STATION = "barra";

export function stationOf(catId, cats) {
  const cat = (cats || []).find((c) => c.id === catId);
  const s = cat && cat.station;
  return STATIONS.includes(s) ? s : DEFAULT_STATION;
}

/* Destino de un grupo de opciones.

   Un grupo SIN `station` se prepara donde se prepare el producto, que es lo
   normal: los huevos al gusto los hace quien hace el desayuno. Solo los grupos
   marcados a mano se desvían, y de ahí que `home` sea la respuesta por defecto:
   marcar un grupo es una decisión explícita del gerente, no un accidente. */
export function stationOfMod(groupId, modGroups, home) {
  const g = modGroups && modGroups[groupId];
  const s = g && g.station;
  return STATIONS.includes(s) ? s : home;
}

/* Separa las líneas por destino. Devuelve siempre las dos llaves aunque vengan
   vacías, para que quien consume no tenga que defenderse de undefined.

   Una línea puede necesitar DOS manos. El desayuno Chapín lo hace la cocina,
   pero el café que incluye lo prepara el barista, y hasta que esto existió la
   línea entera se imprimía en cocina: el barista nunca se enteraba del café y
   el cliente se quedaba esperándolo.

   Por eso lo que se parte aquí no es la venta sino la INSTRUCCIÓN de preparar:

     - la línea se queda en la estación de su categoría, pero sin los
       modificadores que se preparan en otro lado (la comanda de cocina ya no
       menciona un café que ahí nadie hace);
     - por cada estación ajena sale una línea DERIVADA que solo nombra esas
       opciones, con `parentName` para que el barista sepa a qué plato acompaña
       y no lo entregue suelto.

   La derivada es papel y pantalla, nunca dinero: va con `basePrice: 0` y sin
   size ni mods justamente para que valga Q0 si algún día alguien le pasa
   lineTotal por error. El cobro, el ticket del cliente y el inventario siguen
   leyendo la línea original completa, que no se toca. */
export function splitForPrep(lines, cats, modGroups) {
  const out = { barra: [], cocina: [] };
  for (const l of lines || []) {
    const home = stationOf(l.catId, cats);
    const propios = [];
    const ajenos = new Map(); // estación -> modificadores que le tocan

    for (const m of l.mods || []) {
      const st = stationOfMod(m.group, modGroups, home);
      if (st === home) {
        propios.push(m);
        continue;
      }
      if (!ajenos.has(st)) ajenos.set(st, []);
      ajenos.get(st).push(m);
    }

    // Sin nada que desviar, la línea viaja tal cual: el caso de siempre.
    if (!ajenos.size) {
      out[home].push(l);
      continue;
    }

    out[home].push({ ...l, mods: propios });
    for (const [st, suyos] of ajenos) {
      out[st].push({
        ...l,
        // Sufijo en el uid: la derivada convive con la original en el mismo
        // tablero y React necesita distinguirlas.
        uid: `${l.uid}@${st}`,
        name: suyos.map((m) => m.name).join(" + "),
        parentName: l.name,
        derived: true,
        basePrice: 0,
        size: null,
        mods: [],
      });
    }
  }
  return out;
}

/* Líneas vivas: las que siguen contando para el KDS, el ticket y el total.

   Una línea anulada NO se borra del arreglo. Se marca y se queda, porque es la
   prueba de que existió: se imprimió una comanda por ella, se descontó
   inventario y luego se devolvió. Borrarla dejaría un hueco inexplicable entre
   el papel que salió de la cocina y lo que registra el sistema. */
export const activeLines = (lines) => (lines || []).filter((l) => !l.voided);

/* Líneas que todavía no se han mandado a preparar.

   Al enviar se le estampa `sentSeq` a cada línea. Así, cuando la mesa pide dos
   postres más y se vuelve a enviar, la cocina recibe una comanda que dice
   "AGREGADO" con solo esos dos, en vez de reimprimir la orden completa y que
   alguien prepare de nuevo lo que ya salió.

   Una línea anulada nunca está pendiente: ya se envió y ya se canceló. */
export const pendingLines = (lines) => (lines || []).filter((l) => !l.sentSeq && !l.voided);

export const stampSent = (lines, seq) =>
  (lines || []).map((l) => (l.sentSeq || l.voided ? l : { ...l, sentSeq: seq }));
