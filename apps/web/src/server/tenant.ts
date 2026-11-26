import type { SupabaseClient } from "@supabase/supabase-js";

export interface TenantRow {
  id: string;
  nombre: string;
}

/**
 * Tenant al que pertenece el usuario de la sesión.
 *
 * No filtra por `user_id` a mano: `tenant_members` y `tenants` tienen RLS por
 * pertenencia, así que la consulta ya devuelve solo lo que puede ver.
 */
export async function currentTenant(client: SupabaseClient): Promise<TenantRow | null> {
  const { data: membership, error: membershipError } = await client
    .from("tenant_members")
    .select("tenant_id")
    .limit(1)
    .maybeSingle<{ tenant_id: string }>();

  if (membershipError !== null) {
    throw membershipError;
  }

  if (membership === null) {
    return null;
  }

  const { data, error } = await client
    .from("tenants")
    .select("id, nombre")
    .eq("id", membership.tenant_id)
    .maybeSingle<TenantRow>();

  if (error !== null) {
    throw error;
  }

  return data;
}
