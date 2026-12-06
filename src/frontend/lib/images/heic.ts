// HEIC/HEIF photo support. Kept separate from compressImage so validation code
// can detect HEIC without loading the image compression library.

/** Converts a HEIC image to a JPEG blob. Tests pass a fake one. */
export type ConvertHeic = (file: Blob) => Promise<Blob>;

const HEIC_TYPES = ["image/heic", "image/heif"];

/**
 * True for HEIC/HEIF photos. Checks the file name too, because some browsers
 * (like Chrome on Windows) give HEIC files an empty type.
 */
export function isHeicFile(file: { name?: string; type: string }): boolean {
  const name = (file.name ?? "").toLowerCase();
  return (
    HEIC_TYPES.includes(file.type) ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  );
}

// The decoder is large, so it only loads when someone picks a HEIC photo.
// The CSP build avoids eval, so it keeps working if the site adds a
// Content Security Policy later.
const decodeWithHeicTo: ConvertHeic = async (file) => {
  const { heicTo } = await import("heic-to/csp");
  // High quality, because compressImage re-compresses the result right after.
  return heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
};

/**
 * Converts a HEIC/HEIF photo to a JPEG file with the same base name.
 *
 * @param file The HEIC photo.
 * @param convert The converter to use. Defaults to heic-to.
 * @throws If the photo can't be decoded.
 */
export async function convertHeicToJpeg(
  file: File,
  convert: ConvertHeic = decodeWithHeicTo,
): Promise<File> {
  let jpeg: Blob;
  try {
    jpeg = await convert(file);
  } catch (error) {
    throw new Error(
      "This HEIC photo couldn't be converted. Try exporting it as a JPEG and uploading that instead.",
      { cause: error },
    );
  }

  const dotIndex = file.name.lastIndexOf(".");
  const baseName =
    dotIndex === -1 ? file.name : file.name.substring(0, dotIndex);
  return new File([jpeg], `${baseName}.jpg`, { type: "image/jpeg" });
}
