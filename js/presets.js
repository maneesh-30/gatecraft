/**
 * Ready-made circuits. Each preset lists its parts by a short key, then the
 * wires as "source -> target.pin". They are built through the same Circuit
 * methods the board uses, so presets cannot express anything a user cannot.
 */
import { Circuit } from './circuit.js';
import { powerUp } from './engine.js';

const PRESETS = {
  'sr-latch': {
    name: 'SR latch',
    note: 'Two NOR gates that remember. Flip S on and off: Q stays on until you pulse R.',
    parts: {
      r: ['INPUT', 10, 7, { label: 'R' }],
      s: ['INPUT', 10, 18, { label: 'S' }],
      q: ['NOR', 25, 8],
      nq: ['NOR', 25, 17],
      ledQ: ['LED', 41, 8, { label: 'Q' }],
      ledNq: ['LED', 41, 17, { label: 'Q̅' }],
    },
    wires: ['r -> q.0', 's -> nq.1', 'nq -> q.1', 'q -> nq.0', 'q -> ledQ.0', 'nq -> ledNq.0'],
  },
  'half-adder': {
    name: 'Half adder',
    note: 'Adds two bits. XOR gives the sum and AND gives the carry.',
    parts: {
      a: ['INPUT', 10, 8, { label: 'A', on: true }],
      b: ['INPUT', 10, 17, { label: 'B' }],
      xor: ['XOR', 26, 8],
      and: ['AND', 26, 17],
      sum: ['LED', 41, 8, { label: 'Sum' }],
      carry: ['LED', 41, 17, { label: 'Carry' }],
    },
    wires: ['a -> xor.0', 'b -> xor.1', 'a -> and.0', 'b -> and.1', 'xor -> sum.0', 'and -> carry.0'],
  },
  'full-adder': {
    name: 'Full adder',
    note: 'Adds three bits. Chain several of these to add whole numbers.',
    parts: {
      a: ['INPUT', 3, 3, { label: 'A', on: true }],
      b: ['INPUT', 3, 10, { label: 'B', on: true }],
      c: ['INPUT', 3, 20, { label: 'Cin' }],
      x1: ['XOR', 15, 4],
      x2: ['XOR', 30, 6],
      a1: ['AND', 30, 14],
      a2: ['AND', 30, 22],
      or: ['OR', 40, 18],
      sum: ['LED', 50, 6, { label: 'Sum' }],
      carry: ['LED', 50, 18, { label: 'Cout' }],
    },
    wires: ['a -> x1.0', 'b -> x1.1', 'x1 -> x2.0', 'c -> x2.1', 'x1 -> a1.0', 'c -> a1.1',
      'a -> a2.0', 'b -> a2.1', 'a1 -> or.0', 'a2 -> or.1', 'x2 -> sum.0', 'or -> carry.0'],
  },
  oscillator: {
    name: 'Ring oscillator',
    note: 'Three NOT gates chasing their own tail. No clock needed: the loop is the clock.',
    parts: {
      n1: ['NOT', 10, 12],
      n2: ['NOT', 20, 12],
      n3: ['NOT', 30, 12],
      led: ['LED', 43, 12, { label: 'Pulse' }],
    },
    wires: ['n1 -> n2.0', 'n2 -> n3.0', 'n3 -> n1.0', 'n3 -> led.0'],
  },
  'd-latch': {
    name: 'Clocked D latch',
    note: 'Q copies D while the clock is high, then holds it while the clock is low.',
    parts: {
      d: ['INPUT', 2, 5, { label: 'D', on: true }],
      clk: ['CLOCK', 2, 13, { label: 'Clk', halfPeriod: 12 }],
      inv: ['NOT', 11, 21],
      set: ['AND', 22, 6],
      reset: ['AND', 22, 19],
      nq: ['NOR', 34, 7],
      q: ['NOR', 34, 18],
      ledQ: ['LED', 48, 18, { label: 'Q' }],
      ledNq: ['LED', 48, 7, { label: 'Q̅' }],
    },
    wires: ['d -> set.0', 'clk -> set.1', 'd -> inv.0', 'clk -> reset.0', 'inv -> reset.1',
      'set -> nq.0', 'q -> nq.1', 'nq -> q.0', 'reset -> q.1', 'q -> ledQ.0', 'nq -> ledNq.0'],
  },
};

export const presetList = Object.entries(PRESETS).map(([key, { name, note }]) => ({ key, name, note }));

export function buildPreset(key) {
  const { parts, wires } = PRESETS[key];
  const circuit = new Circuit();
  const ids = {};
  for (const [part, [type, x, y, props]] of Object.entries(parts)) {
    ids[part] = circuit.addGate(type, x, y, props).id;
  }
  for (const wire of wires) {
    const [, from, to, pin] = /^(\w+) -> (\w+)\.(\d)$/.exec(wire);
    circuit.addWire(ids[from], ids[to], Number(pin));
  }
  powerUp(circuit);
  return circuit;
}
