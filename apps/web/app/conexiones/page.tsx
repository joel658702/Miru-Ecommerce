"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { StatusChip } from "@/components/ui/StatusChip";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { dataSource } from "@/src/data";
import type { ConnectionRecord, DataSourceState, Plataforma } from "@/src/data/data-source";
import { isSupabaseConfigured } from "@/src/lib/supabase/env";

interface TenantInfo {
  id: string;
  nombre: string;
}

const PLATAFORMAS: Plataforma[] = ["MasterShop", "Dropi", "Effi"];

/**
 * Alta de negocio y de conexiones.
 *
 * Solo aparece con Supabase configurado: en modo demo el panel sigue mostrando
 * fixtures y no hay sesión con la que crear nada.
 */
function AdminPanel({
  onChanged,
  conectadas,
}: {
  onChanged: () => void;
  conectadas: Plataforma[];
}) {
  const [tenant, setTenant] = useState<TenantInfo | null | undefined>(undefined);
  const [nombre, setNombre] = useState("");
  const [plataforma, setPlataforma] = useState<Plataforma>("MasterShop");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const response = await fetch("/api/tenant", { cache: "no-store" });
      if (!response.ok) {
        if (!cancelled) setTenant(null);
        return;
      }
      const payload = (await response.json()) as { tenant: TenantInfo | null };
      if (!cancelled) setTenant(payload.tenant);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const createTenant = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/tenant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nombre }),
      });
      const payload = (await response.json()) as { tenant?: TenantInfo; error?: string };

      if (!response.ok || payload.tenant === undefined) {
        setMessage(
          payload.error === "invalid_nombre"
            ? "Escribe un nombre de 2 a 80 caracteres."
            : "No se pudo crear el negocio.",
        );
        return;
      }

      setTenant(payload.tenant);
      setNombre("");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const createConnection = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/connections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plataforma }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        setMessage(
          payload.error === "already_connected"
            ? `${plataforma} ya está conectada en este negocio.`
            : "No se pudo crear la conexión.",
        );
        return;
      }

      onChanged();
    } finally {
      setBusy(false);
    }
  };

  if (tenant === undefined) {
    return null;
  }

  if (tenant === null) {
    return (
      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] p-5 space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--color-neutral-900)]">
          Crea el negocio de este usuario
        </h3>
        <p className="text-xs text-[var(--color-neutral-500)]">
          El panel muestra solo los pedidos y conexiones del negocio que crees aquí.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            className="flex-1 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-canvas)] px-3 py-2 text-sm text-[var(--color-neutral-900)]"
            placeholder="Nombre del negocio"
            value={nombre}
            maxLength={80}
            onChange={(event) => setNombre(event.target.value)}
          />
          <button
            type="button"
            className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={busy || nombre.trim().length < 2}
            onClick={() => void createTenant()}
          >
            Crear negocio
          </button>
        </div>
        {message !== null && <p className="text-xs text-[var(--color-danger-text)]">{message}</p>}
      </div>
    );
  }

  const disponibles = PLATAFORMAS.filter((item) => !conectadas.includes(item));

  return (
    <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[var(--color-neutral-900)]">
            Conectar plataforma
          </h3>
          <p className="text-xs text-[var(--color-neutral-500)]">
            {tenant.nombre} · una conexión por plataforma
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-canvas)] px-3 py-2 text-sm text-[var(--color-neutral-900)]"
            value={disponibles.includes(plataforma) ? plataforma : (disponibles[0] ?? "")}
            onChange={(event) => setPlataforma(event.target.value as Plataforma)}
            disabled={disponibles.length === 0}
          >
            {disponibles.length === 0 ? (
              <option value="">Todas conectadas</option>
            ) : (
              disponibles.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={busy || disponibles.length === 0}
            onClick={() => void createConnection()}
          >
            Conectar
          </button>
        </div>
      </div>
      {message !== null && <p className="text-xs text-[var(--color-danger-text)]">{message}</p>}
    </div>
  );
}

