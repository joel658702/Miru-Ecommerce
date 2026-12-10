"use client";

import React, { useCallback, useMemo, useState, useTransition } from "react";

import { parsearPagina, type ItemTexto } from "@/src/lib/importar/parser";
import { emparejar, type FilaEmparejada, type ProductoExistente } from "@/src/lib/importar/matcher";

import { aplicarImportacion, type ResultadoImportacion } from "./actions";

type Decision = {
  accion: "actualizar" | "crear" | "reactivar" | "ignorar";
  slug?: string;
};

const pesos = (c: number): string =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(
    Math.round(c / 100),
  );

export function Importador({ productos }: { productos: ProductoExistente[] }): React.JSX.Element {
  const [filas, setFilas] = useState<FilaEmparejada[]>([]);
  const [decisiones, setDecisiones] = useState<Record<number, Decision>>({});
  const [archivo, setArchivo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [multiplicador, setMultiplicador] = useState(3);
  const [stockDefecto, setStockDefecto] = useState(3);
  const [desactivarAusentes, setDesactivarAusentes] = useState(true);
  const [pendiente, startTransition] = useTransition();

  const contar = useMemo(() => {
    const c = { actualizar: 0, crear: 0, ignorar: 0, reactivar: 0 };
    for (const d of Object.values(decisiones)) c[d.accion] += 1;
    return c;
  }, [decisiones]);

  const dudosasSinResolver = useMemo(
    () => filas.filter((f, i) => f.estado === "dudosa" && (decisiones[i]?.accion ?? "ignorar") === "ignorar"),
    [filas, decisiones],
  );

  const procesarPdf = useCallback(
    async (file: File) => {
      setCargando(true);
      setError(null);
      setResultado(null);
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const data = new Uint8Array(await file.arrayBuffer());
        const doc = await pdfjs.getDocument({ data }).promise;

        const crudas = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          // pdfjs devuelve TextItem y TextMarkedContent mezclados; solo el
          // primero trae texto y transformación.
          const crudos = tc.items as Array<{ str?: string; transform?: number[]; height?: number }>;
          const items: ItemTexto[] = crudos
            .filter((it) => typeof it.str === "string")
            .map((it) => ({
              texto: it.str ?? "",
              x: Math.round(it.transform?.[4] ?? 0),
              y: Math.round(it.transform?.[5] ?? 0),
              size: Math.round(it.height ?? 0),
            }))
            .filter((i: ItemTexto) => i.texto.trim().length > 0);

          const fila = parsearPagina(items);
          if (fila.nombre.trim().length >= 4) crudas.push({ ...fila, pagina: p });
        }

        const emparejadas = emparejar(crudas, productos);
        setFilas(emparejadas);
        setArchivo(file.name);

        // Decisiones iniciales: lo automático se aplica, lo dudoso espera.
        const inicial: Record<number, Decision> = {};
        emparejadas.forEach((f, i) => {
          if (f.estado === "auto" && f.elegido !== null) {
            inicial[i] = { accion: "actualizar", slug: f.elegido.slug };
          } else if (f.estado === "nueva") {
            inicial[i] = { accion: "crear" };
          } else {
            inicial[i] = { accion: "ignorar" };
          }
        });
        setDecisiones(inicial);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo leer el PDF");
      } finally {
        setCargando(false);
      }
    },
    [productos],
  );

  const decidir = (indice: number, decision: Decision): void => {
    setDecisiones((prev) => ({ ...prev, [indice]: decision }));
  };

  const aplicar = (): void => {
    startTransition(async () => {
      const payload = {
        archivo,
        multiplicador,
        stockDefecto,
        desactivarAusentes,
        filas: filas.map((f, i) => {
          const d = decisiones[i] ?? { accion: "ignorar" as const };
          return {
            accion: d.accion,
            slug: d.slug ?? f.elegido?.slug,
            nombre: f.nombre,
            marca: f.marca,
            presentacion: f.presentacion,
            costo_cents: f.costoCentavos,
          };
        }),
      };
      const r = await aplicarImportacion(payload);
      setResultado(r);
    });
  };

  if (filas.length === 0) {
    return (
      <div className="space-y-4">
        <label className="block rounded-lg border-2 border-dashed border-[var(--color-border-interactive)] p-8 text-center hover:bg-[var(--color-neutral-100)]">
          <span className="font-medium">Sube el PDF de bodega</span>
          <span className="mt-1 block text-xs text-[var(--color-neutral-500)]">
            Se procesa en tu navegador: el archivo no se sube a ningún servidor.
          </span>
          <input
            type="file"
            accept="application/pdf"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void procesarPdf(f);
            }}
          />
        </label>
        {cargando && <p className="text-sm text-[var(--color-neutral-600)]">Leyendo el PDF…</p>}
        {error !== null && <p className="text-sm text-[var(--color-danger-text)]">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-5">
        {[
          { t: "Actualizar", v: contar.actualizar, c: "text-[var(--color-neutral-900)]" },
          { t: "Nuevos", v: contar.crear, c: "text-[var(--color-accent-emerald)]" },
          { t: "Reactivar", v: contar.reactivar, c: "text-[var(--color-neutral-900)]" },
          { t: "Ignorar", v: contar.ignorar, c: "text-[var(--color-neutral-500)]" },
          { t: "Por decidir", v: dudosasSinResolver.length, c: "text-[var(--color-danger-text)]" },
        ].map((k) => (
          <div key={k.t} className="rounded-lg border border-[var(--color-border-subtle)] p-3">
            <div className="text-xs uppercase tracking-wide text-[var(--color-neutral-500)]">{k.t}</div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${k.c}`}>{k.v}</div>
          </div>
        ))}
      </section>

      {dudosasSinResolver.length > 0 && (
        <section className="rounded-lg border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4">
          <h2 className="text-sm font-semibold text-[var(--color-danger-text)]">
            {dudosasSinResolver.length} por decidir: ¿son el mismo producto?
          </h2>
          <div className="mt-3 space-y-3">
            {filas.map((f, i) =>
              f.estado === "dudosa" && (decisiones[i]?.accion ?? "ignorar") === "ignorar" ? (
                <div key={i} className="rounded border border-[var(--color-border-subtle)] bg-white p-3">
                  <div className="text-sm">
                    <span className="font-medium">{f.nombre}</span>
                    <span className="text-[var(--color-neutral-500)]"> ({f.marca || "sin marca"}) · {f.presentacion} · pág. {f.pagina}</span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {f.candidatos.map((c) => (
                      <label key={c.slug} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={`duda-${i}`}
                          onChange={() => decidir(i, { accion: "actualizar", slug: c.slug })}
                        />
                        <span>Es {c.name}</span>
                      </label>
                    ))}
                    <label className="flex items-center gap-2 text-sm">
                      <input type="radio" name={`duda-${i}`} onChange={() => decidir(i, { accion: "crear" })} />
                      <span className="font-medium">Es un producto nuevo</span>
                    </label>
                    <label className="flex items-center gap-2 text-sm text-[var(--color-neutral-500)]">
                      <input type="radio" name={`duda-${i}`} onChange={() => decidir(i, { accion: "ignorar" })} />
                      <span>Ignorar esta página</span>
                    </label>
                  </div>
                </div>
              ) : null,
            )}
          </div>
        </section>
      )}

      <section className="rounded-lg border border-[var(--color-border-subtle)]">
        <h2 className="border-b border-[var(--color-border-subtle)] px-4 py-2 text-sm font-semibold">
          Filas del PDF ({filas.length})
        </h2>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[var(--color-neutral-100)] text-left uppercase tracking-wide text-[var(--color-neutral-600)]">
              <tr>
                <th className="px-3 py-2">Pág.</th>
                <th className="px-3 py-2">Producto del PDF</th>
                <th className="px-3 py-2">Costo</th>
                <th className="px-3 py-2">Venta (×{multiplicador})</th>
                <th className="px-3 py-2">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border-subtle)]">
              {filas.map((f, i) => {
                const d = decisiones[i] ?? { accion: "ignorar" };
                return (
                  <tr key={i} className={d.accion === "ignorar" ? "opacity-50" : ""}>
                    <td className="px-3 py-1.5 tabular-nums">{f.pagina}</td>
                    <td className="px-3 py-1.5">
                      <div className="font-medium">{f.nombre}</div>
                      <div className="text-[var(--color-neutral-500)]">
                        {f.marca || "—"} · {f.presentacion}
                        {f.elegido !== null && d.accion === "actualizar" && (
                          <> → {productos.find((p) => p.slug === d.slug)?.name ?? f.elegido.name}</>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {f.costoCentavos === null ? "—" : pesos(f.costoCentavos)}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {f.costoCentavos === null ? "—" : pesos(f.costoCentavos * multiplicador)}
                    </td>
                    <td className="px-3 py-1.5">
                      <select
                        value={d.accion}
                        onChange={(e) => {
                          const accion = e.target.value as Decision["accion"];
                          decidir(i, {
                            accion,
                            slug: accion === "actualizar" ? (d.slug ?? f.elegido?.slug ?? f.candidatos[0]?.slug) : undefined,
                          });
                        }}
                        className="rounded border border-[var(--color-border-interactive)] px-2 py-1"
                      >
                        <option value="actualizar">Actualizar</option>
                        <option value="crear">Crear</option>
                        <option value="reactivar">Reactivar</option>
                        <option value="ignorar">Ignorar</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 rounded-lg border border-[var(--color-border-subtle)] p-4 sm:grid-cols-3">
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
          <span className="text-xs text-[var(--color-neutral-500)]">Costo × {multiplicador} = precio de venta</span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Stock al reactivar</span>
          <input
            type="number"
            min={0}
            value={stockDefecto}
            onChange={(e) => setStockDefecto(Number(e.target.value))}
            className="mt-1 w-full rounded border border-[var(--color-border-interactive)] px-2 py-1.5"
          />
          <span className="text-xs text-[var(--color-neutral-500)]">Solo si el producto estaba inactivo</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={desactivarAusentes}
            onChange={(e) => setDesactivarAusentes(e.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            Desactivar los que no vienen en el PDF
            <span className="block text-xs text-[var(--color-neutral-500)]">No se borran: conservan sus imágenes</span>
          </span>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={aplicar}
          disabled={pendiente || dudosasSinResolver.length > 0}
          className="rounded-md bg-[var(--color-accent-emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {pendiente ? "Aplicando…" : "Aplicar importación"}
        </button>
        <button
          type="button"
          onClick={() => {
            setFilas([]);
            setDecisiones({});
            setResultado(null);
          }}
          className="rounded-md border border-[var(--color-border-interactive)] px-3 py-2 text-sm"
        >
          Subir otro PDF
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
