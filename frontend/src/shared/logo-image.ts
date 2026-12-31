/** The largest side of a stored logo: it is shown at 58 px at most, on dense screens too. */
export const LOGO_SIDE = 256;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export class LogoFileError extends Error {
  constructor(readonly reason: 'tooLarge' | 'unreadable') { super(reason); }
}

/** The size a picture is stored at: never enlarged, its proportions kept. */
export function logoSize(width: number, height: number) {
  const scale = Math.min(1, LOGO_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The picture the administrator picked (PNG, JPG, WebP, GIF, SVG: whatever the browser can show), drawn
 * again at a small size. Only pixels are sent: no script of an SVG, no location of a photo.
 */
export async function logoFromFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new LogoFileError('tooLarge');
  const source = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const { width, height } = logoSize(picture.naturalWidth || LOGO_SIDE, picture.naturalHeight || LOGO_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(picture, 0, 0, width, height);
    return canvas.toDataURL('image/webp', 0.92); // a browser without WebP answers with a PNG
  } catch {
    throw new LogoFileError('unreadable');
  } finally {
    URL.revokeObjectURL(source);
  }
}
