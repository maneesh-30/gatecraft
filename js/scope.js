/** A logic analyser: one square wave per toggle, clock and LED. */
import { GATE_TYPES } from './engine.js';

const ROW = 30;
const LABEL_WIDTH = 92;
const TICK_WIDTH = 6;
const HISTORY = 600; // ticks kept per trace, so long runs use constant memory
const ORDER = { CLOCK: 0, INPUT: 1, LED: 2 };

export class Scope {
  #traces = new Map(); // gate id -> recent values, oldest first

  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
  }

  clear() { this.#traces.clear(); }

  /** Call once per tick. */
  record(circuit) {
    for (const id of this.#traces.keys()) if (!circuit.gates.has(id)) this.#traces.delete(id);
    for (const gate of circuit.gates.values()) {
      if (!(gate.type in ORDER)) continue;
      if (!this.#traces.has(gate.id)) this.#traces.set(gate.id, []);
      const trace = this.#traces.get(gate.id);
      trace.push(gate.out);
      if (trace.length > HISTORY) trace.splice(0, HISTORY / 2);
    }
  }

  draw(circuit) {
    const gates = [...circuit.gates.values()].filter((gate) => gate.type in ORDER)
      .sort((a, b) => ORDER[a.type] - ORDER[b.type] || a.y - b.y || a.x - b.x);
    const { context: ctx, canvas } = this;
    const width = canvas.parentElement.clientWidth;
    const height = Math.max(3, gates.length) * ROW + 8;
    const ratio = devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.height = `${height}px`;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = 'middle';
    ctx.font = '14px Bahnschrift, "DIN Alternate", "Roboto Condensed", sans-serif';

    if (!gates.length) {
      ctx.fillStyle = '#a9cbbd';
      ctx.fillText('Add a toggle, clock or LED to see its signal here.', 12, height / 2);
      return;
    }

    const capacity = Math.floor((width - LABEL_WIDTH) / TICK_WIDTH);
    this.#drawRulings(circuit.tick, width, height);
    gates.forEach((gate, row) => {
      const top = row * ROW + 4;
      ctx.fillStyle = '#eef6f0';
      ctx.fillText(gate.label || GATE_TYPES[gate.type].name, 12, top + ROW / 2, LABEL_WIDTH - 18);
      const recent = (this.#traces.get(gate.id) ?? []).slice(-capacity);
      this.#drawWave(recent, top, width, gate.type === 'LED' ? '#ff5a47' : '#ffd23f');
    });
  }

  /** Vertical rules every 10 ticks, which scroll along with the waves. */
  #drawRulings(tick, width, height) {
    const ctx = this.context;
    ctx.strokeStyle = '#17463a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = width - (tick % 10) * TICK_WIDTH; x > LABEL_WIDTH; x -= 10 * TICK_WIDTH) {
      ctx.moveTo(Math.round(x) + .5, 0);
      ctx.lineTo(Math.round(x) + .5, height);
    }
    ctx.stroke();
  }

  #drawWave(values, top, width, color) {
    if (!values.length) return;
    const ctx = this.context;
    const levelY = (value) => top + (value ? 6 : ROW - 6);
    let x = width - values.length * TICK_WIDTH;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, levelY(values[0]));
    for (const value of values) {
      ctx.lineTo(x, levelY(value));
      x += TICK_WIDTH;
      ctx.lineTo(x, levelY(value));
    }
    ctx.stroke();
  }
}
