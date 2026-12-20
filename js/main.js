/** Connects the circuit, the engine and the page. All user input lands here. */
import { BOARD, Circuit, GATE_SIZE } from './circuit.js';
import { GATE_TYPES, powerUp, stepSimulation } from './engine.js';
import { truthTable, HOLD, UNSTABLE } from './analyze.js';
import { buildPreset, presetList } from './presets.js';
import { BoardView, CELL, describe, drawSymbol, svg } from './view.js';
import { downloadJSON, loadBoard, saveBoard } from './storage.js';
import { History } from './history.js';
import { Scope } from './scope.js';

const $ = (id) => document.getElementById(id);
const MAX_TICKS_PER_FRAME = 10;
const DRAG_THRESHOLD = 4;

const view = new BoardView($('board'));
const scope = new Scope($('scope'));
const history = new History();

let circuit = new Circuit();
let selectedId = null;
let pending = null; // the pin a new wire starts from: { gateId, side, pin }
let running = true;
let ticksPerSecond = 12;
let busyTicks = 0; // consecutive ticks in which something changed
let table = null;

/* ---------- Changing the circuit ---------- */

/** Runs an edit, remembering how the board looked so it can be undone. */
function edit(change) {
  const before = JSON.stringify(circuit);
  change();
  history.record(before);
  refresh();
}

function replaceCircuit(next) {
  circuit = next;
  selectedId = null;
  pending = null;
  busyTicks = 0;
  scope.clear();
  scope.record(circuit);
}

/** Redraws everything that depends on the shape of the circuit, then saves. */
function refresh() {
  if (!circuit.gates.has(selectedId)) selectedId = null;
  if (pending && !circuit.gates.has(pending.gateId)) pending = null;
  view.syncStructure(circuit, selectedId);
  view.showPending(circuit, pending, null);
  table = truthTable(circuit);
  renderTruthTable();
  renderInspector();
  renderSignals();
  renderHistoryButtons();
  $('clear').disabled = circuit.gates.size === 0;
  save();
}

function renderHistoryButtons() {
  $('undo').disabled = !history.canUndo;
  $('redo').disabled = !history.canRedo;
}

function save() {
  if (!saveBoard(circuit)) say('Autosave is off because this browser is blocking storage. Use Export JSON to keep your work.', true);
}

function placeGate(type, cellX, cellY) {
  edit(() => {
    const spot = circuit.findFreeSpot(Math.round(cellX), Math.round(cellY));
    selectedId = circuit.addGate(type, spot.x, spot.y).id;
  });
  say(`${GATE_TYPES[type].name} added.`);
}

function deleteGate(id) {
  const gate = circuit.gates.get(id);
  if (!gate) return;
  let wires;
  edit(() => { wires = circuit.removeGate(id); });
  const attached = wires.length ? ` with ${wires.length} wire${wires.length > 1 ? 's' : ''}` : '';
  say(`${describe(gate)} deleted${attached}.`);
}

function deleteWire(id) {
  edit(() => circuit.removeWire(id));
  say('Wire deleted. Undo brings it back.');
}

/** Undoable like any edit. The board keeps its shape, so there is nothing to redraw. */
function flip(gate) {
  history.record(JSON.stringify(circuit));
  gate.on = !gate.on;
  renderHistoryButtons();
  if (!running) say(`${describe(gate)} is ${gate.on ? 'on' : 'off'}. Press Step to let the signal move.`);
  save();
}

/* ---------- Wiring ---------- */

/** Starts a wire at a pin, or completes the one in progress. Either end can go first. */
function activatePin(pin) {
  if (!pending || pending.side === pin.side) {
    const isSame = pending?.gateId === pin.gateId && pending.pin === pin.pin;
    setPending(isSame ? null : pin);
    return;
  }
  const [from, to] = pin.side === 'in' ? [pending, pin] : [pin, pending];
  pending = null;
  edit(() => circuit.addWire(from.gateId, to.gateId, to.pin));
  say('Wired.');
}

function setPending(pin) {
  pending = pin;
  view.showPending(circuit, pending, null);
  say(pin ? `Now pick an ${pin.side === 'out' ? 'input' : 'output'} pin. Esc cancels.` : '');
}

