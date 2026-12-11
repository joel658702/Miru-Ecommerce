"use client";

import React, { useMemo, useState, useTransition } from "react";

import { aplicarCarga, type FilaCarga, type ResultadoCarga } from "./actions";

export interface SkuExistente {
  sku: string;
  nombre: string;
  activo: boolean;
}

/** Quita acentos y normaliza para comparar cabeceras. */
const norm = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Parser CSV: soporta comas o punto y coma, comillas y saltos CRLF. */
function parseCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let campo = "";
  let fila: string[] = [];
  let entreComillas = false;

  const limpio = texto.replace(/^\uFEFF/, "");
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entreComillas) {
      if (c === '"') {
        if (limpio[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          entreComillas = false;
        }
      } else {
        campo += c;
      }
      continue;
    }
    if (c === '"') {
      entreComillas = true;
    } else if (c === "," || c === ";") {
      fila.push(campo);
      campo = "";
    } else if (c === "\n") {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
    } else if (c !== "\r") {
      campo += c;
    }
  }
  if (campo.length > 0 || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas.filter((f) => f.some((c) => c.trim() !== ""));
}

const SINONIMOS: Record<string, string[]> = {
  codigo: ["codigo", "sku", "ref", "referencia", "code"],
  marca: ["marca", "brand", "casa"],
  nombre: ["nombre", "producto", "name"],
  presentacion: ["presentacion", "ml", "tamano", "size"],
  costo: ["costo", "precio_costo", "preciocosto", "cost", "precio compra"],
  cantidad: ["cantidad", "stock", "unidades", "qty"],
  activo: ["activo", "estado", "active"],
};

function mapearCabeceras(cabecera: string[]): Record<string, number> {
  const mapa: Record<string, number> = {};
  cabecera.forEach((col, i) => {
    const c = norm(col);
    for (const [campo, alias] of Object.entries(SINONIMOS)) {
      if (alias.some((a) => c === a || c.startsWith(a))) {
        if (mapa[campo] === undefined) mapa[campo] = i;
        break;
      }
    }
  });
  return mapa;
}

/** "42.000" o "$42.000" → 4200000 centavos. */
function aCentavos(crudo: string): number | null {
  const digitos = (crudo ?? "").replace(/[^\d]/g, "");
  if (digitos === "") return null;
  const pesos = Number(digitos);
  return Number.isSafeInteger(pesos) ? pesos * 100 : null;
}

const pesos = (c: number): string =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(
    Math.round(c / 100),
  );

