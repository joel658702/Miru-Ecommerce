import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Miru-Ecommerce",
  description:
    "Plataforma centralizada de pedidos, garantías, transportadoras y finanzas para dropshipping.",
  manifest: "/manifest.webmanifest",
  applicationName: "Miru-Ecommerce",
  appleWebApp: {
    capable: true,
    title: "Miru",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/brand/logo-mark.svg", type: "image/svg+xml" },
    ],
    shortcut: "/brand/logo-mark.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  openGraph: {
    title: "Miru-Ecommerce — Panel Centralizado",
    description:
      "Catálogo, pedidos, garantías y métricas de todas las tiendas en un solo panel.",
    type: "website",
    locale: "es_CO",
  },
};

export const viewport: Viewport = {
  themeColor: "#006A6A",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[var(--color-surface-canvas)] text-[var(--color-neutral-900)] antialiased">
        {children}
      </body>
    </html>
  );
}