function pinFrom(element) {
  const pin = element?.closest?.('.pin');
  if (!pin) return null;
  return { gateId: pin.closest('.gate').dataset.gate, side: pin.dataset.side, pin: Number(pin.dataset.pin) };
}

/* ---------- Pointer input on the board ---------- */

let drag = null;

$('board').addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  const pin = pinFrom(event.target);
  if (pin) {
    const isNewWire = !pending;
    activatePin(pin);
    // A press that starts a wire may turn into a drag to the other pin.
    if (isNewWire) drag = { kind: 'wire', x: event.clientX, y: event.clientY, moved: false };
    return;
  }
  const gateElement = event.target.closest('.gate');
  if (gateElement) {
    if (pending) setPending(null);
    select(gateElement.dataset.gate);
    const gate = circuit.gates.get(selectedId);
    const point = view.toBoard(event.clientX, event.clientY);
    drag = {
      kind: 'gate', gate, element: gateElement, moved: false, x: event.clientX, y: event.clientY,
      offsetX: point.x - gate.x * CELL, offsetY: point.y - gate.y * CELL, before: JSON.stringify(circuit),
    };
    return;
  }
  if (event.target.closest('.wire')) return;
  if (pending) setPending(null);
  select(null);
});

addEventListener('pointermove', (event) => {
  if (pending) view.showPending(circuit, pending, view.toBoard(event.clientX, event.clientY));
  if (!drag) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
  drag.moved = true;
  if (drag.kind !== 'gate') return;
  if (!circuit.gates.has(drag.gate.id)) { // deleted or undone from the keyboard, mid-drag
    drag = null;
    return;
  }
  const point = view.toBoard(event.clientX, event.clientY);
  drag.element.classList.add('dragging');
  circuit.moveGate(drag.gate.id, (point.x - drag.offsetX) / CELL, (point.y - drag.offsetY) / CELL);
  view.syncStructure(circuit, selectedId);
});

addEventListener('pointerup', (event) => {
  const finished = drag;
  drag = null;
  if (!finished) return;
  if (finished.kind === 'wire') {
    if (!finished.moved) return; // a plain click: the wire stays in progress
    const pin = pinFrom(document.elementFromPoint(event.clientX, event.clientY));
    if (pin && pin.side !== pending?.side) activatePin(pin);
    else setPending(null);
    return;
  }
  finished.element.classList.remove('dragging');
  if (!circuit.gates.has(finished.gate.id)) return;
  if (finished.moved) {
    history.record(finished.before);
    refresh();
  } else if (finished.gate.type === 'INPUT') {
    flip(finished.gate);
  }
});

addEventListener('pointercancel', () => {
  drag?.element?.classList.remove('dragging');
  drag = null;
});

$('board').addEventListener('click', (event) => {
  const wire = event.target.closest('.wire');
  if (wire && !pending) deleteWire(wire.dataset.wire);
});

/* ---------- Keyboard ---------- */

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

$('board').addEventListener('keydown', (event) => {
  const isActivate = event.key === 'Enter' || event.key === ' ';
  const isDelete = event.key === 'Delete' || event.key === 'Backspace';
  const pin = pinFrom(event.target);
  const wireId = event.target.closest('.wire')?.dataset.wire;
  const gate = circuit.gates.get(event.target.closest('.gate')?.dataset.gate);

  if (pin && isActivate) activatePin(pin);
  else if (wireId && (isActivate || isDelete)) deleteWire(wireId);
  else if (gate && isDelete) deleteGate(gate.id);
  else if (gate && isActivate) {
    select(gate.id);
    if (gate.type === 'INPUT') flip(gate);
  } else if (gate && ARROWS[event.key]) {
    const [dx, dy] = ARROWS[event.key];
    selectedId = gate.id;
    edit(() => circuit.moveGate(gate.id, gate.x + dx, gate.y + dy));
  } else return;
  event.preventDefault();
  event.stopPropagation();
});

