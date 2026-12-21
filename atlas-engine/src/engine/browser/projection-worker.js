/*
 * Worker-side projection handler for MapLibre GeoJSON sources in registered
 * planar CRSs. Bundled by build.mjs into `assets/atlas-projection-worker.js`
 * and loaded through `importScriptInWorkers` before map creation.
 */
import { PROJECTION_DEFINITIONS } from './projections.js';

self.setProjectionHandler = function setProjectionHandler(definition) {
  const projection = PROJECTION_DEFINITIONS[definition];
  if (!projection) throw new Error(`Unknown Atlas projection definition: ${definition}`);
  return {
    forward: (position) => projection.forward(position),
    inverse: (position) => projection.inverse(position),
  };
};
