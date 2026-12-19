/**
 * Draws a Circuit as SVG. The view only ever reads the circuit; every change
 * goes through main.js. syncStructure() runs after edits, and the much cheaper
 * updateSignals() runs after ticks.
 */
import { BOARD, GATE_SIZE } from './circuit.js';
import { GATE_TYPES, readInputs } from './engine.js';

export const CELL = 20;
const WIDTH = GATE_SIZE.cols * CELL;
const HEIGHT = GATE_SIZE.rows * CELL;
const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg(tag, attributes = {}, ...children) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

const AND_BODY = 'M16 8H36A22 22 0 0 1 36 52H16Z';
const OR_BODY = 'M13 8H26Q48 9 60 30Q48 51 26 52H13Q25 30 13 8Z';
const bubble = (cx) => svg('circle', { class: 'body', cx, cy: 30, r: 4 });
const caption = (x, text) => svg('text', { x, y: 34 }, text);

/** Standard schematic symbols, drawn in an 80 by 60 box. */
const SYMBOLS = {
  INPUT: () => [
    svg('path', { class: 'lead', d: 'M62 30H80' }),
    svg('rect', { class: 'slot', x: 14, y: 18, width: 48, height: 24, rx: 12 }),
    svg('circle', { class: 'knob', cx: 28, cy: 30, r: 8 }),
  ],
  CLOCK: () => [
    svg('path', { class: 'lead', d: 'M62 30H80' }),
    svg('rect', { class: 'body', x: 14, y: 12, width: 48, height: 36, rx: 3 }),
    svg('path', { class: 'mark', d: 'M22 37H30V23H38V37H46V23H54' }),
  ],
  LED: () => [
    svg('path', { class: 'lead', d: 'M0 30H24' }),
    svg('circle', { class: 'glow', cx: 42, cy: 30, r: 28 }),
    svg('circle', { class: 'bulb', cx: 42, cy: 30, r: 17 }),
  ],
  AND: () => [
    svg('path', { class: 'lead', d: 'M0 15H16M0 45H16M58 30H80' }),
    svg('path', { class: 'body', d: AND_BODY }), caption(35, 'AND'),
  ],
  NAND: () => [
    svg('path', { class: 'lead', d: 'M0 15H16M0 45H16M66 30H80' }),
    svg('path', { class: 'body', d: AND_BODY }), bubble(62), caption(35, 'NAND'),
  ],
  OR: () => [
    svg('path', { class: 'lead', d: 'M0 15H17M0 45H17M60 30H80' }),
    svg('path', { class: 'body', d: OR_BODY }), caption(37, 'OR'),
  ],
  NOR: () => [
    svg('path', { class: 'lead', d: 'M0 15H17M0 45H17M68 30H80' }),
    svg('path', { class: 'body', d: OR_BODY }), bubble(64), caption(37, 'NOR'),
  ],
  XOR: () => [
    svg('path', { class: 'lead', d: 'M0 15H12M0 45H12M60 30H80' }),
    svg('path', { class: 'body', d: OR_BODY }),
    svg('path', { class: 'mark', d: 'M8 8Q20 30 8 52' }), caption(38, 'XOR'),
  ],
  NOT: () => [
    svg('path', { class: 'lead', d: 'M0 30H18M62 30H80' }),
    svg('path', { class: 'body', d: 'M18 10L54 30L18 50Z' }), bubble(58), caption(30, 'NOT'),
  ],
};

export function drawSymbol(type) {
  return svg('g', { class: 'symbol' }, ...SYMBOLS[type]());
}

export function pinPosition(gate, side, pin = 0) {
  const isCentred = side === 'out' || GATE_TYPES[gate.type].inputs === 1;
  return {
    x: gate.x * CELL + (side === 'out' ? WIDTH : 0),
    y: gate.y * CELL + (isCentred ? 30 : [15, 45][pin]),
  };
}

