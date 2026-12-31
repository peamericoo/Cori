// Keep the image element alive through decode and display. Older WebViews may
// have only load/error events. An aborted or corrupt image is never presented.
export function decodeImage(image: HTMLImageElement): Promise<boolean> {
  const usable = () => image.complete && image.naturalWidth > 0;
  if (image.decode) return image.decode().then(usable, () => false);
  if (image.complete) return Promise.resolve(usable());
  return new Promise((resolve) => {
    image.onload = image.onerror = () => resolve(usable());
  });
}
