/**
 * Emparejador entre las filas del PDF y los productos ya existentes.
 *
 * El PDF no trae código: el único puente es el texto. Tres reglas, en orden:
 *
 *   1. CONTENCIÓN — el nombre del PDF está dentro del nombre del producto (o al
 *      revés), comparando sin espacios ni acentos. "yumyum" ⊂ "armafyumyum50ml".
 *      Si hay varios candidatos, gana el de nombre más corto ("Asad" antes que
 *      "Asad Elixir"); si empatan, es DUDA y la decide el dueño.
 *   2. SIMILITUD — sin contención, si se parece mucho (errores de ortografía del
 *      proveedor: "Kanufa" vs "Kunafa"), también es DUDA, nunca "nuevo".
 *   3. NADA — se propone como NUEVO.
 *
 * Duplicar a ciegas es peor que preguntar: un duplicado arrastra una imagen
 * vacía y dos verdades sobre el mismo perfume.
 */

import { clave, type FilaPdf } from "./parser";

export interface ProductoExistente {
  slug: string;
  name: string;
  active: boolean;
}

export type EstadoFila = "auto" | "dudosa" | "nueva" | "ignorar";

export interface FilaEmparejada extends FilaPdf {
  estado: EstadoFila;
  candidatos: ProductoExistente[];
  elegido: ProductoExistente | null;
  motivo: string;
}

/** Páginas de sección del catálogo: no son productos. */
const SECCIONES = /^(perfumeros|en orden alfabetico|arabes|precio|disponibles|referencias|indice|contenido)/i;

function tokens(nombre: string): number {
  return nombre.split(/\s+/).filter((t) => t.length > 1).length;
}

/** Distancia de Levenshtein normalizada a 0..1 (1 = idénticos). */
function similitud(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  const m = a.length, n = b.length;
  let previa: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const actual: number[] = [i];
    for (let j = 1; j <= n; j++) {
      const coste = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      actual[j] = Math.min(
        (actual[j - 1] ?? 0) + 1,
        (previa[j] ?? 0) + 1,
        (previa[j - 1] ?? 0) + coste,
      );
    }
    previa = actual;
  }
  return 1 - (previa[n] ?? 0) / Math.max(m, n);
}

export function emparejar(
  filas: FilaPdf[],
  productos: ProductoExistente[],
): FilaEmparejada[] {
  const indice = productos.map((p) => ({ p, k: clave(p.name) }));

  return filas.map((fila) => {
    const texto = fila.nombre.trim();

    // Basura de maquetación
    if (texto.length < 4 || SECCIONES.test(texto)) {
      return { ...fila, estado: "ignorar" as const, candidatos: [], elegido: null, motivo: "página de sección" };
    }

    const k = clave(`${fila.marca}${fila.nombre}`);
    const kSinMarca = clave(fila.nombre);

    // 1. Contención
    const contienen = indice.filter(
      ({ k: kb }) => kb.includes(k) || k.includes(kb) || kb.includes(kSinMarca),
    );

    if (contienen.length > 0) {
      const ordenados = [...contienen].sort(
        (a, b) => tokens(a.p.name) - tokens(b.p.name) || a.p.name.length - b.p.name.length,
      );
      const primero = ordenados[0];
      const segundo = ordenados[1];

      if (primero === undefined) {
        return { ...fila, estado: "nueva" as const, candidatos: [], elegido: null, motivo: "sin candidato" };
      }

      const empateConSegundo =
        segundo !== undefined && tokens(segundo.p.name) === tokens(primero.p.name);

      if (contienen.length === 1 || !empateConSegundo) {
        return {
          ...fila,
          estado: "auto" as const,
          candidatos: ordenados.map((c) => c.p),
          elegido: primero.p,
          motivo: "coincide con el producto existente",
        };
      }

      return {
        ...fila,
        estado: "dudosa" as const,
        candidatos: ordenados.slice(0, 5).map((c) => c.p),
        elegido: null,
        motivo: `${contienen.length} productos parecidos`,
      };
    }

    // 2. Similitud por errores de ortografía del proveedor
    const parecidos = indice
      .map(({ p, k: kb }) => ({ p, s: similitud(kSinMarca, kb) }))
      .filter((x) => x.s >= 0.82)
      .sort((a, b) => b.s - a.s);

    const primeroParecido = parecidos[0];
    if (primeroParecido !== undefined) {
      return {
        ...fila,
        estado: "dudosa" as const,
        candidatos: parecidos.slice(0, 5).map((x) => x.p),
        elegido: null,
        motivo: `nombre parecido (${(primeroParecido.s * 100).toFixed(0)} %)`,
      };
    }

    // 3. Nuevo
    return {
      ...fila,
      estado: "nueva" as const,
      candidatos: [],
      elegido: null,
      motivo: "no existe en el catálogo",
    };
  });
}
