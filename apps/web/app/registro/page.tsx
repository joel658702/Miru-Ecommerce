"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { getBrowserClient } from "@/src/lib/supabase/client";
import { isSupabaseConfigured } from "@/src/lib/supabase/env";

function mapSignUpError(message: string): string {
  const normalized = message.toLowerCase();

  if (normalized.includes("already registered") || normalized.includes("already exists")) {
    return "Ese correo ya tiene una cuenta. Inicia sesión.";
  }
  if (normalized.includes("rate limit")) {
    return "Demasiados intentos. Espera un momento y vuelve a intentar.";
  }
  if (normalized.includes("password")) {
    return "La contraseña no cumple los requisitos mínimos.";
  }

  return "No fue posible crear la cuenta. Vuelve a intentarlo.";
}

/**
 * Registro de un proveedor.
 *
 * Crea el usuario en Supabase Auth. El negocio (tenant) se crea después, en
 * `/conexiones`, la primera vez que entra: así el alta queda en dos pasos
 * claros y no depende de que la confirmación de correo esté desactivada.
 */
export default function RegistroPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const valid = emailRegex.test(email) && password.length >= 8;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const client = getBrowserClient();
    if (client === null || !valid) {
      return;
    }

    setSubmitting(true);
    const { data, error: signUpError } = await client.auth.signUp({ email, password });
    setSubmitting(false);

    if (signUpError !== null) {
      setError(mapSignUpError(signUpError.message));
      return;
    }

    if (data.session === null) {
      setDone(true);
      return;
    }

    router.replace("/conexiones");
    router.refresh();
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--color-surface-canvas)] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] p-8 shadow-[var(--shadow-level-1)]">
        <h1 className="font-display text-2xl font-bold text-[var(--color-neutral-900)]">
          Crear cuenta
        </h1>
        <p className="mt-1 text-sm text-[var(--color-neutral-500)]">
          Registra tu negocio y conecta tus plataformas.
        </p>

        {!configured && (
          <p className="mt-4 rounded-lg border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3 text-xs text-[var(--color-warning-text)]">
            Este despliegue no tiene Supabase configurado: el registro no está disponible.
          </p>
        )}

        {done ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-[var(--color-neutral-700)]">
              Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div>
              <label
                className="text-xs font-semibold text-[var(--color-neutral-600)]"
                htmlFor="email"
              >
                Correo
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                className="mt-1 w-full rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-canvas)] px-3 py-2 text-sm text-[var(--color-neutral-900)]"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div>
              <label
                className="text-xs font-semibold text-[var(--color-neutral-600)]"
                htmlFor="password"
              >
                Contraseña
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-canvas)] px-3 py-2 text-sm text-[var(--color-neutral-900)]"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={8}
              />
              <p className="mt-1 text-[11px] text-[var(--color-neutral-500)]">
                Mínimo 8 caracteres.
              </p>
            </div>

            {error !== null && <p className="text-xs text-[var(--color-danger-text)]">{error}</p>}

            <button
              type="submit"
              className="w-full rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={!configured || !valid || submitting}
            >
              {submitting ? "Creando cuenta…" : "Crear cuenta"}
            </button>
          </form>
        )}

        <p className="mt-6 text-xs text-[var(--color-neutral-500)]">
          ¿Ya tienes cuenta?{" "}
          <Link href="/login" className="font-semibold text-[var(--color-primary)]">
            Inicia sesión
          </Link>
        </p>
      </div>
    </main>
  );
}
