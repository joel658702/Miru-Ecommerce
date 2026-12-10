"use client";

import React, { useCallback, useRef, useState } from "react";

import { subirImagenes } from "../actions";

/**
 * Subida de imágenes desde el equipo.
 *
 * Tres formas, porque cada una se usa en un momento distinto:
 *   - elegir archivos (móvil y escritorio),
 *   - arrastrar y soltar,
 *   - pegar con Ctrl+V una imagen copiada (captura de pantalla, web...).
 *
 * La imagen se sube al Storage y se devuelve la URL pública; el padre decide
 * si la añade al final del listado.
 */
export function SubidorImagenes({
  slug,
  onSubidas,
}: {
  slug: string;
  onSubidas: (urls: string[]) => void;
}): React.JSX.Element {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const subir = useCallback(
    async (archivos: File[]) => {
      const imagenes = archivos.filter((a) => a.type.startsWith("image/"));
      if (imagenes.length === 0) return;

      setCargando(true);
      setError(null);
      try {
        const fd = new FormData();
        fd.set("slug", slug);
        for (const archivo of imagenes.slice(0, 6)) fd.append("archivos", archivo);

        const resultado = await subirImagenes(fd);
        if (resultado.ok) {
          onSubidas(resultado.urls);
        } else {
          setError(resultado.error);
        }
      } catch {
        setError("No se pudo subir la imagen");
      } finally {
        setCargando(false);
        if (inputRef.current !== null) inputRef.current.value = "";
      }
    },
    [slug, onSubidas],
  );

  return (
    <div className="mt-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setArrastrando(true);
        }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastrando(false);
          void subir(Array.from(e.dataTransfer.files));
        }}
        onPaste={(e) => {
          const archivos = Array.from(e.clipboardData.files);
          if (archivos.length > 0) {
            e.preventDefault();
            void subir(archivos);
          }
        }}
        tabIndex={0}
        role="button"
        aria-label="Subir imágenes: arrastra, pega o elige archivos"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm transition ${
          arrastrando
            ? "border-[var(--color-accent-emerald)] bg-[var(--color-success-bg)]"
            : "border-[var(--color-border-interactive)] hover:bg-[var(--color-neutral-100)]"
        }`}
      >
        {cargando ? (
          <span className="text-[var(--color-neutral-600)]">Subiendo…</span>
        ) : (
          <>
            <span className="font-medium text-[var(--color-neutral-800)]">
              Arrastra, pega (Ctrl+V) o haz clic para elegir
            </span>
            <span className="mt-1 text-xs text-[var(--color-neutral-500)]">
              JPG, PNG, WEBP o AVIF · máx. 5 MB · hasta 6 a la vez
            </span>
          </>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        multiple
        className="hidden"
        onChange={(e) => {
          const archivos = Array.from(e.target.files ?? []);
          void subir(archivos);
        }}
      />

      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-[var(--color-danger-text)]">
          {error}
        </p>
      )}
    </div>
  );
}
