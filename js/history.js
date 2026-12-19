/** Undo/redo over whole-circuit snapshots. Circuits are small, so this stays simple. */
const LIMIT = 100;

export class History {
  #undo = [];
  #redo = [];

  /** Call with the state as it was before an edit. */
  record(snapshot) {
    this.#undo.push(snapshot);
    if (this.#undo.length > LIMIT) this.#undo.shift();
    this.#redo = [];
  }

  undo(current) { return swap(this.#undo, this.#redo, current); }
  redo(current) { return swap(this.#redo, this.#undo, current); }
  get canUndo() { return this.#undo.length > 0; }
  get canRedo() { return this.#redo.length > 0; }
}

function swap(from, to, current) {
  if (!from.length) return null;
  to.push(current);
  return from.pop();
}