addEventListener('keydown', (event) => {
  if (event.target.matches('input:not([type="range"])')) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') (event.shiftKey ? redo : undo)();
    else if (key === 'y') redo();
    else return;
  } else if (key === 'escape' && pending) setPending(null);
  else if ((key === 'delete' || key === 'backspace') && selectedId) deleteGate(selectedId);
  else if (key === ' ' && !event.target.matches('button')) setRunning(!running);
  else if (key === '.') stepOnce();
  else if (key === '+' || key === '=') zoomIn();
  else if (key === '-') zoomOut();
  else if (key === '0') zoomToFit();
  else return;
  event.preventDefault();
});

/* ---------- Parts palette ---------- */

for (const [type, { name, hint }] of Object.entries(GATE_TYPES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'part';
  button.title = hint;
  button.append(svg('svg', { viewBox: '0 0 80 60', 'aria-hidden': 'true' }, drawSymbol(type)), name);
  $('palette').append(button);

  let wasDragged = false;
  button.addEventListener('click', () => {
    if (wasDragged) return;
    const { x, y } = visibleCentre();
    placeGate(type, x, y);
  });
  button.addEventListener('pointerdown', (event) => {
    wasDragged = false;
    if (event.button !== 0 || event.pointerType === 'touch') return;
    startPartDrag(type, event, () => { wasDragged = true; });
  });
}

/** Drags a new part from the palette to the board. */
function startPartDrag(type, start, onDrag) {
  const listeners = new AbortController();
  const { signal } = listeners;
  let ghost = null;
  const finish = () => {
    listeners.abort();
    ghost?.remove();
  };

  addEventListener('pointermove', (event) => {
    if (!ghost) {
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_THRESHOLD) return;
      ghost = svg('svg', { class: 'drag-ghost', viewBox: '0 0 80 60' }, drawSymbol(type));
      document.body.append(ghost);
      onDrag();
    }
    ghost.style.left = `${event.clientX}px`;
    ghost.style.top = `${event.clientY}px`;
  }, { signal });

  addEventListener('pointerup', (event) => {
    const isOverBoard = $('board-scroll').contains(document.elementFromPoint(event.clientX, event.clientY));
    if (ghost && isOverBoard) {
      const point = view.toBoard(event.clientX, event.clientY);
      placeGate(type, point.x / CELL - GATE_SIZE.cols / 2, point.y / CELL - GATE_SIZE.rows / 2);
    }
    finish();
  }, { signal });
  addEventListener('pointercancel', finish, { signal });
}

/** The middle of the part of the board that is on screen, in cells. */
function visibleCentre() {
  const box = $('board-scroll').getBoundingClientRect();
  const point = view.toBoard(box.left + box.width / 2, box.top + box.height / 2);
  return {
    x: Math.min(BOARD.cols, Math.max(0, point.x / CELL)) - GATE_SIZE.cols / 2,
    y: Math.min(BOARD.rows, Math.max(0, point.y / CELL)) - GATE_SIZE.rows / 2,
  };
}

/* ---------- Zoom ---------- */

const MAX_ZOOM = 3;
let zoom = 1; // 1 shows the whole board

/** Zooms while keeping one point of the board still: the pointer, or else the middle. */
function setZoom(next, clientX, clientY) {
  const frame = $('board-scroll');
  const box = frame.getBoundingClientRect();
  const x = clientX === undefined ? frame.clientWidth / 2 : clientX - box.left;
  const y = clientY === undefined ? frame.clientHeight / 2 : clientY - box.top;
  const target = Math.min(MAX_ZOOM, Math.max(1, next));
  const growth = target / zoom;
  const left = (frame.scrollLeft + x) * growth - x;
  const top = (frame.scrollTop + y) * growth - y;

  zoom = target;
  $('board').style.setProperty('--zoom', zoom);
  frame.classList.toggle('zoomed', zoom > 1);
  frame.scrollLeft = left;
  frame.scrollTop = top;
  $('zoom-fit').textContent = `${Math.round(zoom * 100)}%`;
  $('zoom-out').disabled = $('zoom-fit').disabled = zoom === 1;
  $('zoom-in').disabled = zoom === MAX_ZOOM;
}

