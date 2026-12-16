import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseStackupJson } from '../../src/io/json';
import { buildCrossSection } from '../../src/model/crossSection';
import { defaultRefs } from '../../src/model/stackup';

const dir = join(__dirname, '../../examples/stackups');
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

describe('examples/stackups', () => {
  it('holds the twelve PCBWay 4-layer FPC stackups', () => {
    expect(files).toHaveLength(12);
  });

  it.each(files)('%s imports and gives a cross-section on L2 and L4', (f) => {
    const r = parseStackupJson(readFileSync(join(dir, f), 'utf8'));
    if (!r.ok) throw new Error(r.errors.join('; '));
    for (const layerId of ['L2', 'L4']) {
      const d = defaultRefs(r.stackup, layerId);
      const xs = buildCrossSection(r.stackup, { layerId, refAbove: d.above, refBelow: d.below });
      if (!xs.ok) throw new Error(`${layerId}: ${xs.error}`);
      expect(xs.xs.baseRef || xs.xs.coverRef).toBe(true);
    }
  });
});
