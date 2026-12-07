import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  getRol,
  type Rol,
} from "@/lib/roles";

/**
 * SEG-01 · Protección de operaciones del servidor.
 *
 * Estas comprobaciones se ejecutan dentro de Server Actions
 * y otras operaciones protegidas.
 *
 * Política FAIL-CLOSED:
 * si la identidad o los permisos no pueden comprobarse,
 * la operación se rechaza.
 */

const ERROR_AUTENTICACION =
  "Debes iniciar sesión para realizar esta acción.";

const ERROR_PERMISOS =
  "No tienes permisos para esta acción.";

const ERROR_VERIFICACION =
  "No fue posible verificar tus permisos para realizar esta acción.";

/**
 * Verifica que quien ejecuta una acción tenga alguno
 * de los roles permitidos.
 *
 * Devuelve:
 * - null -> acceso permitido;
 * - mensaje -> operación rechazada.
 *
 * El rol siempre se obtiene desde la BD.
 */
export async function assertRol(
  roles: readonly Rol[],
): Promise<string | null> {
  /*
   * SEG-01:
   * Una configuración incorrecta nunca debe desactivar
   * silenciosamente el control de acceso.
   */
  if (
    process.env.AUTH_GUARD !== "on"
  ) {
    return ERROR_VERIFICACION;
  }

  try {
    const supabase =
      await createClient();

    const {
      data: { user },
      error,
    } =
      await supabase.auth.getUser();

    if (error) {
      return ERROR_VERIFICACION;
    }

    if (!user) {
      return ERROR_AUTENTICACION;
    }

    const rol = await getRol(
      supabase,
      user.id,
    );

    if (!roles.includes(rol)) {
      return ERROR_PERMISOS;
    }

    return null;
  } catch {
    /*
     * Fail-closed:
     * cualquier problema inesperado rechaza la operación.
     */
    return ERROR_VERIFICACION;
  }
}

/**
 * Verifica específicamente que quien ejecuta
 * la operación sea Administrador.
 */
export async function assertAdmin(): Promise<
  string | null
> {
  return assertRol(["Administrador"]);
}