const ZOOM_STEP = 0.25;
const zoomIn = () => setZoom((Math.floor(zoom / ZOOM_STEP + 0.01) + 1) * ZOOM_STEP);
const zoomOut = () => setZoom((Math.ceil(zoom / ZOOM_STEP - 0.01) - 1) * ZOOM_STEP);
const zoomToFit = () => setZoom(1);

$('zoom-in').addEventListener('click', zoomIn);
$('zoom-out').addEventListener('click', zoomOut);
$('zoom-fit').addEventListener('click', zoomToFit);
// A pinch on a trackpad arrives as a wheel event with Ctrl held.
$('board-scroll').addEventListener('wheel', (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  const pixels = event.deltaMode === 0 ? event.deltaY : event.deltaY * 33; // some mice count in lines
  setZoom(zoom * Math.exp(-pixels / 500), event.clientX, event.clientY);
}, { passive: false });
setZoom(1);

/* ---------- Toolbar ---------- */

function undo() { restore(history.undo(JSON.stringify(circuit))); }
function redo() { restore(history.redo(JSON.stringify(circuit))); }
function restore(snapshot) {
  if (!snapshot) return;
  replaceCircuit(Circuit.fromJSON(JSON.parse(snapshot)));
  refresh();
}

$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('clear').addEventListener('click', () => {
  edit(() => replaceCircuit(new Circuit()));
  say('Board cleared. Undo brings it back.');
});

for (const { key, name, note } of presetList) {
  const button = element('button', name);
  button.type = 'button';
  button.dataset.preset = key;
  button.addEventListener('click', () => {
    edit(() => replaceCircuit(buildPreset(key)));
    setRunning(true);
    say(`${note} Undo brings your last board back.`);
  });
  $('presets').append(button);
}

$('export').addEventListener('click', () => {
  downloadJSON(circuit, 'gatecraft-circuit.json');
  say('Circuit exported as gatecraft-circuit.json.');
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  try {
    const next = Circuit.fromJSON(parseJSON(await file.text()));
    edit(() => replaceCircuit(next));
    say(`Imported ${next.gates.size} parts and ${next.wires.size} wires from ${file.name}.`);
  } catch (error) {
    say(`Could not import ${file.name}. ${error.message} Your board is unchanged.`, true);
  } finally {
    target.value = ''; // lets the same file be picked again
  }
});

function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
}

/* ---------- Selected part ---------- */

function select(id) {
  if (selectedId === id) return;
  // Leaving a field applies what was typed, which has to reach the part it was for.
  if ($('inspector').contains(document.activeElement)) document.activeElement.blur();
  selectedId = id;
  view.syncStructure(circuit, selectedId);
  renderInspector();
}

function renderInspector() {
  const gate = circuit.gates.get(selectedId);
  $('inspector').hidden = !gate;
  $('nothing-selected').hidden = Boolean(gate);
  if (!gate) return;
  const { name, hint } = GATE_TYPES[gate.type];
  $('inspector-type').textContent = `${name}. ${hint}.`;
  $('gate-label').value = gate.label;
  $('half-period-row').hidden = gate.type !== 'CLOCK';
  if (gate.type === 'CLOCK') $('half-period').value = gate.halfPeriod;
}

$('inspector').addEventListener('submit', (event) => event.preventDefault());
$('gate-label').addEventListener('change', ({ target }) => {
  const gate = circuit.gates.get(selectedId);
  if (gate) edit(() => { gate.label = target.value.trim(); });
});
$('half-period').addEventListener('change', ({ target }) => {
  const ticks = Math.min(64, Math.max(1, Math.round(Number(target.value)) || 1));
  const gate = circuit.gates.get(selectedId);
  if (gate) edit(() => { gate.halfPeriod = ticks; });
});
$('delete').addEventListener('click', () => deleteGate(selectedId));

/* ---------- Truth table ---------- */

const RESULT_TEXT = { [HOLD]: 'M', [UNSTABLE]: '~' };

