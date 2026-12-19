/**
 * The simulation engine. Pure logic: nothing in this file touches the DOM.
 *
 * Every component, LEDs included, takes exactly one tick to react. A tick has
 * two phases, so feedback loops are ordinary data and never recursion:
 *
 *   1. read   every gate computes its next output from the wires as they are
 *   2. commit all new outputs are written back to the gates and wires at once
 */

/** Component catalogue: how many input pins each type has, and what it does. */
export const GATE_TYPES = {
  INPUT: { name: 'Toggle', inputs: 0, hasOutput: true, hint: 'Click to flip' },
  CLOCK: { name: 'Clock', inputs: 0, hasOutput: true, hint: 'Square wave' },
  LED: { name: 'LED', inputs: 1, hasOutput: false, hint: 'Shows a signal' },
  AND: { name: 'AND', inputs: 2, hasOutput: true, hint: 'Both inputs high' },
  OR: { name: 'OR', inputs: 2, hasOutput: true, hint: 'Either input high' },
  NOT: { name: 'NOT', inputs: 1, hasOutput: true, hint: 'Inverts' },
  XOR: { name: 'XOR', inputs: 2, hasOutput: true, hint: 'Inputs differ' },
  NAND: { name: 'NAND', inputs: 2, hasOutput: true, hint: 'AND, inverted' },
  NOR: { name: 'NOR', inputs: 2, hasOutput: true, hint: 'OR, inverted' },
};

/** Computes one gate's next output (0 or 1) from its input values. */
export function evaluateGate(gate, inputs, tick) {
  const [a = 0, b = 0] = inputs;
  switch (gate.type) {
    case 'INPUT': return gate.on ? 1 : 0;
    case 'CLOCK': return Math.floor(tick / gate.halfPeriod) % 2;
    case 'LED': return a;
    case 'AND': return a & b;
    case 'OR': return a | b;
    case 'NOT': return a ^ 1;
    case 'XOR': return a ^ b;
    case 'NAND': return (a & b) ^ 1;
    case 'NOR': return (a | b) ^ 1;
    default: throw new Error(`Unknown gate type: ${gate.type}`);
  }
}

/** Reads the current value on each input pin. Unwired pins read LOW. */
export function readInputs(circuit, gate) {
  const values = [];
  for (let pin = 0; pin < GATE_TYPES[gate.type].inputs; pin++) {
    values.push(circuit.wireInto(gate.id, pin)?.value ?? 0);
  }
  return values;
}

/**
 * Advances the circuit by one tick.
 * @returns {boolean} true if any output other than a clock changed.
 */
export function stepSimulation(circuit) {
  const nextOutputs = new Map(); // the second buffer
  const nextTick = circuit.tick + 1;

  // Phase 1: read. Wires still hold last tick's values for every gate.
  for (const gate of circuit.gates.values()) {
    nextOutputs.set(gate.id, evaluateGate(gate, readInputs(circuit, gate), nextTick));
  }

  // Phase 2: commit. Only now does anything become visible to other gates.
  let changed = false;
  for (const gate of circuit.gates.values()) {
    const next = nextOutputs.get(gate.id);
    if (next !== gate.out && gate.type !== 'CLOCK') changed = true;
    gate.out = next;
  }
  for (const wire of circuit.wires.values()) {
    wire.value = nextOutputs.get(wire.from);
  }
  circuit.tick = nextTick;
  return changed;
}

/**
 * Switches the circuit on from cold.
 *
 * If a latch's two gates both start LOW and are evaluated in lockstep, they
 * flip together forever. Real gates never power up at the same instant, so
 * here (and only here) gates are evaluated one after another, each seeing the
 * previous one's result. That breaks the tie and lets a latch pick a side.
 *
 * @param {boolean} reverse evaluate in the opposite order; see analyze.js
 * @returns {boolean} true if the circuit came to rest
 */
export function powerUp(circuit, reverse = false) {
  circuit.tick = 0;
  for (const gate of circuit.gates.values()) gate.out = 0;
  for (const wire of circuit.wires.values()) wire.value = 0;

  const order = [...circuit.gates.values()];
  if (reverse) order.reverse();

  // A loop such as a ring oscillator never rests, so the passes are bounded.
  for (let pass = 0; pass <= order.length + 1; pass++) {
    let changed = false;
    for (const gate of order) {
      const out = evaluateGate(gate, readInputs(circuit, gate), 0);
      if (out === gate.out) continue;
      gate.out = out;
      for (const wire of circuit.wiresFrom(gate.id)) wire.value = out;
      changed = true;
    }
    if (!changed) return true;
  }
  return false;
}
