# GateCraft

A digital logic simulator for the browser. Place gates, wire them together, and watch signals move one tick at a time, including through feedback loops that remember.

Built for Script Wars 2026 (Task 05) with plain HTML, CSS and JavaScript. No libraries, no build step.

**Live demo:** https://maneesh-30.github.io/gatecraft/

![Building an XOR circuit by hand, then setting and resetting an SR latch](screenshots/demo.gif)

## Try it in 30 seconds

1. The SR latch is already on the board, with Q lit. Click **R** on, then off. Q stays dark: the circuit remembered.
2. Click **S** on, then off. Q lights up again and stays lit.
3. Press **Full adder** in the preset row and click the toggles. The matching truth table row lights up.
4. Press **Clocked D latch** and flip **D**. On the timing diagram, Q only follows D while Clk is high.

| Clocked D latch | Full adder |
|---|---|
| ![D latch with its timing diagram](screenshots/d-latch.png) | ![Full adder with its truth table](screenshots/full-adder.png) |

## Features

**Checkpoint 1: workspace and wiring**
- AND, OR, NOT, XOR, Toggle and LED, plus NAND, NOR and Clock, on a fixed 56 × 30 grid
- Click or drag to place a part, and drag to move it
- Click an output pin, then an input pin, to wire them. Dragging between pins also works, from either end
- Click a wire to delete it. Deleting a gate removes its wires
- HIGH is shown by colour, by line thickness and by a 0 or 1 on each pin, so it never depends on colour alone

**Checkpoint 2: tick engine**
- Double-buffered simulation with Play, Pause, Step 1 tick, and 1 to 60 ticks per second
- The State readout says whether the circuit is stable, settling or oscillating

**Checkpoint 3: save, load and presets**
- JSON export and import. Files are fully checked first, so a bad file never touches your board
- Autosave to `localStorage`, including latched bits
- Five one-click presets: SR latch, half adder, full adder, ring oscillator and clocked D latch

**Beyond the brief**
- A live timing diagram for every toggle, clock and LED
- An automatic truth table that also detects memory (`M`) and outputs that never settle (`~`)
- Undo and redo for every edit, switches included
- Zoom up to 300% with the buttons, the keyboard, or Ctrl and the mouse wheel

### Keyboard

| Key | Action |
|---|---|
| Tab | Move between parts, pins and wires |
| Enter | Flip a toggle, start or finish a wire, or delete a focused wire |
| Arrow keys | Move the focused part |
| Delete | Delete the focused part or wire |
| Space / `.` | Play or pause (when no part is focused) / step one tick |
| Esc | Cancel a wire |
| + / - / 0 | Zoom in / zoom out / show the whole board |
| Ctrl+Z / Ctrl+Y | Undo / redo |

## User stories

Every story in the brief is done, with the optional ones:

- [x] Workspace with AND, OR, NOT, XOR, Toggle and LED: press or drag any part under **Parts**, then drag it around the board
- [x] Wires from an output pin to an input pin, deleted with a click
- [x] HIGH and LOW shown live on wires, pins and LEDs: flip a toggle on any preset
- [x] Double-buffered tick engine with Play, Pause, **Step 1 tick** and a speed slider
- [x] Feedback loops run without a stack overflow: **SR latch** holds its state, **Ring oscillator** never settles
- [x] Deleting a part also deletes every wire attached to it: select one and press Delete
- [x] At least three presets in one click: there are five
- [x] **Export JSON** and **Import JSON**, with a readable message for a bad file
- [x] Autosave: change something and reload the page
- [x] No console errors while wiring, deleting, importing and exporting
- [x] Optional: a Clock part, and NAND and NOR
- [x] Tick loop, JSON format and both questions answered below

## How the simulation works

Each tick has two phases, in `stepSimulation()` ([js/engine.js](js/engine.js)):

1. **Read.** Every gate works out its next output from the wires as they are now. Results go into a separate map, `nextOutputs`.
2. **Commit.** Once every gate is done, the results are copied to the gates and wires together.

Nothing calls anything else recursively, so a loop is just more data. The tests run a feedback ring of 5,001 NOT gates without growing the stack.

### Power-on

If both gates of a latch start LOW and update in lockstep, they flip together forever. Real gates never power up at exactly the same instant. `powerUp()` copies that: once, when a preset loads or you press Power cycle, gates are evaluated one after another, so one side wins.

### Truth tables

