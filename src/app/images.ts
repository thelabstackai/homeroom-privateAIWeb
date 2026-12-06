// Attachments: downscale to ≤1280 px JPEG before storing (smaller, and strips EXIF/location metadata).

const MAX_SIDE = 1280;
export const MAX_IMAGES_PER_MESSAGE = 4;

export async function processImage(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  if (!file.type.startsWith('image/')) throw new Error('Only images can be attached.');
  if (file.size > 30 * 1024 * 1024) throw new Error('That image is too large (30 MB maximum).');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image format isn’t supported by your browser.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Couldn’t process the image.');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Object URL for displaying stored JPEG bytes. Revoke it when done. */
export function jpegURL(bytes: Uint8Array<ArrayBuffer>): string {
  return URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
}
