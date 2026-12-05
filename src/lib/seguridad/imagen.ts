import "server-only";
import sharp from "sharp";

/**
 * SEG-06: validación del póster que sube el administrador.
 *
 * Antes, el tipo del archivo se tomaba de `File.type`, que lo declara el navegador según la
 * extensión: un archivo de texto renombrado como `poster.png` pasaba como imagen. Ahora todo
 * se decide en el servidor, con el CONTENIDO real del archivo, en tres pasos:
 *   1. Tamaño máximo (4 MB).
 *   2. Firma del archivo (magic bytes): solo JPG, PNG o WEBP (lista de formatos permitidos).
 *   3. Que la imagen se pueda procesar de verdad: `sharp` la decodifica completa.
 */

export const MAX_POSTER_BYTES = 4 * 1024 * 1024; // límite de cuerpo de una función en Vercel ≈ 4.5 MB
const MAX_LADO_PX = 6000;

/** Formatos permitidos: tipo MIME y extensión con la que se guarda. */
const FORMATOS = {
  "image/jpeg": { ext: "jpg", sharp: "jpeg" },
  "image/png": { ext: "png", sharp: "png" },
  "image/webp": { ext: "webp", sharp: "webp" },
} as const;

export type TipoImagen = keyof typeof FORMATOS;

const empiezaCon = (b: Uint8Array, firma: number[], desde = 0) =>
  b.length >= desde + firma.length && firma.every((v, i) => b[desde + i] === v);

/** Tipo real según los primeros bytes del archivo, o null si no es JPG, PNG ni WEBP. */
export function detectarTipoImagen(bytes: Uint8Array): TipoImagen | null {
  if (empiezaCon(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (empiezaCon(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" + 4 bytes de tamaño + "WEBP"
  if (empiezaCon(bytes, [0x52, 0x49, 0x46, 0x46]) && empiezaCon(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  return null;
}

export type PosterValido = { ok: true; bytes: Buffer; tipo: TipoImagen; ext: string };
export type PosterInvalido = { ok: false; error: string };

export async function validarPoster(archivo: File): Promise<PosterValido | PosterInvalido> {
  // 1) Tamaño
  if (archivo.size > MAX_POSTER_BYTES) {
    return { ok: false, error: "El póster no puede pasar de 4 MB." };
  }

  // 2) Firma: el tipo sale del contenido, no de la extensión ni de lo que diga el navegador.
  const bytes = Buffer.from(await archivo.arrayBuffer());
  const tipo = detectarTipoImagen(bytes);
  if (!tipo) {
    return { ok: false, error: "El archivo no es una imagen JPG, PNG o WEBP." };
  }

  // 3) Procesamiento: se decodifica la imagen completa. Un archivo con una firma válida pero
  //    contenido dañado o manipulado falla aquí.
  try {
    const imagen = sharp(bytes, { failOn: "warning", limitInputPixels: MAX_LADO_PX * MAX_LADO_PX });
    const meta = await imagen.metadata();
    if (meta.format !== FORMATOS[tipo].sharp || !meta.width || !meta.height) {
      return { ok: false, error: "El archivo no es una imagen válida." };
    }
    if (meta.width > MAX_LADO_PX || meta.height > MAX_LADO_PX) {
      return { ok: false, error: `El póster no puede medir más de ${MAX_LADO_PX} px por lado.` };
    }
    await imagen.stats(); // obliga a leer todos los píxeles
  } catch (error) {
    console.error("[SEG-06] El póster no se pudo procesar como imagen:", error);
    return { ok: false, error: "La imagen está dañada o no se puede procesar." };
  }

  return { ok: true, bytes, tipo, ext: FORMATOS[tipo].ext };
}
