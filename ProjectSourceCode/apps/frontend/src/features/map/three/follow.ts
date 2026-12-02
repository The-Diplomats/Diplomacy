import { Matrix4 } from 'three';

import { MAP_EXTENSION_LEFT, MAP_EXTENSION_X, MAP_EXTENSION_Y } from '../constants.ts';
import type { MapData } from '../types.ts';

// CSS works in pixels from the board's top-left, y down; the scene in pixels from its centre, y up.
export function followMatrix(tilt: Element, plane: Element, width: number, height: number) {
  const css = cssTransform(tilt, width, height).multiply(cssTransform(plane, width, height));
  const toScene = new Matrix4()
    .makeScale(1, -1, 1)
    .multiply(new Matrix4().makeTranslation(-width / 2, -height / 2, 0));
  return toScene.clone().multiply(css).multiply(toScene.invert());
}

// Map coordinates (the SVG viewBox) to the scene: scaled to the board's pixels, centred, and turned
// half a revolution about x rather than mirrored, which keeps models right-side out.
export function mapMatrix(data: MapData, width: number, height: number): Matrix4 {
  const viewWidth = data.width + MAP_EXTENSION_X;
  const viewHeight = data.height + 2 * MAP_EXTENSION_Y;
  // As the SVG's `xMidYMid meet`: fit inside, centred.
  const scale = Math.min(width / viewWidth, height / viewHeight);
  return new Matrix4()
    .makeRotationX(Math.PI)
    .multiply(new Matrix4().makeTranslation(-(viewWidth * scale) / 2, -(viewHeight * scale) / 2, 0))
    .multiply(new Matrix4().makeScale(scale, scale, scale))
    .multiply(new Matrix4().makeTranslation(MAP_EXTENSION_LEFT, MAP_EXTENSION_Y, 0));
}

// Both layers transform about their centre.
function cssTransform(element: Element, width: number, height: number): Matrix4 {
  const value = getComputedStyle(element).transform;
  const transform = new Matrix4();
  if (value && value !== 'none') {
    transform.fromArray(new DOMMatrix(value).toFloat64Array());
  }
  const origin = new Matrix4().makeTranslation(width / 2, height / 2, 0);
  return origin.clone().multiply(transform).multiply(origin.invert());
}