/** Routes a trace in square runs, then cuts the corners at 45 degrees like a PCB. */
export function routeWire(start, end, pin = 0) {
  const points = [start];
  if (end.x - start.x >= 40) {
    // Turn soon after leaving, so long runs do not pass through other gates.
    // The column depends only on the source: wires from one output share a
    // trunk, while wires from different outputs stay apart.
    const column = start.x + 20 + (Math.floor(start.y / CELL) % 6) * 9;
    const turn = Math.min(column, (start.x + end.x) / 2);
    points.push({ x: turn, y: start.y }, { x: turn, y: end.y });
  } else {
    // Feedback: leave to the right, cross between the gates, return from the left.
    const out = start.x + 18;
    const back = end.x - (pin ? 27 : 18); // keeps a latch's two return paths apart
    const isSpaced = Math.abs(end.y - start.y) > 90;
    const lane = isSpaced
      ? (start.y + end.y) / 2 + (end.y > start.y ? -10 : 10)
      : Math.max(start.y, end.y) + 48;
    points.push({ x: out, y: start.y }, { x: out, y: lane }, { x: back, y: lane }, { x: back, y: end.y });
  }
  points.push(end);

  let path = `M${start.x} ${start.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = pointTowards(points[i], points[i - 1]);
    const b = pointTowards(points[i], points[i + 1]);
    path += `L${a.x} ${a.y}L${b.x} ${b.y}`;
  }
  return `${path}L${end.x} ${end.y}`;
}

function pointTowards(from, to, limit = 8) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const cut = Math.min(limit, length / 2) / length;
  return { x: from.x + (to.x - from.x) * cut, y: from.y + (to.y - from.y) * cut };
}

export class BoardView {
  #gates = new Map(); // gate id -> { root, name, pins, type }
  #wires = new Map(); // wire id -> { root, hit, trace }

  constructor(root) {
    this.root = root;
    const [width, height] = [BOARD.cols * CELL, BOARD.rows * CELL];
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.wireLayer = svg('g');
    this.gateLayer = svg('g');
    this.pending = svg('path', { class: 'pending', visibility: 'hidden' });
    root.append(
      svg('defs', {}, svg('pattern', { id: 'grid', width: CELL, height: CELL, patternUnits: 'userSpaceOnUse' },
        svg('circle', { class: 'grid-dot', cx: CELL / 2, cy: CELL / 2, r: 1.2 }))),
      svg('rect', { width, height, fill: 'url(#grid)' }),
      this.wireLayer, this.gateLayer, this.pending,
    );
  }

  /** Converts a pointer position on the page to board units. */
  toBoard(clientX, clientY) {
    const point = new DOMPoint(clientX, clientY).matrixTransform(this.root.getScreenCTM().inverse());
    return { x: point.x, y: point.y };
  }

  /** Adds, moves and removes elements until the SVG matches the circuit. */
  syncStructure(circuit, selectedId) {
    removeMissing(this.#gates, circuit.gates);
    removeMissing(this.#wires, circuit.wires);

    for (const gate of circuit.gates.values()) {
      let node = this.#gates.get(gate.id);
      if (node && node.type !== gate.type) {
        // Another circuit was loaded, and it uses this id for a different part.
        node.root.remove();
        node = null;
      }
      if (!node) {
        node = createGate(gate);
        this.#gates.set(gate.id, node);
        this.gateLayer.append(node.root);
      }
      node.root.setAttribute('transform', `translate(${gate.x * CELL} ${gate.y * CELL})`);
      node.root.classList.toggle('selected', gate.id === selectedId);
      node.name.textContent = gate.label;
    }
    for (const wire of circuit.wires.values()) {
      let node = this.#wires.get(wire.id);
      if (!node) {
        node = createWire(wire);
        this.#wires.set(wire.id, node);
        this.wireLayer.append(node.root);
      }
      const from = circuit.gates.get(wire.from);
      const to = circuit.gates.get(wire.to);
      const path = routeWire(pinPosition(from, 'out'), pinPosition(to, 'in', wire.pin), wire.pin);
      node.hit.setAttribute('d', path);
      node.trace.setAttribute('d', path);
      node.root.setAttribute('aria-label', `Wire from ${describe(from)} to ${describe(to)}. Activate to delete.`);
    }
    this.updateSignals(circuit);
  }

  /** Repaints HIGH and LOW states, touching only the elements that changed. */
  updateSignals(circuit) {
    for (const gate of circuit.gates.values()) {
      const node = this.#gates.get(gate.id);
      const label = `${describe(gate)}, ${gate.out ? 'high' : 'low'}`;
      if (node.label !== label) {
        node.label = label;
        node.root.setAttribute('aria-label', label);
      }
      setHigh(node, gate.out);
      const inputs = readInputs(circuit, gate);
      for (const pin of node.pins) {
        const value = pin.side === 'out' ? gate.out : inputs[pin.index];
        if (pin.value !== value) pin.text.textContent = value;
        setHigh(pin, value);
      }
    }
    for (const wire of circuit.wires.values()) setHigh(this.#wires.get(wire.id), wire.value);
  }

  /** Shows the wire being drawn and marks the pins that could complete it. */
  showPending(circuit, pending, point) {
    this.root.classList.toggle('wiring', Boolean(pending));
    for (const [id, { pins }] of this.#gates) {
      for (const pin of pins) {
        const isStart = pending?.gateId === id && pending.side === pin.side && pending.pin === pin.index;
        pin.root.classList.toggle('active', isStart);
        pin.root.classList.toggle('target', Boolean(pending) && pending.side !== pin.side);
      }
    }
    this.pending.setAttribute('visibility', pending && point ? 'visible' : 'hidden');
    if (!pending || !point) return;
    const anchor = pinPosition(circuit.gates.get(pending.gateId), pending.side, pending.pin);
    this.pending.setAttribute('d', pending.side === 'out' ? routeWire(anchor, point) : routeWire(point, anchor));
  }
}

export function describe(gate) {
  const { name } = GATE_TYPES[gate.type];
  return gate.label ? `${name} ${gate.label}` : name;
}

function createGate(gate) {
  const { name, inputs, hasOutput } = GATE_TYPES[gate.type];
  const label = svg('text', { class: 'name', x: 40, y: 64 });
  const symbol = drawSymbol(gate.type);
  symbol.append(label);
  const pins = Array.from({ length: inputs }, (_, index) => createPin(gate, 'in', index, `${name} input ${index + 1}`));
  if (hasOutput) pins.push(createPin(gate, 'out', 0, `${name} output`));
  const root = svg('g', { class: 'gate', 'data-gate': gate.id, 'data-type': gate.type, tabindex: 0, role: 'button' },
    svg('rect', { class: 'slab', x: 3, y: 1, width: WIDTH - 6, height: HEIGHT + 8, rx: 5 }),
    symbol, ...pins.map((pin) => pin.root));
  return { root, name: label, pins, type: gate.type };
}

function createPin(gate, side, index, label) {
  const at = pinPosition({ ...gate, x: 0, y: 0 }, side, index);
  const text = svg('text', { class: 'value', x: at.x + (side === 'out' ? 9 : -9), y: at.y - 7 }, '0');
  const root = svg('g', { class: 'pin', 'data-side': side, 'data-pin': index, tabindex: 0, role: 'button', 'aria-label': label },
    svg('circle', { class: 'hit', cx: at.x, cy: at.y, r: 13 }),
    svg('circle', { class: 'pad', cx: at.x, cy: at.y, r: 5 }), text);
  return { root, text, side, index };
}

function createWire(wire) {
  const hit = svg('path', { class: 'hit' });
  const trace = svg('path', { class: 'trace' });
  return { hit, trace, root: svg('g', { class: 'wire', 'data-wire': wire.id, tabindex: 0, role: 'button' }, hit, trace) };
}

/** Each node remembers the value it shows, so an unchanged one costs no DOM work. */
function setHigh(node, value) {
  if (node.value === value) return;
  node.value = value;
  node.root.classList.toggle('high', value === 1);
}

function removeMissing(nodes, current) {
  for (const [id, { root }] of nodes) {
    if (current.has(id)) continue;
    root.remove();
    nodes.delete(id);
  }
}