export function CargadorCsv({ existentes }: { existentes: SkuExistente[] }): React.JSX.Element {
  const [filas, setFilas] = useState<FilaCarga[]>([]);
  const [archivo, setArchivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoCarga | null>(null);
  const [multiplicador, setMultiplicador] = useState(3);
  const [desactivarAusentes, setDesactivarAusentes] = useState(true);
  const [pendiente, startTransition] = useTransition();

  const porSku = useMemo(() => new Map(existentes.map((e) => [e.sku, e])), [existentes]);

  const analisis = useMemo(() => {
    const nuevas = filas.filter((f) => !porSku.has(f.codigo));
    const actualizan = filas.filter((f) => porSku.has(f.codigo));
    const codigos = new Set(filas.map((f) => f.codigo));
    const ausentes = existentes.filter((e) => e.activo && !codigos.has(e.sku));
    return { nuevas, actualizan, ausentes };
  }, [filas, porSku, existentes]);

  const procesar = (texto: string, nombreArchivo: string): void => {
    setError(null);
    setResultado(null);
    const tabla = parseCsv(texto);
    if (tabla.length < 2) {
      setError("El archivo está vacío o no tiene filas de datos.");
      return;
    }

    const mapa = mapearCabeceras(tabla[0] ?? []);
    if (mapa.codigo === undefined || mapa.nombre === undefined) {
      setError("Faltan columnas obligatorias: codigo y nombre. Revisa la cabecera.");
      return;
    }

    const salida: FilaCarga[] = [];
    for (let i = 1; i < tabla.length; i++) {
      const f = tabla[i] ?? [];
      const codigo = (f[mapa.codigo] ?? "").trim();
      if (codigo.length < 3) continue;
      const activoTxt = norm(f[mapa.activo ?? -1] ?? "si");
      salida.push({
        codigo,
        marca: (f[mapa.marca ?? -1] ?? "").trim(),
        nombre: (f[mapa.nombre] ?? "").trim(),
        presentacion: (f[mapa.presentacion ?? -1] ?? "").trim() || "100 ml",
        costoCentavos: aCentavos(f[mapa.costo ?? -1] ?? ""),
        cantidad: Number((f[mapa.cantidad ?? -1] ?? "0").replace(/[^\d]/g, "")) || 0,
        activo: !["no", "false", "0", "inactivo"].includes(activoTxt),
      });
    }

    if (salida.length === 0) {
      setError("Ninguna fila tiene un código válido.");
      return;
    }
    setFilas(salida);
    setArchivo(nombreArchivo);
  };

  const aplicar = (): void => {
    startTransition(async () => {
      const r = await aplicarCarga(filas, multiplicador, desactivarAusentes, archivo);
      setResultado(r);
      if (r.ok) setFilas([]);
    });
  };

  const descargarPlantilla = (): void => {
    const cab = "codigo,marca,nombre,presentacion,costo,cantidad,activo";
    const cuerpo = existentes
      .map((e) => `${e.sku},,${e.nombre},100 ml,,0,${e.activo ? "si" : "no"}`)
      .join("\n");
    const csv = `\uFEFF${cab}\n${cuerpo}\n`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "inventario-rumi.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (filas.length === 0) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border-2 border-dashed border-[var(--color-border-interactive)] p-6 text-center">
          <label className="block cursor-pointer">
            <span className="font-medium">Sube el archivo CSV</span>
            <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
              Se procesa en tu navegador. Nada se aplica hasta que confirmes.
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void f.text().then((t) => procesar(t, f.name));
              }}
            />
          </label>
        </div>

        <div className="rounded-lg border border-[var(--color-border-subtle)] p-4">
          <p className="text-sm font-medium">¿No tienes el archivo?</p>
          <p className="mt-1 text-xs text-[var(--color-neutral-500)]">
            Descarga la plantilla con tus {existentes.length} productos: abre, edita precios y
            cantidades, borra los agotados, añade filas nuevas y guárdala como CSV.
          </p>
          <button
            type="button"
            onClick={descargarPlantilla}
            className="mt-2 rounded-md border border-[var(--color-border-interactive)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--color-neutral-100)]"
          >
            Descargar plantilla CSV
          </button>
        </div>

        {error !== null && <p className="text-sm text-[var(--color-danger-text)]">{error}</p>}
        {resultado !== null && resultado.ok && (
          <p className="text-sm text-[var(--color-success-text)]">{resultado.resumen}</p>
        )}
        {resultado !== null && !resultado.ok && (
          <p className="text-sm text-[var(--color-danger-text)]">Error: {resultado.error}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-4">
        {[
          { t: "Nuevos", v: analisis.nuevas.length, c: "text-[var(--color-accent-emerald)]" },
          { t: "Actualizar", v: analisis.actualizan.length, c: "text-[var(--color-neutral-900)]" },
          { t: "Se desactivarán", v: desactivarAusentes ? analisis.ausentes.length : 0, c: "text-[var(--color-danger-text)]" },
          { t: "En el archivo", v: filas.length, c: "text-[var(--color-neutral-600)]" },
        ].map((k) => (
          <div key={k.t} className="rounded-lg border border-[var(--color-border-subtle)] p-3">
            <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">{k.t}</div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${k.c}`}>{k.v}</div>
          </div>
        ))}
      </section>

      {desactivarAusentes && analisis.ausentes.length > 0 && (
        <section className="rounded-lg border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4">
          <p className="text-sm font-semibold text-[var(--color-danger-text)]">
            Estos {analisis.ausentes.length} productos no vienen en el archivo y quedarán ocultos:
          </p>
          <p className="mt-2 text-xs text-[var(--color-danger-text)]">
            {analisis.ausentes.slice(0, 12).map((a) => a.nombre).join(" · ")}
            {analisis.ausentes.length > 12 && ` … y ${analisis.ausentes.length - 12} más`}
          </p>
          <p className="mt-2 text-xs text-[var(--color-neutral-600)]">
            No se borran: conservan sus imágenes y vuelven solos cuando reaparezcan en un archivo.
          </p>
        </section>
      )}

      <section className="rounded-lg border border-[var(--color-border-subtle)]">
        <h2 className="border-b border-[var(--color-border-subtle)] px-4 py-2 text-sm font-semibold">
          Contenido del archivo ({filas.length})
        </h2>
        <div className="max-h-[380px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[var(--color-neutral-100)] text-left uppercase tracking-wide text-[var(--color-neutral-600)]">
              <tr>
                <th className="px-3 py-2">Código</th>
                <th className="px-3 py-2">Producto</th>
                <th className="px-3 py-2">Costo</th>
                <th className="px-3 py-2">Venta (×{multiplicador})</th>
                <th className="px-3 py-2">Stock</th>
                <th className="px-3 py-2">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border-subtle)]">
              {filas.map((f) => {
                const existe = porSku.has(f.codigo);
                return (
                  <tr key={f.codigo}>
                    <td className="px-3 py-1.5 font-mono text-[11px]">{f.codigo}</td>
                    <td className="px-3 py-1.5">
                      {f.marca !== "" && <span className="text-[var(--color-neutral-500)]">{f.marca} </span>}
                      {f.nombre} <span className="text-[var(--color-neutral-500)]">· {f.presentacion}</span>
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {f.costoCentavos === null ? "—" : pesos(f.costoCentavos)}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {f.costoCentavos === null ? "—" : pesos(f.costoCentavos * multiplicador)}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">{f.cantidad}</td>
                    <td className="px-3 py-1.5">
                      <span
                        className={
                          existe
                            ? "text-[var(--color-neutral-600)]"
                            : "font-semibold text-[var(--color-accent-emerald)]"
                        }
                      >
                        {existe ? "actualiza" : "nuevo"}
                      </span>
                      {!f.activo && <span className="ml-1 text-[var(--color-danger-text)]">· inactivo</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 rounded-lg border border-[var(--color-border-subtle)] p-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium">Multiplicador de precio</span>
          <input
            type="number"
            min={1}
            max={20}
            step={0.5}
            value={multiplicador}
            onChange={(e) => setMultiplicador(Number(e.target.value))}
            className="mt-1 w-full rounded border border-[var(--color-border-interactive)] px-2 py-1.5"
          />
          <span className="text-xs text-[var(--color-neutral-500)]">costo × {multiplicador} = precio de venta</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={desactivarAusentes}
            onChange={(e) => setDesactivarAusentes(e.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            Desactivar los que no vienen en el archivo
            <span className="block text-xs text-[var(--color-neutral-500)]">
              No se borran: conservan sus imágenes
            </span>
          </span>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={aplicar}
          disabled={pendiente}
          className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {pendiente ? "Aplicando…" : "Aplicar inventario"}
        </button>
        <button
          type="button"
          onClick={() => {
            setFilas([]);
            setError(null);
          }}
          className="rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm"
        >
          Cambiar archivo
        </button>
        {resultado !== null && (
          <span
            className={`text-sm ${resultado.ok ? "text-[var(--color-success-text)]" : "text-[var(--color-danger-text)]"}`}
          >
            {resultado.ok ? resultado.resumen : `Error: ${resultado.error}`}
          </span>
        )}
      </div>
    </div>
  );
}
