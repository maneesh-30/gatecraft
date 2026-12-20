/**
 * Works out a circuit's truth table by running copies of it, never the live
 * board.
 *
 * Each input combination is settled twice, powering the gates up in opposite
 * orders. Combinational logic lands on the same answer both ways. If the two
 * runs disagree, the output depends on history: the circuit is remembering.
 */
import { Circuit } from './circuit.js';
import { evaluateGate, powerUp, readInputs } from './engine.js';

export const MAX_TABLE_INPUTS = 4;
export const MAX_TABLE_PARTS = 100; // settling a long loop for every row takes too long
export const HOLD = 'hold';
export const UNSTABLE = 'unstable';

const byPosition = (a, b) => a.y - b.y || a.x - b.x;

export function displayName(gate, index) {
  return gate.label || `${gate.type === 'LED' ? 'OUT' : 'IN'}${index + 1}`;
}

/** @returns {{inputs, outputs, rows} | {reason: string}} */
export function truthTable(circuit) {
  const all = [...circuit.gates.values()];
  const inputs = all.filter((gate) => gate.type === 'INPUT').sort(byPosition);
  const outputs = all.filter((gate) => gate.type === 'LED').sort(byPosition);

  if (all.some((gate) => gate.type === 'CLOCK')) return { reason: 'Clocked circuits change over time. Read the timing diagram instead.' };
  if (!inputs.length || !outputs.length) return { reason: 'Add at least one toggle and one LED to see a truth table.' };
  if (inputs.length > MAX_TABLE_INPUTS) return { reason: `Truth tables cover up to ${MAX_TABLE_INPUTS} toggles. This board has ${inputs.length}.` };
  if (all.length > MAX_TABLE_PARTS) return { reason: `Truth tables cover up to ${MAX_TABLE_PARTS} parts. This board has ${all.length}.` };

  const forward = Circuit.fromJSON(circuit.toJSON());
  const backward = Circuit.fromJSON(circuit.toJSON());
  const rows = [];

  for (let combo = 0; combo < 2 ** inputs.length; combo++) {
    const bits = inputs.map((_, i) => (combo >> (inputs.length - 1 - i)) & 1);
    for (const copy of [forward, backward]) {
      inputs.forEach((gate, i) => { copy.gates.get(gate.id).on = bits[i] === 1; });
    }
    powerUp(forward);
    powerUp(backward, true);

    rows.push({
      bits,
      results: outputs.map(({ id }) => {
        // An LED that is still moving has a source that disagrees with it.
        if (!isSettled(forward, id) || !isSettled(backward, id)) return UNSTABLE;
        const a = forward.gates.get(id).out;
        return a === backward.gates.get(id).out ? a : HOLD;
      }),
    });
  }
  return { inputs: inputs.map(displayName), outputs: outputs.map(displayName), inputIds: inputs.map((gate) => gate.id), rows };
}

/** True if everything feeding this gate is at rest. Iterative, so loops are safe. */
function isSettled(circuit, startId) {
  const seen = new Set([startId]);
  const queue = [startId];
  while (queue.length) {
    const gate = circuit.gates.get(queue.pop());
    if (evaluateGate(gate, readInputs(circuit, gate), 0) !== gate.out) return false;
    for (const wire of circuit.wires.values()) {
      if (wire.to === gate.id && !seen.has(wire.from)) {
        seen.add(wire.from);
        queue.push(wire.from);
      }
    }
  }
  return true;
}
