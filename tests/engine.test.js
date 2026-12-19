import test from 'node:test';
import assert from 'node:assert/strict';
import { Circuit } from '../js/circuit.js';
import { evaluateGate, powerUp, stepSimulation } from '../js/engine.js';
import { buildPreset, presetList } from '../js/presets.js';
import { truthTable, HOLD, UNSTABLE } from '../js/analyze.js';

const run = (circuit, ticks) => { for (let i = 0; i < ticks; i++) stepSimulation(circuit); };
const find = (circuit, label) => [...circuit.gates.values()].find((gate) => gate.label === label);

test('every two-input gate matches its truth table', () => {
  const expected = { AND: '0001', OR: '0111', XOR: '0110', NAND: '1110', NOR: '1000' };
  for (const [type, bits] of Object.entries(expected)) {
    const got = [[0, 0], [0, 1], [1, 0], [1, 1]].map((inputs) => evaluateGate({ type }, inputs, 0)).join('');
    assert.equal(got, bits, type);
  }
  assert.equal(evaluateGate({ type: 'NOT' }, [0], 0), 1);
  assert.equal(evaluateGate({ type: 'NOT' }, [1], 0), 0);
});

test('SR latch sets, holds, resets and holds again', () => {
  const circuit = buildPreset('sr-latch');
  const [s, r, q, nq] = ['S', 'R', 'Q', 'Q̅'].map((label) => find(circuit, label));
  const pulse = (input) => { input.on = true; run(circuit, 10); input.on = false; run(circuit, 10); };
  pulse(r); assert.deepEqual([q.out, nq.out], [0, 1]);
  pulse(s); assert.deepEqual([q.out, nq.out], [1, 0]);
  run(circuit, 1000); assert.equal(q.out, 1, 'holds');
  pulse(r); assert.deepEqual([q.out, nq.out], [0, 1]);
});

test('signals travel one gate per tick', () => {
  const circuit = new Circuit();
  const input = circuit.addGate('INPUT', 0, 0);
  const not = circuit.addGate('NOT', 8, 0);
  const led = circuit.addGate('LED', 16, 0);
  circuit.addWire(input.id, not.id, 0);
  circuit.addWire(not.id, led.id, 0);
  powerUp(circuit);
  input.on = true;
  const seen = [];
  for (let i = 0; i < 3; i++) { stepSimulation(circuit); seen.push([input.out, not.out, led.out].join('')); }
  assert.deepEqual(seen, ['111', '101', '100']);
});

test('ring oscillator keeps a steady period of 6 ticks', () => {
  const circuit = buildPreset('oscillator');
  const led = find(circuit, 'Pulse');
  const wave = Array.from({ length: 36 }, () => { stepSimulation(circuit); return led.out; }).slice(12).join('');
  assert.match(wave, /^(?:0{0,3})(?:1{3}0{3}|0{3}1{3})+/);
  assert.equal(wave.slice(0, 6), wave.slice(6, 12));
  assert.ok(wave.includes('1') && wave.includes('0'));
});

test('a 5,000 gate feedback ring does not overflow the stack', () => {
  const circuit = new Circuit();
  const gates = Array.from({ length: 5001 }, () => circuit.addGate('NOT', 0, 0));
  gates.forEach((gate, i) => circuit.addWire(gate.id, gates[(i + 1) % gates.length].id, 0));
  assert.doesNotThrow(() => run(circuit, 50));
});

test('deleting a gate removes every attached wire', () => {
  const circuit = buildPreset('sr-latch');
  const nor = [...circuit.gates.values()].find((gate) => gate.type === 'NOR');
  const removed = circuit.removeGate(nor.id);
  assert.equal(removed.length, 4);
  for (const wire of circuit.wires.values()) {
    assert.ok(circuit.gates.has(wire.from) && circuit.gates.has(wire.to));
  }
  assert.doesNotThrow(() => run(circuit, 5));
});

test('an input pin holds only one wire', () => {
  const circuit = new Circuit();
  const [a, b, led] = [circuit.addGate('INPUT', 0, 0), circuit.addGate('INPUT', 0, 5), circuit.addGate('LED', 9, 0)];
  circuit.addWire(a.id, led.id, 0);
  circuit.addWire(b.id, led.id, 0);
  assert.equal(circuit.wires.size, 1);
  assert.equal(circuit.wireInto(led.id, 0).from, b.id);
  assert.equal(circuit.addWire(led.id, a.id, 0), null, 'LEDs have no output');
});

test('JSON round trip keeps the circuit and the latched bit', () => {
  const circuit = buildPreset('sr-latch');
  find(circuit, 'S').on = true; run(circuit, 10);
  find(circuit, 'S').on = false; run(circuit, 10);
  const copy = Circuit.fromJSON(JSON.parse(JSON.stringify(circuit)));
  assert.deepEqual(copy.toJSON(), circuit.toJSON());
  run(copy, 50);
  assert.equal(find(copy, 'Q').out, 1);
});

test('ids issued after an import never clash', () => {
  const copy = Circuit.fromJSON(JSON.parse(JSON.stringify(buildPreset('full-adder'))));
  const before = new Set([...copy.gates.keys(), ...copy.wires.keys()]);
  for (let i = 0; i < 50; i++) assert.ok(!before.has(copy.addGate('NOT', 0, 0).id));
  assert.equal(copy.gates.size, 60);
});

test('bad files are rejected with a readable message', () => {
  const good = () => JSON.parse(JSON.stringify(buildPreset('half-adder')));
  const cases = [
    null, [], {}, { ...good(), version: 99 },
    { ...good(), gates: [{ id: 'g1', type: 'constructor', x: 0, y: 0 }] },
    { ...good(), gates: [...good().gates, good().gates[0]] },
    { ...good(), wires: [{ id: 'w900', from: 'nope', to: 'g1', pin: 0 }] },
    { ...good(), wires: [...good().wires, { ...good().wires[0], id: 'w901' }] },
  ];
  for (const data of cases) assert.throws(() => Circuit.fromJSON(data), /\w+ .*\.$/);
});

test('truth tables are right for logic, memory and oscillation', () => {
  const half = truthTable(buildPreset('half-adder'));
  assert.deepEqual(half.rows.map((row) => row.results.join('')), ['00', '10', '10', '01']);
  const full = truthTable(buildPreset('full-adder'));
  for (const { bits, results } of full.rows) {
    assert.equal(results[0] + 2 * results[1], bits[0] + bits[1] + bits[2]);
  }
  const latch = truthTable(buildPreset('sr-latch')); // inputs sorted top to bottom: R, S
  assert.deepEqual(latch.rows[0].results, [HOLD, HOLD]);
  assert.deepEqual(latch.rows[1].results, [1, 0]);
  assert.deepEqual(latch.rows[2].results, [0, 1]);

  const ring = buildPreset('oscillator');
  ring.addGate('INPUT', 0, 0);
  assert.ok(truthTable(ring).rows.every((row) => row.results[0] === UNSTABLE));
  assert.ok(truthTable(buildPreset('d-latch')).reason);
});

test('every preset builds and runs', () => {
  for (const { key } of presetList) assert.doesNotThrow(() => run(buildPreset(key), 500), key);
});
