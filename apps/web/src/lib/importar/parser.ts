/**
 * Parser del catálogo de bodega en PDF.
 *
 * El PDF del proveedor no trae código ni tabla: cada página es una foto con el
 * nombre partido en trozos ("ODYSSEY" / "AOUD"), la marca con espaciado raro
 * ("A r m a f"), las notas en minúscula y una línea "Precio: $ 42.000".
 *
 * Se resuelve por tamaño de fuente y por listas cerradas, no por posición:
 *   - nombre       → los trozos grandes (>= 55 px)
 *   - marca        → coincide con una marca conocida, ignorando espacios/acentos
 *   - presentación → cualquier "N ml" del texto, más Mini/Cofre/Baúl/Estuche
 *   - costo        → la línea "Precio:"
 *   - notas        → el resto en minúscula
 */

export interface ItemTexto {
  texto: string;
  x: number;
  y: number;
  size: number;
}

export interface FilaPdf {
  pagina: number;
  marca: string;
  nombre: string;
  presentacion: string;
  costoCentavos: number | null;
  notas: string;
  crudo: string;
}

/** Marcas del catálogo real. Se comparan sin espacios, acentos ni mayúsculas. */
const MARCAS = [
  "Armaf",
  "Lattafa",
  "Mubarak",
  "Carolina Herrera",
  "Al Haramain",
  "Bharara",
  "Moschino",
  "Paris Hilton",
  "Versace",
  "Afnan",
  "Orientica",
  "Ariana Grande",
  "Creed",
  "Hugo Boss",
  "Le Labo",
  "Paco Rabanne",
  "Tommy Hilfiger",
  "Xerjoff",
  "Bvlgari",
  "Montale",
  "Dior",
  "Escada",
  "Giorgio Armani",
  "Jean Paul Gaultier",
  "Lacoste",
  "Louis Vuitton",
  "Parfums de Marly",
  "Victorinox",
  "Valentino",
  "Victorias Secret",
  "Nishane",
  "Amouage",
  "Maison Alhambra",
  "Khamrah",
  "Rabanne",
  "Fragance World",
  "Riiffs",
  "Ameer Al Oudh",
];

const PLANTILLA = new Set([
  "perfumes",
  "colombia",
  "catalogo",
  "perfumesluxury",
  "perfumesluxur",
  "luxury",
  "referenciasdisponibles",
  "arabes",
  "perfumesarabes",
]);

const PRESENTACION_ESPECIAL = /(mini|cofre|baul|estuche|set|pack|viajero|travel|recarga|refill|decant)/i;

/** Sin acentos, sin signos, minúsculas y sin espacios: "A r m a f" → "armaf". */
export function clave(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

const MARCAS_CLAVE = MARCAS.map((m) => ({ nombre: m, clave: clave(m) })).sort(
  (a, b) => b.clave.length - a.clave.length,
);

function esPlantilla(texto: string): boolean {
  const c = clave(texto);
  if (c.length === 0) return true;
  if (PLANTILLA.has(c)) return true;
  return c.startsWith("perfumes") || c.startsWith("catalogo");
}

/** "1 0 0 m l" → "100 ml"; "M i n i" → "Mini". */
function normalizarPresentacion(texto: string, conMl: boolean): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  const compacto = clave(texto); // sin espacios: "100ml"
  const ml = compacto.match(/(\d{1,3})ml/);
  const especial = limpio.match(PRESENTACION_ESPECIAL);
  const palabra = especial?.[0] ?? "";
  const capitalizada =
    palabra.length > 0 ? palabra.charAt(0).toUpperCase() + palabra.slice(1).toLowerCase() : "";

  if (ml !== null && capitalizada !== "") return `${capitalizada} · ${ml[1]} ml`;
  if (ml !== null) return `${ml[1]} ml`;
  if (capitalizada !== "") return capitalizada;
  if (conMl) return "100 ml"; // presentación por defecto cuando el PDF no la dice
  return "";
}

function detectarMarca(items: ItemTexto[]): { marca: string; indice: number } {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item === undefined) continue;
    const c = clave(item.texto);
    if (c.length < 4) continue;
    const encontrada = MARCAS_CLAVE.find((m) => m.clave === c);
    if (encontrada !== undefined) return { marca: encontrada.nombre, indice: i };
  }
  return { marca: "", indice: -1 };
}

/**
 * "C L U B D E N U I T" → "CLUBDENUIT".
 *
 * El PDF dibuja algunos títulos letra por letra. Sin reconstruir palabras por
 * posición no se puede saber dónde termina cada una, así que se juntan las
 * letras sueltas y el dueño corrige el nombre en la vista previa si hace falta.
 */
function colapsarLetrasSueltas(texto: string): string {
  const tokens = texto.split(" ").filter(Boolean);
  if (tokens.length < 3) return texto;
  const sueltas = tokens.filter((t) => t.length === 1).length;
  if (sueltas / tokens.length < 0.5) return texto;

  let salida = "";
  let buffer = "";
  for (const t of tokens) {
    if (t.length === 1) {
      buffer += t;
    } else {
      salida += buffer + " ";
      buffer = "";
      salida += t + " ";
    }
  }
  salida += buffer;
  return salida.replace(/\s+/g, " ").trim();
}

export function parsearPagina(items: ItemTexto[]): FilaPdf {
  const ordenados = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const crudo = ordenados.map((i) => i.texto).join(" | ");

  let costoCentavos: number | null = null;
  const nombre: string[] = [];
  const notas: string[] = [];
  let presentacion = "";

  const { marca, indice: indiceMarca } = detectarMarca(ordenados);

  for (let i = 0; i < ordenados.length; i++) {
    const item = ordenados[i];
    if (item === undefined) continue;
    const texto = item.texto.replace(/\s+/g, " ").trim();
    if (texto.length === 0 || esPlantilla(texto)) continue;
    if (i === indiceMarca) continue;

    // Costo
    const precio = texto.match(/precio\s*:?\s*\$?\s*([\d.,\s]+)/i);
    if (precio) {
      const digitos = (precio[1] ?? "").replace(/\D/g, "");
      if (digitos.length > 0) costoCentavos = Number(digitos) * 100;
      continue;
    }

    // Presentación: ml en cualquier tamaño, o palabras de formato
    if (/(\d\s*){1,3}m\s*l/i.test(texto) || PRESENTACION_ESPECIAL.test(texto)) {
      const normalizada = normalizarPresentacion(texto, true);
      if (normalizada !== "") {
        presentacion = presentacion === "" ? normalizada : `${presentacion} ${normalizada}`.trim();
      }
      continue;
    }

    const c = clave(texto);
    if (c.length === 0) continue;

    // Nombre: trozos grandes o texto en mayúsculas
    const mayusculas = texto === texto.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(texto);
    if (item.size >= 55 || mayusculas) {
      nombre.push(texto);
      continue;
    }

    // Resto: notas olfativas
    if (texto.length <= 40) notas.push(texto);
  }

  const nombreCrudo = nombre.join(" ").replace(/\s+/g, " ").trim();

  return {
    pagina: 0,
    marca,
    nombre: colapsarLetrasSueltas(nombreCrudo),
    presentacion: presentacion === "" ? "100 ml" : presentacion,
    costoCentavos,
    notas: notas.join(", ").replace(/\s+/g, " ").trim(),
    crudo,
  };
}
