/**
 * The circuit graph: gates, wires, and the rules that keep them consistent.
 * Pure state: nothing in this file touches the DOM.
 *
 * gate: { id, type, x, y, label, out, on?, halfPeriod? }   x/y in grid cells
 * wire: { id, from, to, pin, value }                       from/to are gate ids
 */
import { GATE_TYPES } from './engine.js';

export const BOARD = { cols: 56, rows: 30 };
export const GATE_SIZE = { cols: 4, rows: 3 };
export const SCHEMA_VERSION = 1;
const MAX_GATES = 500;

const pinKey = (gateId, pin) => `${gateId}:${pin}`;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export class Circuit {
  gates = new Map();
  wires = new Map();
  tick = 0;
  #wireByPin = new Map(); // "gateId:pin" -> wire, so input reads are O(1)
  #nextNumber = 1;

  /**
   * Issues an id that nothing on the board uses. Loading a file moves the
   * counter past every imported id (see fromJSON), and the loop covers
   * hand-edited files that use unusual ids.
   */
  #newId(prefix) {
    let id;
    do id = `${prefix}${this.#nextNumber++}`;
    while (this.gates.has(id) || this.wires.has(id));
    return id;
  }

  addGate(type, x, y, props = {}) {
    if (!Object.hasOwn(GATE_TYPES, type)) throw new Error(`Unknown gate type: ${type}`);
    const gate = { id: props.id ?? this.#newId('g'), type, x: 0, y: 0, label: props.label ?? '', out: props.out ?? 0 };
    if (type === 'INPUT') gate.on = Boolean(props.on);
    if (type === 'CLOCK') gate.halfPeriod = clamp(Math.round(props.halfPeriod ?? 8), 1, 64);
    this.gates.set(gate.id, gate);
    this.moveGate(gate.id, x, y);
    return gate;
  }

  moveGate(id, x, y) {
    const gate = this.gates.get(id);
    gate.x = clamp(Math.round(x), 0, BOARD.cols - GATE_SIZE.cols);
    gate.y = clamp(Math.round(y), 0, BOARD.rows - GATE_SIZE.rows);
  }

  /** Removes a gate and every wire that touches it. Returns the removed wires. */
  removeGate(id) {
    const attached = this.wiresOf(id);
    for (const wire of attached) this.removeWire(wire.id);
    this.gates.delete(id);
    return attached;
  }

  /**
   * Connects an output pin to an input pin. An input pin holds one wire, so
   * wiring an occupied pin replaces what was there.
   * @returns the wire, or null if the connection is not possible.
   */
  addWire(from, to, pin, id = this.#newId('w')) {
    const source = this.gates.get(from);
    const target = this.gates.get(to);
    if (!source || !target) return null;
    if (!GATE_TYPES[source.type].hasOutput) return null;
    if (!Number.isInteger(pin) || pin < 0 || pin >= GATE_TYPES[target.type].inputs) return null;

    const existing = this.wireInto(to, pin);
    if (existing?.from === from) return existing;
    if (existing) this.removeWire(existing.id);

    const wire = { id, from, to, pin, value: source.out };
    this.wires.set(id, wire);
    this.#wireByPin.set(pinKey(to, pin), wire);
    return wire;
  }

  removeWire(id) {
    const wire = this.wires.get(id);
    if (!wire) return;
    this.#wireByPin.delete(pinKey(wire.to, wire.pin));
    this.wires.delete(id);
  }

  wireInto(gateId, pin) {
    return this.#wireByPin.get(pinKey(gateId, pin));
  }

  wiresFrom(gateId) {
    return [...this.wires.values()].filter((wire) => wire.from === gateId);
  }

  wiresOf(gateId) {
    return [...this.wires.values()].filter((wire) => wire.from === gateId || wire.to === gateId);
  }

  /** Finds the free spot nearest to (x, y) so new gates never stack. */
  findFreeSpot(x, y) {
    const isFree = (cx, cy) => [...this.gates.values()].every((gate) =>
      Math.abs(gate.x - cx) > GATE_SIZE.cols || Math.abs(gate.y - cy) >= GATE_SIZE.rows);
    let best = { x, y };
    let bestDistance = Infinity;
    for (let cy = 0; cy <= BOARD.rows - GATE_SIZE.rows; cy++) {
      for (let cx = 0; cx <= BOARD.cols - GATE_SIZE.cols; cx++) {
        const distance = (cx - x) ** 2 + (cy - y) ** 2;
        if (distance < bestDistance && isFree(cx, cy)) {
          best = { x: cx, y: cy };
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  /** `out` is saved too, so a latch remembers its bit after a reload. */
  toJSON() {
    return {
      app: 'gatecraft',
      version: SCHEMA_VERSION,
      tick: this.tick,
      gates: [...this.gates.values()].map((gate) => ({ ...gate })),
      wires: [...this.wires.values()].map(({ id, from, to, pin }) => ({ id, from, to, pin })),
    };
  }

  /**
   * Builds a circuit from parsed JSON, or throws an Error whose message is
   * fit to show the user. The caller's current circuit is never touched, so a
   * bad file cannot damage the board.
   */
  static fromJSON(data) {
    if (data?.app !== 'gatecraft' || !Array.isArray(data.gates) || !Array.isArray(data.wires)) {
      throw new Error('This is not a GateCraft circuit file.');
    }
    if (data.version !== SCHEMA_VERSION) {
      throw new Error(`This file uses version ${data.version}; GateCraft reads version ${SCHEMA_VERSION}.`);
    }
    if (data.gates.length > MAX_GATES) throw new Error(`This file has more than ${MAX_GATES} components.`);

    const circuit = new Circuit();
    const isNewId = (id) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id)
      && !circuit.gates.has(id) && !circuit.wires.has(id);

    for (const gate of data.gates) {
      if (!isNewId(gate?.id)) throw new Error('A component has a missing or repeated id.');
      if (!Object.hasOwn(GATE_TYPES, gate.type)) throw new Error(`Unknown component type "${gate.type}".`);
      if (!Number.isFinite(gate.x) || !Number.isFinite(gate.y)) throw new Error(`Component ${gate.id} has no position.`);
      circuit.addGate(gate.type, gate.x, gate.y, {
        id: gate.id,
        label: String(gate.label ?? '').slice(0, 12),
        out: gate.out === 1 ? 1 : 0,
        on: gate.on === true,
        halfPeriod: Number.isFinite(gate.halfPeriod) ? gate.halfPeriod : undefined,
      });
    }
    for (const wire of data.wires) {
      if (!isNewId(wire?.id)) throw new Error('A wire has a missing or repeated id.');
      if (circuit.wireInto(wire.to, wire.pin)) throw new Error(`Wire ${wire.id} shares an input pin with another wire.`);
      if (!circuit.addWire(wire.from, wire.to, wire.pin, wire.id)) {
        throw new Error(`Wire ${wire.id} connects to something that does not exist.`);
      }
    }

    // Start numbering after the highest imported id, so new ids cannot clash.
    for (const id of [...circuit.gates.keys(), ...circuit.wires.keys()]) {
      const number = Number(/^[gw](\d{1,9})$/.exec(id)?.[1] ?? 0);
      circuit.#nextNumber = Math.max(circuit.#nextNumber, number + 1);
    }
    circuit.tick = Number.isSafeInteger(data.tick) && data.tick >= 0 ? data.tick : 0;
    return circuit;
  }
}
