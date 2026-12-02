import { useLoader } from '@react-three/fiber';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

export const MODEL_URLS = ['/models/army.stl', '/models/fleet.stl'];

/** The loader keeps a failed load's error for good; forgetting it lets the next visit try again. */
export function forgetModels(): void {
  useLoader.clear(STLLoader, MODEL_URLS);
}
