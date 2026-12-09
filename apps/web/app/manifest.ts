import type { MetadataRoute } from "next";

/**
 * Manifest de la aplicación: permite instalarla en el escritorio del PC y
 * añadirla a la pantalla de inicio en Android/iOS.
 *
 * Se sirve en /manifest.webmanifest automáticamente gracias a convención de
 * Next (app/manifest.ts).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Miru-Ecommerce",
    short_name: "Miru",
    description:
      "Centro de control de catálogo, pedidos y métricas de Miru Grow.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0B0A1F",
    theme_color: "#006A6A",
    lang: "es-CO",
    categories: ["business", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
