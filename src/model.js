// Laster ekte Blender-modell (.glb, Draco) og HDR-himmel når filene finnes i public/models.
import * as THREE from 'three';
import { has, url } from './assets.js';

export async function loadGLB(file) {
  if (!has(file)) return null; // ingen forespørsel, ingen 404
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js')]);
  const draco = new DRACOLoader().setDecoderPath(url('/draco/'));
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try { return (await loader.loadAsync(url(file))).scene; } catch (e) { console.info('Fant modellen, men kunne ikke lese den. Bruker innebygd diorama.', e.message); return null; } finally { draco.dispose(); }
}
export async function loadHDR(file, renderer) {
  if (!has(file)) return null;
  const { RGBELoader } = await import('three/addons/loaders/RGBELoader.js');
  try {
    const tex = await new RGBELoader().loadAsync(url(file)), gen = new THREE.PMREMGenerator(renderer);
    const env = gen.fromEquirectangular(tex).texture; tex.dispose(); gen.dispose(); return env;
  } catch (e) { console.info('Kunne ikke lese HDR-filen.', e.message); return null; }
}
