import "server-only";

import { redirect } from "next/navigation";

import type { Rol } from "@/lib/roles";
import { getPerfilActual } from "@/lib/auth/perfil";
import { puedeModificar } from "@/lib/permisos";

/**
 * SEG-01 · Segunda barrera de protección para páginas del servidor.
 *
 * Aunque el middleware ya controle el acceso, cada página protegida
 * vuelve a verificar la sesión y el rol desde el servidor.
 *
 * Política FAIL-CLOSED:
 * - si AUTH_GUARD está mal configurado -> acceso denegado;
 * - si no existe sesión -> login;
 * - si el rol no está permitido -> acceso denegado;
 * - si los permisos no pueden comprobarse -> no se permite modificar.
 */
export async function exigirRol(
  roles: readonly Rol[],
  ruta: string,
): Promise<void> {
  /*
   * SEG-01:
   * antes se permitía continuar cuando AUTH_GUARD != "on".
   * Ahora una configuración incorrecta cierra el acceso.
   */
  if (process.env.AUTH_GUARD !== "on") {
    redirect("/acceso-denegado");
  }

  const perfil =
    await getPerfilActual();

  if (!perfil) {
    redirect(
      `/login?next=${encodeURIComponent(
        ruta,
      )}`,
    );
  }

  if (!roles.includes(perfil.rol)) {
    redirect("/acceso-denegado");
  }
}

/**
 * Determina si una pantalla debe mostrarse
 * únicamente en modo consulta.
 *
 * Esta función solo controla la interfaz.
 * Las operaciones del servidor vuelven a validar
 * los permisos con assertAdmin / assertRol.
 *
 * Política FAIL-CLOSED:
 * si no podemos demostrar permiso de escritura,
 * elegimos el estado más restrictivo.
 */
export async function esSoloLectura(
  ruta: string,
): Promise<boolean> {
  /*
   * Configuración incorrecta:
   * nunca mostrar capacidades de modificación.
   */
  if (process.env.AUTH_GUARD !== "on") {
    return true;
  }

  try {
    const perfil =
      await getPerfilActual();

    if (!perfil) {
      return true;
    }

    return !puedeModificar(
      perfil.rol,
      ruta,
    );
  } catch {
    /*
     * Fail-closed:
     * cualquier fallo de comprobación
     * activa solo lectura.
     */
    return true;
  }
}
