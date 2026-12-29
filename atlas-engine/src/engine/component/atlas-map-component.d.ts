import type {
  FitBoundsOptions,
  FlyToOptions,
  GeoJSONSource,
  JumpToOptions,
  LayerSpecification,
  LngLat,
  LngLatBoundsLike,
  Map as MapLibreMap,
  MapGeoJSONFeature,
  Point,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';

export type AtlasTheme = 'dark' | 'light';

export interface AtlasImage {
  id: string;
  image: unknown;
  options?: { sdf?: boolean; pixelRatio?: number };
}

export interface AtlasSourceDefinition {
  id: string;
  definition: SourceSpecification;
}

export interface AtlasMapOptions {
  container: string | HTMLElement;
  center: [number, number];
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  workerUrl?: string | null;
  attribution?: string;
  ariaLabel?: string;
  resolveTheme: () => AtlasTheme;
  styleForTheme: (theme: AtlasTheme) => string | StyleSpecification;
  fallbackStyleForTheme?: (theme: AtlasTheme) => StyleSpecification;
  sources?: AtlasSourceDefinition[];
  layersForTheme?: (theme: AtlasTheme) => LayerSpecification[];
  images?: () => AtlasImage[];
  onStyleLoad?: (theme: AtlasTheme, info: { fallback: boolean }) => void;
  onStyleChangeStart?: (theme: AtlasTheme) => void;
  onFallback?: () => void;
  onMoveEnd?: () => void;
  onClick?: (point: { x: number; y: number }) => void;
  onMouseMove?: (point: { x: number; y: number }) => void;
  onMouseLeave?: () => void;
  onReadyTimeout?: () => void;
  fallbackTimeoutMs?: number;
  readyTimeoutMs?: number;
}

export interface AtlasMapComponent {
  getNativeMap(): MapLibreMap;
  getTheme(): AtlasTheme;
  isStyleReady(): boolean;
  getSource<T extends GeoJSONSource = GeoJSONSource>(id: string): T | undefined;
  getLayer(id: string): unknown | undefined;
  getLayoutProperty(id: string, name: string): unknown;
  getPaintProperty(id: string, name: string): unknown;
  setLayoutProperty(id: string, name: string, value: unknown): void;
  setPaintProperty(id: string, name: string, value: unknown): void;
  setFilter(id: string, filter: unknown): void;
  setFeatureState(feature: unknown, state: unknown): void;
  queryRenderedFeatures(geometry?: unknown, options?: { layers?: string[] }): MapGeoJSONFeature[];
  addSource(id: string, source: SourceSpecification): void;
  removeSource(id: string): void;
  addLayer(layer: LayerSpecification, beforeId?: string): void;
  removeLayer(id: string): void;
  getCanvas(): HTMLCanvasElement;
  getContainer(): HTMLElement;
  getCenter(): LngLat;
  getZoom(): number;
  getRenderWorldCopies(): boolean;
  setRenderWorldCopies(value: boolean): AtlasMapComponent;
  resize(): AtlasMapComponent;
  fitBounds(bounds: LngLatBoundsLike, options?: FitBoundsOptions): AtlasMapComponent;
  project(lngLat: [number, number] | { lng: number; lat: number }): Point;
  stop(): AtlasMapComponent;
  flyTo(options: FlyToOptions): AtlasMapComponent;
  jumpTo(options: JumpToOptions): AtlasMapComponent;
  keyboard: { disable(): void; enable(): void };
  on(event: string, handler: (...args: never[]) => void): AtlasMapComponent;
  off(event: string, handler: (...args: never[]) => void): AtlasMapComponent;
  destroy(): void;
}

export function createAtlasMap(options: AtlasMapOptions): AtlasMapComponent;