function ConexionesContent() {
  const searchParams = useSearchParams();
  const stateParam = (searchParams.get("state") as DataSourceState) ?? "data";

  const [connections, setConnections] = useState<ConnectionRecord[]>([]);
  const [loading, setLoading] = useState(stateParam === "loading");
  const [error, setError] = useState<string | null>(null);

  const loadConnections = useCallback(async (targetState: DataSourceState) => {
    if (targetState === "loading") {
      setLoading(true);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await dataSource.getConnections(targetState);
      setConnections(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar conexiones.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConnections(stateParam);
  }, [stateParam, loadConnections]);

  const refresh = () => void loadConnections("data");

  if (loading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState
        title="Error al consultar conexiones"
        description={error}
        onRetry={() => void loadConnections("data")}
      />
    );
  }

  if (connections.length === 0 || stateParam === "empty") {
    return (
      <div className="space-y-6">
        {isSupabaseConfigured() && <AdminPanel onChanged={refresh} conectadas={[]} />}
        <EmptyState
          title="Sin integraciones configuradas"
          description="Conecta una plataforma para recibir sus eventos."
          actionLabel="Restablecer"
          onAction={() => void loadConnections("data")}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-neutral-900)]">
          Conexiones y Webhooks
        </h1>
        <p className="mt-1 text-sm text-[var(--color-neutral-500)]">
          Monitoreo de ingesta canónica Miru v1 con verificación HMAC-SHA256 y ventana ±5 min
        </p>
      </div>

      {isSupabaseConfigured() && (
        <AdminPanel onChanged={refresh} conectadas={connections.map((conn) => conn.plataforma)} />
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {connections.map((conn) => (
          <div
            key={conn.id}
            className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] p-5 shadow-[var(--shadow-level-1)] space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <StatusChip domain="plataforma" status={conn.plataforma} />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-success-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--color-success-text)] border border-[var(--color-success-border)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--color-success-solid)]"
                    aria-hidden="true"
                  />
                  <span>Activa</span>
                </span>
              </div>

              <div>
                <p className="text-xs font-semibold text-[var(--color-neutral-500)] uppercase">
                  {conn.plataforma === "MasterShop"
                    ? "URL de webhook (con token)"
                    : "Endpoint canónico"}
                </p>
                <p className="mt-1 font-mono text-xs text-[var(--color-neutral-800)] bg-[var(--color-surface-canvas)] p-2 rounded-lg border border-[var(--color-border-subtle)] break-all">
                  {conn.webhookUrl}
                </p>
                {!conn.hasToken && (
                  <p className="mt-1 text-[11px] text-[var(--color-danger-text)]">
                    Falta el secreto en el servidor: la URL no autentica.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                <div>
                  <span className="text-[var(--color-neutral-500)]">Último evento:</span>
                  <p className="font-medium text-[var(--color-neutral-800)]">{conn.ultimoEvento}</p>
                </div>
                <div>
                  <span className="text-[var(--color-neutral-500)]">Eventos hoy:</span>
                  <p className="font-mono font-bold text-[var(--color-neutral-900)]">
                    {conn.eventosHoy}
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-[var(--color-border-subtle)] pt-3 text-[11px] text-[var(--color-neutral-500)] flex items-center justify-between">
              <span>Contrato {conn.versionContrato}</span>
              <span className="font-semibold text-[var(--color-primary)]">ACK &lt; 500 ms</span>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] p-5 space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--color-neutral-900)]">
          Especificación de Seguridad de Webhooks (D-07)
        </h3>
        <ul className="text-xs text-[var(--color-neutral-600)] space-y-1.5 list-disc list-inside">
          <li>Validación HMAC-SHA256 del body crudo antes de cualquier deserialización.</li>
          <li>Ventana estricta de timestamp ±300 segundos (±5 minutos).</li>
          <li>
            Idempotencia por unicidad en{" "}
            <code className="font-mono text-[var(--color-neutral-800)]">
              (connection_id, external_event_id)
            </code>
            .
          </li>
          <li>Respuesta inmediata 200 OK en &lt; 500 ms y delegación asíncrona hacia BullMQ.</li>
        </ul>
      </div>
    </div>
  );
}

export default function ConexionesPage() {
  return (
    <AppShell title="Conexiones">
      <Suspense
        fallback={
          <div className="h-64 rounded-xl border border-[var(--color-border-subtle)] animate-pulse" />
        }
      >
        <ConexionesContent />
      </Suspense>
    </AppShell>
  );
}