`truthTable()` ([js/analyze.js](js/analyze.js)) runs copies of the circuit, never the live board. It settles each input combination twice, powering the gates up in opposite orders. Plain logic gives the same answer both times. If the answers differ, the output depends on history, so the table shows `M`.

## JSON format

```json
{
  "app": "gatecraft",
  "version": 1,
  "tick": 42,
  "gates": [
    { "id": "g1", "type": "INPUT", "x": 10, "y": 7, "label": "A", "out": 1, "on": true },
    { "id": "g2", "type": "LED", "x": 30, "y": 7, "label": "", "out": 1 }
  ],
  "wires": [
    { "id": "w3", "from": "g1", "to": "g2", "pin": 0 }
  ]
}
```

`x` and `y` are grid cells. `from` and `to` are gate ids, and `pin` is the input number on the target, starting at 0. `out` is the gate's current output, which is how a latch keeps its bit. Clocks also have `halfPeriod`, in ticks.

## Questions from the brief

### 1. Two ticks of an SR latch, and what breaks without the second buffer

In the SR latch preset, `g3` is the NOR gate that drives Q and `g4` is the one that drives Q̅. Start with Q = 0, then switch S on. After one tick, the wire from S carries 1. The next two ticks are the interesting ones:

| | `g3` reads (R, Q̅) | `g4` reads (Q, S) | `nextOutputs` | After commit |
|---|---|---|---|---|
| **Tick A** | 0, 1 | 0, **1** | `g3` → 0, `g4` → 0 | Q = 0, Q̅ = 0 |
| **Tick B** | 0, **0** | 0, 1 | `g3` → 1, `g4` → 0 | Q = 1, Q̅ = 0 |

In tick A, `g4` sees S and drops to 0. `g3` can't react yet, because `readInputs()` still gives it the old value of the wire from `g4`. In tick B that wire has been committed, so `g3` rises. The latch is set, and from here Q holds `g4` at 0 even after S is released.

If `stepSimulation()` wrote to `wire.value` inside the first loop, a gate would see a mix of old and new values, depending on its place in the `gates` map. Two things would break:

- **Timing.** A signal could cross many gates in one tick or just one, depending on the order you placed them.
- **Results.** Start the latch with every signal at 0 and both inputs off, and update in place: evaluating `g3` first gives Q = 1, and evaluating `g4` first gives Q = 0. The same drawing would behave differently because of the order its parts were added.

`powerUp()` uses that order dependence on purpose, once, to break the power-on tie. The running simulation never does.

### 2. Deleting a gate with three wires, and avoiding id clashes after an import

`deleteGate()` in [js/main.js](js/main.js) calls `circuit.removeGate(id)`.

**State**, in [js/circuit.js](js/circuit.js):
- `wiresOf(id)` collects every wire that starts or ends at the gate.
- `removeWire()` runs for each one. It deletes the wire from `wires` and from `#wireByPin`, the index that input reads use. If that second step were missed, the gate on the other end would keep reading a wire that no longer exists.
- The gate is deleted from `gates`.

**Screen**, in `refresh()`:
- `BoardView.syncStructure()` removes the SVG elements of any gate or wire that is no longer in the circuit.
- The selection is cleared, and so is a half-drawn wire that started at that gate.
- The truth table is rebuilt, and `Scope.record()` drops the deleted part's trace.

The other ends of the wires need no reset: an input pin with no wire reads LOW.

**Ids.** `Circuit.fromJSON()` keeps the ids in the file, then moves `#nextNumber` past the highest number it finds. If the file goes up to `w17`, the next part is `g18`. `#newId()` also checks that an id is unused before handing it out, which covers hand-edited files with unusual ids. Files with repeated ids are rejected.

## Run it locally

The code uses JavaScript modules, which browsers only load over HTTP, so open it through any static server:

```
python -m http.server 8000
```

Then visit `http://localhost:8000`.

To run the tests (Node 20 or later, nothing to install):

```
node --test
```

## Files

| File | Job |
|---|---|
| `js/engine.js` | Gate logic, `stepSimulation()`, `powerUp()` |
| `js/circuit.js` | Gates, wires, ids, JSON |
| `js/analyze.js` | Truth tables |
| `js/presets.js` | Ready-made circuits |
| `js/view.js` | SVG drawing and wire routing |
| `js/scope.js` | Timing diagram |
| `js/history.js`, `js/storage.js` | Undo and redo, autosave and export |
| `js/main.js` | User input and the simulation loop |
| `tests/engine.test.js` | Tests for everything that does not need a browser |
