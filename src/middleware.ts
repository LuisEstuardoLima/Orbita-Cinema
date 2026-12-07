import { createServerClient } from "@supabase/ssr";
import {
  NextResponse,
  type NextRequest,
} from "next/server";

import { getRol } from "@/lib/roles";
import {
  puedeAcceder,
  reglaDeRuta,
} from "@/lib/permisos";
import {
  COOKIE_SESION_TEMPORAL,
  sinPersistencia,
} from "@/lib/supabase/sesion";

/**
 * SEG-01 · Control de acceso al panel administrativo.
 *
 * Política FAIL-CLOSED:
 *
 * - configuración incorrecta -> DENEGAR;
 * - sin sesión -> LOGIN;
 * - error al verificar la identidad -> DENEGAR;
 * - sesión válida sin rol permitido -> ACCESO DENEGADO;
 * - sesión válida + rol permitido -> PERMITIR.
 *
 * Las reglas de autorización viven en `src/lib/permisos.ts`.
 */

function respuestaCerrada(): NextResponse {
  return new NextResponse(
    "No fue posible verificar los permisos de acceso.",
    {
      status: 503,
      headers: {
        "Content-Type":
          "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

function redirigirALogin(
  request: NextRequest,
  path: string,
): NextResponse {
  const login = new URL(
    "/login",
    request.url,
  );

  login.searchParams.set(
    "next",
    path,
  );

  return NextResponse.redirect(login);
}

export async function middleware(
  request: NextRequest,
) {
  const path =
    request.nextUrl.pathname;

  const regla =
    reglaDeRuta(path);

  /*
   * El matcher limita el middleware a las zonas protegidas,
   * pero mantenemos esta comprobación como defensa adicional.
   */
  if (!regla) {
    return NextResponse.next();
  }

  /*
   * SEG-01 · FAIL-CLOSED
   *
   * La seguridad nunca puede quedar desactivada
   * silenciosamente por una mala configuración.
   */
  if (
    process.env.AUTH_GUARD !== "on"
  ) {
    return respuestaCerrada();
  }

  const url =
    process.env
      .NEXT_PUBLIC_SUPABASE_URL;

  const key =
    process.env
      .NEXT_PUBLIC_SUPABASE_ANON_KEY;

  /*
   * Sin configuración de Supabase no es posible
   * verificar la identidad.
   *
   * Por lo tanto, la ruta permanece cerrada.
   */
  if (!url || !key) {
    return respuestaCerrada();
  }

  let response =
    NextResponse.next({
      request,
    });

  const temporal =
    request.cookies.get(
      COOKIE_SESION_TEMPORAL,
    )?.value === "1";

  const supabase =
    createServerClient(
      url,
      key,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },

          setAll(cookiesToSet) {
            cookiesToSet.forEach(
              ({
                name,
                value,
              }) => {
                request.cookies.set(
                  name,
                  value,
                );
              },
            );

            response =
              NextResponse.next({
                request,
              });

            cookiesToSet.forEach(
              ({
                name,
                value,
                options,
              }) => {
                response.cookies.set(
                  name,
                  value,
                  sinPersistencia(
                    options,
                    temporal,
                  ),
                );
              },
            );
          },
        },
      },
    );

  try {
    /*
     * PASO 1:
     * Detectar si existe una sesión.
     *
     * getSession() NO decide permisos.
     * Únicamente sirve para distinguir a un visitante
     * que todavía no ha iniciado sesión.
     */
    const {
      data: { session },
      error: sessionError,
    } =
      await supabase.auth.getSession();

    /*
     * Un problema al leer la sesión no abre el sistema.
     */
    if (sessionError) {
      return respuestaCerrada();
    }

    /*
     * No existe sesión:
     * no se concede acceso, se solicita autenticación.
     */
    if (!session) {
      return redirigirALogin(
        request,
        path,
      );
    }

    /*
     * PASO 2:
     * Existe información de sesión.
     *
     * Ahora verificamos realmente al usuario
     * contra Supabase Auth.
     */
    const {
      data: { user },
      error: userError,
    } =
      await supabase.auth.getUser();

    /*
     * Una sesión existente que no puede verificarse
     * se considera insegura.
     *
     * FAIL-CLOSED.
     */
    if (
      userError ||
      !user
    ) {
      return respuestaCerrada();
    }

    /*
     * PASO 3:
     * Obtener el rol desde la base de datos.
     *
     * Nunca se confía en un rol enviado
     * por el navegador.
     */
    const rol = await getRol(
      supabase,
      user.id,
    );

    /*
     * PASO 4:
     * Autorizar explícitamente según la matriz
     * definida en permisos.ts.
     */
    if (
      !puedeAcceder(
        rol,
        path,
      )
    ) {
      return NextResponse.redirect(
        new URL(
          "/acceso-denegado",
          request.url,
        ),
      );
    }

    return response;
  } catch {
    /*
     * SEG-01 · FAIL-CLOSED
     *
     * Cualquier fallo inesperado durante
     * la comprobación mantiene cerrada
     * la ruta protegida.
     */
    return respuestaCerrada();
  }
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/perfil/:path*",
  ],
};
