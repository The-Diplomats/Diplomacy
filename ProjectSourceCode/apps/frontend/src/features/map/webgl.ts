let supported: boolean | undefined;

/** Checked once; outside the 3D chunk so the fallback needs no three.js. */
export function supportsWebGL(): boolean {
  if (supported === undefined) {
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      supported = Boolean(context);
      context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      supported = false;
    }
  }
  return supported;
}
