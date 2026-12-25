import assert from 'node:assert/strict';
import test from 'node:test';
import { measureGeometry, prepareFlowArcs, buildFlowFeatures, sampleCometTrail } from '../src/engine/browser/overlays/flows.js';

const layer = {
  render: { groups: [{ key: 'f1', color: '#f6c27a', width: 1.1 }] },
  data: {
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[0, 0], [10, 0]] },
      properties: { __atlas_cat: 'f1' },
    }],
  },
};

test('flow particles advance along the path with a fading trail and category colour', () => {
  const measured = measureGeometry(layer.data.features[0].geometry);
  assert.equal(measured.segments.length, 1);
  assert.ok(Math.abs(measured.total - 10) < 1e-6);
  const arcs = prepareFlowArcs(layer);
  assert.equal(arcs.length, 1);
  const animation = { particles: 1, trail: 2, speed: 5, trailGap: 2, size: 2, opacity: 1 };
  const start = buildFlowFeatures(layer, arcs, 0.5, animation);
  assert.equal(start.features.length, 2);
  const [head, tail] = start.features;
  assert.equal(head.properties.__flowColor, '#f6c27a');
  assert.ok(head.properties.__flowRadius > tail.properties.__flowRadius);
  assert.ok(head.properties.__flowOpacity > tail.properties.__flowOpacity);
  assert.ok(Math.abs(head.geometry.coordinates[0] - 2.5) < 1e-6);
  assert.ok(Math.abs(tail.geometry.coordinates[0] - 0.5) < 1e-6);
  const later = buildFlowFeatures(layer, arcs, 1.0, animation);
  assert.ok(later.features[0].geometry.coordinates[0] > head.geometry.coordinates[0]);
});

test('flow measurement supports MultiLineString and direction order', () => {
  const geometry = {
    type: 'MultiLineString',
    coordinates: [[[0, 0], [4, 0]], [[4, 0], [4, 3]]],
  };
  const measured = measureGeometry(geometry);
  assert.equal(measured.segments.length, 2);
  assert.ok(Math.abs(measured.total - 7) < 1e-6);
  const sampleLayer = {
    render: { groups: [{ key: null, color: '#38bdf8', width: 2 }] },
    data: { features: [{ type: 'Feature', geometry, properties: {} }] },
  };
  const arcs = prepareFlowArcs(sampleLayer);
  const frame = buildFlowFeatures(sampleLayer, arcs, 0, { particles: 1, trail: 0, speed: 7, size: 2, opacity: 1 });
  assert.deepEqual(frame.features[0].geometry.coordinates, [0, 0]);
  const next = buildFlowFeatures(sampleLayer, arcs, 0.75, { particles: 1, trail: 0, speed: 7, size: 2, opacity: 1 });
  assert.deepEqual(next.features.map((feature) => feature.geometry.coordinates.map((value) => Math.round(value * 10) / 10)), [[4, 1.3]]);
  assert.equal(buildFlowFeatures(sampleLayer, [], 0, {}).features.length, 0);
});

test('sampleCometTrail returns tapered segments from head backwards and stops at arc origin', () => {
  const measured = measureGeometry({ type: 'LineString', coordinates: [[0, 0], [20, 0]] });
  const full = sampleCometTrail(measured, 15, 10, 22);
  assert.equal(full.length, 23);
  assert.equal(full[0].u, 0);
  assert.equal(full[full.length - 1].u, 1);
  assert.ok(Math.abs(full[0].coord[0] - 15) < 1e-6);
  assert.ok(Math.abs(full[full.length - 1].coord[0] - 5) < 1e-6);
  const clipped = sampleCometTrail(measured, 4, 10, 20);
  assert.ok(clipped.length > 0 && clipped.length < 21);
  assert.ok(clipped[clipped.length - 1].coord[0] >= 0);
  const pointOnly = sampleCometTrail(measured, 10, 0, 22);
  assert.equal(pointOnly.length, 1);
  assert.ok(Math.abs(pointOnly[0].coord[0] - 10) < 1e-6);
});