function renderTruthTable() {
  const container = $('truth');
  container.replaceChildren();
  if (table.reason) {
    container.append(element('p', table.reason));
    return;
  }
  const outputClass = (index) => (index === 0 ? 'first-output' : '');
  const head = element('tr');
  head.append(
    ...table.inputs.map((name) => element('th', name)),
    ...table.outputs.map((name, i) => element('th', name, outputClass(i))),
  );
  const rows = table.rows.map(({ bits, results }) => {
    const row = element('tr');
    row.append(
      ...bits.map((bit) => element('td', bit)),
      ...results.map((result, i) => element('td', RESULT_TEXT[result] ?? result, outputClass(i))),
    );
    return row;
  });
  const tableElement = element('table');
  tableElement.createTHead().append(head);
  tableElement.createTBody().append(...rows);
  container.append(tableElement);

  const results = table.rows.flatMap((row) => row.results);
  if (results.includes(HOLD)) container.append(element('p', 'M: remembers its last value.', 'key'));
  if (results.includes(UNSTABLE)) container.append(element('p', '~: never settles.', 'key'));
}

function highlightTruthRow() {
  if (table.reason) return;
  const current = table.inputIds.reduce((sum, id) => sum * 2 + (circuit.gates.get(id).on ? 1 : 0), 0);
  $('truth').querySelectorAll('tbody tr').forEach((row, i) => row.classList.toggle('now', i === current));
}

function element(tag, text = '', className = '') {
  return Object.assign(document.createElement(tag), { textContent: text, className });
}

/* ---------- Simulation loop ---------- */

function tick() {
  busyTicks = stepSimulation(circuit) ? busyTicks + 1 : 0;
  scope.record(circuit);
}

function stepOnce() {
  setRunning(false);
  tick();
  renderSignals();
  save();
}

function setRunning(next) {
  running = next;
  $('play').textContent = running ? 'Pause' : 'Play';
}

function renderSignals() {
  view.updateSignals(circuit);
  scope.draw(circuit);
  highlightTruthRow();
  $('tick').textContent = circuit.tick;
  // A signal crosses any loop-free circuit in at most one tick per gate. If
  // things are still changing after that, the circuit is driving itself.
  const isOscillating = busyTicks > circuit.gates.size;
  if (!busyTicks) $('state').textContent = 'Stable';
  else $('state').textContent = isOscillating ? 'Oscillating' : 'Settling';
}

let lastFrame = performance.now();
let owedTicks = 0;

function frame(now) {
  const elapsed = Math.max(0, now - lastFrame) / 1000;
  lastFrame = now;
  if (running) {
    // Capped, so returning to a background tab does not replay the time away.
    owedTicks = Math.min(owedTicks + elapsed * ticksPerSecond, MAX_TICKS_PER_FRAME);
    if (owedTicks >= 1) {
      for (; owedTicks >= 1; owedTicks--) tick();
      renderSignals();
    }
  }
  requestAnimationFrame(frame);
}

$('play').addEventListener('click', () => setRunning(!running));
$('step').addEventListener('click', stepOnce);
$('reset').addEventListener('click', () => {
  powerUp(circuit);
  busyTicks = 0;
  scope.clear();
  scope.record(circuit);
  renderSignals();
  save();
  say('Power cycled. Toggles kept their positions.');
});
$('speed').addEventListener('input', ({ target }) => {
  ticksPerSecond = Number(target.value);
  $('speed-value').textContent = `${ticksPerSecond} tick${ticksPerSecond === 1 ? '' : 's'}/s`;
});

addEventListener('resize', () => scope.draw(circuit));
addEventListener('pagehide', () => saveBoard(circuit)); // keeps the latest signal states

/* ---------- Start ---------- */

function say(text, isError = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', isError);
}

function start() {
  const saved = loadBoard();
  let greeting = presetList[0].note;
  try {
    replaceCircuit(saved ? Circuit.fromJSON(saved) : buildPreset(presetList[0].key));
    if (saved) greeting = 'Welcome back. Your board is as you left it.';
  } catch {
    replaceCircuit(buildPreset(presetList[0].key)); // the saved board was damaged
  }
  refresh();
  say(greeting);
  requestAnimationFrame(frame);
}

start();
