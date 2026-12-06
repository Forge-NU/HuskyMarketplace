import imageCompression from "browser-image-compression";
import { convertHeicToJpeg, isHeicFile } from "./heic.ts";

export type CompressOptions = {
  maxWidthOrHeight?: number;
  fileType?: "image/webp" | "image/jpeg" | "image/png";
  maxSizeMB?: number;
  useWebWorker?: boolean;
};

// 500KB keeps us within Supabase's 1 GB free storage
// 1600px is the largest size needed on the current UI with Retina screen.
// Free to adjust maxWidthOrHeight in the future if full-screen images added.
const DEFAULT_OPTIONS: Required<CompressOptions> = {
  maxWidthOrHeight: 1600,
  fileType: "image/webp",
  maxSizeMB: 0.5,
  useWebWorker: true,
};

// Changes the file extension on the file name after compression since the library call doesn't change it.
function fileExtensionChanger(file: File): File {
  const dotIndex = file.name.lastIndexOf(".");
  const baseName =
    dotIndex === -1 ? file.name : file.name.substring(0, dotIndex);
  const extension = file.type.split("/")[1];

  return new File([file], `${baseName}.${extension}`, { type: file.type });
}

/**
 * Compresses an image in the browser before it's uploaded to save space on
 * listing photos and profile pictures.
 *
 * If called with no options, shrinks image so longest side is at most 1600px, converts it to WebP,
 * and tries to compress to 500KB.
 *
 * HEIC/HEIF photos (common from iPhones) are converted to JPEG first, since
 * most browsers can't decode them.
 *
 * @param file The image to compress (JPEG, PNG, WebP, or HEIC/HEIF)
 * @param options Overrides for the defaults. Only pass what you want to change,
 *  e.g. `{ maxSizeMB: 0.2 }` for smaller profile pictures.
 * @returns compressed image. WebP by default.
 * @throws If a HEIC photo can't be converted.
 * @throws If file is not an image type.
 * @throws If the library fails to process the image.
 */
export async function compressImage(
  file: File,
  options?: CompressOptions,
): Promise<File> {
  if (isHeicFile(file)) {
    file = await convertHeicToJpeg(file);
  }

  if (!file.type.startsWith("image/")) {
    throw new Error("Please choose an image file (JPEG, PNG, WebP, or HEIC).");
  }

  const mergedOptions = { ...DEFAULT_OPTIONS, ...options };

  let compressed: File;
  try {
    compressed = await imageCompression(file, mergedOptions);
  } catch (error) {
    throw new Error(
      "This image couldn't be processed. Please choose a different JPEG, PNG, or WebP image.",
      { cause: error },
    );
  }

  return fileExtensionChanger(compressed);
}
