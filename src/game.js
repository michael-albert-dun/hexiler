const BOARD_RADIUS = 2;
const HEX_SIZE = 45;
const SVG_CENTER = { x: 310, y: 235 };
const MAX_GENERATION_ATTEMPTS = 800;
const MAX_ALLOWED_SOLUTIONS = 2;
const DEFAULT_RULESET = "sum-last";
const BOARD_PARAM = "b";
const MODE_PARAM = "m";
const RULE_PARAM = "r";
const SOLUTION_PARAM = "s";
const SOLUTION_CHARS = "abcde";
const DIRECTIONAL_RULES = new Set(["nondecreasing", "sum-last", "values-between"]);
const LOCK_COLORS = [
  "var(--locked-a)",
  "var(--locked-b)",
  "var(--locked-c)",
  "var(--locked-d)",
  "var(--locked-e)",
  "var(--locked-f)",
  "var(--locked-g)",
  "var(--locked-h)",
  "var(--locked-i)"
];
const NEIGHBORS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1]
];
const TILING_GROUPS = [
  {
    label: "Four Tetrahexes",
    url: "data/tetrahex-tilings-radius-2-holes-3.txt"
  },
  {
    label: "Three Tetrahexes and One Penthex",
    url: "data/polyhex-tilings-radius-2-orders-4-4-4-5-holes-2.txt"
  },
  {
    label: "Two Tetrahexes and Two Penthexes",
    url: "data/polyhex-tilings-radius-2-orders-4-4-5-5-holes-1.txt"
  },
  {
    label: "One Tetrahex and Three Penthexes",
    url: "data/polyhex-tilings-radius-2-orders-4-5-5-5-holes-0.txt"
  }
];

function sequenceSum(values) {
  return values.reduce((total, value) => total + Number(value), 0);
}

const RULESETS = {
  nondecreasing: {
    label: "Making progress",
    description: "Values must increase or stay the same along some path through the piece.",
    digits: ["1", "2", "3", "4", "5"],
    validForPath(values) {
      return isNonDecreasing(values);
    },
    targetIndexes() {
      return [];
    }
  },
  "sum-last": {
    label: "Final total",
    description: "Along some path through the piece, all but the final value must add up to the final value.",
    digits: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    validForPath(values) {
      return isSumLast(values);
    },
    targetIndexes(values) {
      return [values.length - 1];
    }
  },
  "sum-anywhere": {
    label: "Some total",
    description: "One value in the piece must equal the sum of all the other values.",
    digits: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    validForValues(values) {
      return hasValueEqualToSumOfOthers(values);
    },
    targetIndexes(values) {
      const total = sequenceSum(values);

      return values
        .map((value, index) => Number(value) * 2 === total ? index : null)
        .filter((index) => index !== null);
    }
  },
  "values-between": {
    label: "Middling middle",
    description: "Along some path through the piece, every middle value must lie strictly between the endpoint values.",
    digits: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    validForPath(values) {
      return hasMiddleValuesBetweenEnds(values);
    },
    targetIndexes(values) {
      return [0, values.length - 1];
    }
  },
  mean: {
    label: "That's just mean",
    description: "The piece must contain its exact arithmetic mean.",
    digits: ["1", "2", "3", "4", "5", "6", "7", "8"],
    validForValues(values) {
      return hasExactMeanValue(values);
    },
    targetIndexes(values) {
      const mean = exactMean(values);

      return mean === null
        ? []
        : values
          .map((value, index) => Number(value) === mean ? index : null)
          .filter((index) => index !== null);
    }
  }
};
const RULESET_ORDER = ["nondecreasing", "sum-last", "sum-anywhere", "values-between", "mean"];

const state = {
  cells: [],
  tilingGroups: [],
  selection: [],
  moves: [],
  locked: new Map(),
  invalidSelection: false,
  activeMoveIndex: null,
  dragSelection: null,
  suppressNextClick: false,
  ruleSetKey: DEFAULT_RULESET,
  solutionTiling: null,
  solutionCount: 0,
  solutionGroup: null
};

const elements = {
  board: document.querySelector("#board"),
  status: document.querySelector("#status"),
  selectionLines: document.querySelector("#selection-lines"),
  infoButton: document.querySelector("#info-button"),
  infoPanel: document.querySelector("#info-panel"),
  newButton: document.querySelector("#new-button"),
  restartButton: document.querySelector("#restart-button"),
  ruleButton: document.querySelector("#rule-button"),
  revealButton: document.querySelector("#reveal-button")
};

init();

async function init() {
  elements.newButton.addEventListener("click", newPuzzle);
  elements.restartButton.addEventListener("click", restartPuzzle);
  elements.ruleButton.addEventListener("click", cycleRule);
  elements.revealButton.addEventListener("click", revealSolution);
  elements.infoButton.addEventListener("click", toggleInfoPanel);
  document.addEventListener("keydown", handleKeyDown);
  document.addEventListener("click", closePanelsFromOutside);
  document.addEventListener("pointermove", handleDragMove);
  document.addEventListener("pointerup", endDragSelection);
  document.addEventListener("pointercancel", endDragSelection);

  await loadData();
  if (!loadPuzzleFromUrl()) {
    newPuzzle();
  }
}

async function loadData() {
  const texts = await Promise.all(TILING_GROUPS.map((group) => fetchText(group.url)));

  state.tilingGroups = TILING_GROUPS.map((group, index) => ({
    ...group,
    tilings: parseTilingText(texts[index])
  })).filter((group) => group.tilings.length > 0);
}

async function fetchText(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Could not load ${url}`);
  }

  return response.text();
}

function parseTilingText(text) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function newPuzzle({ updateUrl = true } = {}) {
  elements.status.textContent = "Finding puzzle...";

  window.setTimeout(() => {
    generatePuzzle();
    if (updateUrl) {
      updateAddressBar();
    }
    render();
  }, 0);
}

function generatePuzzle() {
  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const candidate = generateCandidate();
    const solutionCount = countValidSolutions(candidate.board, candidate.group, MAX_ALLOWED_SOLUTIONS + 1);

    if (solutionCount <= MAX_ALLOWED_SOLUTIONS) {
      state.cells = candidate.board;
      state.solutionTiling = candidate.tiling;
      state.solutionGroup = candidate.group;
      state.solutionCount = solutionCount;
      resetProgress();
      return;
    }
  }

  const candidate = generateCandidate();

  state.cells = candidate.board;
  state.solutionTiling = candidate.tiling;
  state.solutionGroup = candidate.group;
  state.solutionCount = countValidSolutions(candidate.board, candidate.group, Infinity);
  resetProgress();
}

function generateCandidate() {
  const group = randomItem(state.tilingGroups);
  const tilings = eligibleTilings(group);
  const tiling = randomItem(tilings);
  const boardCells = radiusCells(BOARD_RADIUS);
  const board = makeEmptyCells(boardCells, tiling);
  const pieces = compactTilingToPieces(tiling);

  pieces.forEach((piece) => {
    const cells = piece.map((index) => board.find((cell) => cell.index === index)).filter(Boolean);
    const values = generatePieceValues(cells);

    cells.forEach((cell, index) => {
      cell.value = values[index];
    });
  });

  return { board, group, tiling };
}

function eligibleTilings(group) {
  if (!DIRECTIONAL_RULES.has(state.ruleSetKey)) {
    return group.tilings;
  }

  const boardCells = radiusCells(BOARD_RADIUS);
  const board = boardCells.map((coord, index) => ({ index, coord, id: coordKey(coord) }));
  const tilings = group.tilings.filter((tiling) => (
    compactTilingToPieces(tiling).every((piece) => {
      const cells = piece.map((index) => board[index]).filter(Boolean);

      return hamiltonPaths(cells).length > 0;
    })
  ));

  return tilings.length > 0 ? tilings : group.tilings;
}

function makeEmptyCells(boardCells, tiling) {
  return boardCells.map((coord, index) => ({
    index,
    coord,
    id: coordKey(coord),
    value: tiling[index] === "." ? "." : ""
  }));
}

function generatePieceValues(cells) {
  const rule = currentRuleSet();
  const digits = rule.digits;

  for (let attempt = 0; attempt < 400; attempt += 1) {
    const values = randomValuesForCells(cells, rule, digits);
    const result = validatePiece(cells, values, state.ruleSetKey);

    if (result.valid) {
      return values;
    }
  }

  throw new Error(`Could not generate values for ${rule.label}.`);
}

function randomValuesForCells(cells, rule, digits) {
  if (!DIRECTIONAL_RULES.has(state.ruleSetKey)) {
    return Array.from({ length: cells.length }, () => randomItem(digits));
  }

  const paths = hamiltonPaths(cells);
  const path = randomItem(paths);
  const pathValues = randomDirectionalPathValues(rule, digits, cells.length);
  const valuesById = new Map();

  path.forEach((cell, index) => valuesById.set(cell.id, pathValues[index]));
  return cells.map((cell) => valuesById.get(cell.id));
}

function randomDirectionalPathValues(rule, digits, length) {
  if (state.ruleSetKey === "nondecreasing") {
    return Array.from({ length }, () => randomItem(digits)).sort((a, b) => Number(a) - Number(b));
  }

  if (state.ruleSetKey === "sum-last") {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const firstValues = Array.from({ length: length - 1 }, () => randomItem(digits));
      const total = sequenceSum(firstValues);

      if (digits.includes(String(total))) {
        return [...firstValues, String(total)];
      }
    }
  }

  if (state.ruleSetKey === "values-between") {
    const endpoints = digits.flatMap((first) =>
      digits.map((last) => [first, last]).filter(([first, last]) => first !== last)
    );

    for (let attempt = 0; attempt < 200; attempt += 1) {
      const [first, last] = randomItem(endpoints);
      const low = Math.min(Number(first), Number(last));
      const high = Math.max(Number(first), Number(last));
      const middleDigits = digits.filter((digit) => Number(digit) > low && Number(digit) < high);

      if (middleDigits.length > 0) {
        return [
          first,
          ...Array.from({ length: length - 2 }, () => randomItem(middleDigits)),
          last
        ];
      }
    }
  }

  return Array.from({ length }, () => randomItem(digits));
}

function countValidSolutions(board, group, stopAt) {
  let count = 0;

  for (const tiling of group.tilings) {
    if (!sameHoleMask(board, tiling)) {
      continue;
    }

    if (isValidTilingSolution(board, tiling)) {
      count += 1;

      if (count >= stopAt) {
        return count;
      }
    }
  }

  return count;
}

function sameHoleMask(board, tiling) {
  return board.every((cell, index) => (cell.value === ".") === (tiling[index] === "."));
}

function isValidTilingSolution(board, tiling) {
  return compactTilingToPieces(tiling).every((piece) => {
    const cells = piece.map((index) => board[index]).filter((cell) => cell && cell.value !== ".");
    const values = cells.map((cell) => cell.value);

    return validatePiece(cells, values, state.ruleSetKey).valid;
  });
}

function compactTilingToPieces(tiling) {
  const pieces = [];

  [...tiling].forEach((label, index) => {
    if (label === ".") {
      return;
    }

    const pieceIndex = parseInt(label, 36);

    if (!pieces[pieceIndex]) {
      pieces[pieceIndex] = [];
    }

    pieces[pieceIndex].push(index);
  });

  return pieces.filter(Boolean);
}

function validateSelection(selection) {
  const cells = selection.map(getCellById).filter(Boolean);

  if (cells.length < 4 || cells.length > 5) {
    return { valid: false, reason: "Choose four or five hexes." };
  }

  if (new Set(selection).size !== selection.length) {
    return { valid: false, reason: "A hex can only be used once." };
  }

  if (cells.some((cell) => state.locked.has(cell.id) || cell.value === ".")) {
    return { valid: false, reason: "Locked hexes and holes cannot be selected." };
  }

  return validatePiece(cells, cells.map((cell) => cell.value), state.ruleSetKey);
}

function validatePiece(cells, values, ruleKey) {
  const rule = RULESETS[ruleKey];

  if (!rule || cells.length !== values.length || !values.every((value) => rule.digits.includes(value))) {
    return { valid: false, reason: "Those digits do not match this rule." };
  }

  if (!isConnected(cells)) {
    return { valid: false, reason: "Those hexes are not edge-connected." };
  }

  if (DIRECTIONAL_RULES.has(ruleKey)) {
    return validateDirectionalPiece(cells, values, rule);
  }

  if (!rule.validForValues(values)) {
    return { valid: false, reason: "Those digits do not satisfy the rule." };
  }

  return {
    valid: true,
    targetCellIds: rule.targetIndexes(values).map((index) => cells[index]?.id).filter(Boolean),
    targetValueIndexes: rule.targetIndexes(values)
  };
}

function validateDirectionalPiece(cells, values, rule) {
  const paths = hamiltonPaths(cells);

  if (paths.length === 0) {
    return { valid: false, reason: "This shape has no Hamilton path." };
  }

  for (const path of paths) {
    const pathValues = path.map((cell) => values[cells.indexOf(cell)]);

    if (rule.validForPath(pathValues)) {
      const targetIndexes = rule.targetIndexes(pathValues);

      return {
        valid: true,
        targetCellIds: targetIndexes.map((index) => path[index]?.id).filter(Boolean),
        targetValueIndexes: targetIndexes
      };
    }
  }

  return { valid: false, reason: "Those digits do not satisfy the rule on any Hamilton path." };
}

function hamiltonPaths(cells) {
  const ids = new Set(cells.map((cell) => cell.id));
  const paths = [];

  cells.forEach((start) => {
    walk([start], new Set([start.id]));
  });

  function walk(path, seen) {
    if (path.length === cells.length) {
      paths.push([...path]);
      return;
    }

    neighborsOf(path[path.length - 1].coord)
      .map((coord) => getCellFromListById(cells, coordKey(coord)))
      .filter((cell) => cell && ids.has(cell.id) && !seen.has(cell.id))
      .forEach((cell) => {
        seen.add(cell.id);
        path.push(cell);
        walk(path, seen);
        path.pop();
        seen.delete(cell.id);
      });
  }

  return paths;
}

function resetProgress() {
  state.selection = [];
  state.moves = [];
  state.locked.clear();
  state.invalidSelection = false;
  state.activeMoveIndex = null;
  state.dragSelection = null;
  state.suppressNextClick = false;
}

function render() {
  elements.board.innerHTML = "";
  renderToolbar();

  state.cells.forEach((cell) => {
    elements.board.append(makeCellGroup(cell));
  });

  renderSelectionLines();
  renderStatus();
}

function renderToolbar() {
  const rule = currentRuleSet();

  elements.ruleButton.textContent = rule.label;
  elements.ruleButton.title = rule.description;
  elements.ruleButton.setAttribute("aria-label", `${rule.label}: ${rule.description}. Switch rule.`);
}

function renderStatus() {
  if (state.locked.size === activeCellCount()) {
    elements.status.textContent = `Complete. ${solutionCountText()}`;
    return;
  }

  elements.status.textContent = `${state.solutionGroup?.label || "Hex Tiling"}; ${solutionCountText()}`;
}

function solutionCountText() {
  if (state.solutionCount > MAX_ALLOWED_SOLUTIONS) {
    return `${state.solutionCount} Solutions Found`;
  }

  return `${state.solutionCount} Solution${state.solutionCount === 1 ? "" : "s"}`;
}

function makeCellGroup(cell) {
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  const face = makeHex(cell, "hex-face", HEX_SIZE - 3);
  const highlight = makeHex(cell, "hex-highlight", HEX_SIZE - 14);
  const value = document.createElementNS("http://www.w3.org/2000/svg", "text");
  const { x, y } = axialToPixel(cell.coord);
  const lockIndex = state.locked.get(cell.id);

  group.classList.add("hex-cell");
  if (cell.value === ".") {
    group.classList.add("is-hole");
  }
  if (state.selection.includes(cell.id)) {
    group.classList.add("is-selected");
  }
  if (state.invalidSelection && state.selection.includes(cell.id)) {
    group.classList.add("is-invalid");
  }
  if (lockIndex !== undefined) {
    group.classList.add("is-locked");
    group.style.setProperty("--lock-color", LOCK_COLORS[lockIndex % LOCK_COLORS.length]);

    if (state.activeMoveIndex === lockIndex) {
      group.classList.add("is-active-group");
    }
    if (isDeleteAnchorCell(cell, lockIndex)) {
      group.classList.add("is-delete-anchor");
    }
    if (isRuleTargetCell(cell, lockIndex)) {
      group.classList.add("is-rule-target");
    }
  }

  group.setAttribute("role", cell.value === "." ? "presentation" : "button");
  group.setAttribute("tabindex", cell.value === "." ? "-1" : "0");
  group.dataset.id = cell.id;
  group.setAttribute("aria-label", cellLabel(cell));
  group.addEventListener("click", (event) => selectCell(cell, event));
  group.addEventListener("pointerdown", (event) => startDragSelection(cell, event));
  group.addEventListener("pointerenter", () => extendDragSelection(cell));
  group.addEventListener("pointerup", (event) => endDragSelection(event));
  group.addEventListener("pointercancel", (event) => endDragSelection(event));

  value.classList.add("hex-value");
  value.setAttribute("x", x);
  value.setAttribute("y", y + 1);
  value.textContent = cell.value === "." ? "" : cell.value;

  group.append(face, highlight, value);
  if (isDeleteAnchorCell(cell, lockIndex)) {
    group.append(makeDeleteBadge(cell));
  }

  return group;
}

function makeHex(cell, className, radius) {
  const { x, y } = axialToPixel(cell.coord);
  const polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");

  polygon.setAttribute("class", className);
  polygon.setAttribute("points", hexPoints(x, y, radius));
  return polygon;
}

function makeDeleteBadge(cell) {
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const cross = document.createElementNS("http://www.w3.org/2000/svg", "text");
  const { x, y } = axialToPixel(cell.coord);

  group.classList.add("delete-badge");
  circle.classList.add("delete-badge-face");
  circle.setAttribute("cx", x - 24);
  circle.setAttribute("cy", y - 25);
  circle.setAttribute("r", 13);
  cross.classList.add("delete-badge-cross");
  cross.setAttribute("x", x - 24);
  cross.setAttribute("y", y - 25);
  cross.textContent = "x";
  group.append(circle, cross);

  return group;
}

function renderSelectionLines() {
  elements.selectionLines.innerHTML = "";

  state.moves.forEach((move, index) => {
    const row = document.createElement("button");

    row.type = "button";
    row.className = "selection-row is-complete";
    if (state.activeMoveIndex === index) {
      row.classList.add("is-active");
    }
    row.style.setProperty("--lock-color", LOCK_COLORS[index % LOCK_COLORS.length]);
    row.setAttribute("aria-label", `Completed piece: ${move.values}`);
    row.addEventListener("click", () => selectMoveLine(index));
    [...move.values].forEach((value, valueIndex) => {
      row.append(makeMiniTile(value, move.targetValueIndexes.includes(valueIndex)));
    });
    elements.selectionLines.append(row);
  });

  if (state.selection.length > 0) {
    const row = document.createElement("div");
    const values = readSelectionValues(state.selection);

    row.className = state.invalidSelection
      ? "selection-row is-current is-invalid"
      : "selection-row is-current";
    row.setAttribute("aria-label", `Current selection: ${values}`);
    [...values].forEach((value) => row.append(makeMiniTile(value, false)));
    elements.selectionLines.append(row);
  }
}

function makeMiniTile(value, isTarget) {
  const tile = document.createElement("span");

  tile.className = isTarget ? "mini-tile is-rule-target" : "mini-tile";
  tile.textContent = value;
  return tile;
}

function selectCell(cell, event) {
  if (event && state.suppressNextClick) {
    state.suppressNextClick = false;
    return;
  }

  if (cell.value === ".") {
    return;
  }

  if (state.locked.has(cell.id)) {
    handleLockedCellTap(cell);
    return;
  }

  if (state.selection.includes(cell.id)) {
    state.selection = state.selection.filter((id) => id !== cell.id);
    render();
    return;
  }

  addCellToSelection(cell);
}

function startDragSelection(cell, event) {
  if (event.pointerType === "mouse" && event.button !== 0) {
    return;
  }

  state.dragSelection = {
    pointerId: event.pointerId,
    completed: false,
    moved: false
  };

  if (cell.value === "." || state.locked.has(cell.id)) {
    state.dragSelection = null;
    return;
  }

  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  addCellToSelection(cell);
}

function extendDragSelection(cell) {
  if (!state.dragSelection || state.dragSelection.completed || state.locked.has(cell.id) || cell.value === ".") {
    return;
  }

  state.dragSelection.moved = true;
  addCellToSelection(cell);
}

function handleDragMove(event) {
  if (
    !state.dragSelection ||
    state.dragSelection.completed ||
    state.dragSelection.pointerId !== event.pointerId
  ) {
    return;
  }

  const cellGroup = document.elementFromPoint(event.clientX, event.clientY)?.closest(".hex-cell");
  const cell = cellGroup ? getCellById(cellGroup.dataset.id) : null;

  if (cell) {
    extendDragSelection(cell);
  }
}

function endDragSelection(event) {
  if (!state.dragSelection || state.dragSelection.pointerId !== event.pointerId) {
    return;
  }

  state.dragSelection = null;
  state.suppressNextClick = true;
  window.setTimeout(() => {
    state.suppressNextClick = false;
  }, 0);
}

function addCellToSelection(cell) {
  if (state.locked.has(cell.id) || state.selection.includes(cell.id) || state.selection.length >= 5) {
    return;
  }

  state.selection.push(cell.id);

  if (state.selection.length === 5) {
    const result = validateSelection(state.selection);

    if (result.valid) {
      commitSelection(result);
      return;
    }

    rejectSelection();
    return;
  }

  render();
}

function commitSelection(result) {
  const lockIndex = state.moves.length;
  const cells = [...state.selection];
  const values = readSelectionValues(cells);
  const sortedCells = cells.map(getCellById).filter(Boolean).sort(compareCells);
  const targetCellIds = result.targetCellIds || [];

  cells.forEach((id) => state.locked.set(id, lockIndex));
  state.moves.push({
    cells,
    values,
    targetCellIds,
    targetValueIndexes: sortedCells
      .map((cell, index) => targetCellIds.includes(cell.id) ? index : null)
      .filter((index) => index !== null)
  });
  state.selection = [];
  state.invalidSelection = false;

  if (state.dragSelection) {
    state.dragSelection.completed = true;
  }

  render();
}

function rejectSelection() {
  state.invalidSelection = true;
  render();
  window.setTimeout(() => {
    state.selection = [];
    state.invalidSelection = false;
    render();
  }, 360);
}

function handleLockedCellTap(cell) {
  const lockedMoveIndex = state.locked.get(cell.id);

  if (lockedMoveIndex === undefined) {
    return;
  }

  if (isDeleteAnchorCell(cell, lockedMoveIndex)) {
    deleteMove(lockedMoveIndex);
    return;
  }

  state.selection = [];
  state.activeMoveIndex = state.activeMoveIndex === lockedMoveIndex ? null : lockedMoveIndex;
  render();
}

function selectMoveLine(index) {
  state.selection = [];
  state.activeMoveIndex = state.activeMoveIndex === index ? null : index;
  render();
}

function deleteMove(index) {
  state.moves.splice(index, 1);
  state.selection = [];
  state.activeMoveIndex = null;
  state.invalidSelection = false;
  rebuildLockedMap();
  render();
}

function restartPuzzle() {
  resetProgress();
  render();
}

function revealSolution() {
  if (!state.solutionTiling) {
    return;
  }

  if (backtrackToSolvableState()) {
    render();
    return;
  }

  const piece = nextHiddenSolutionPiece();

  if (!piece) {
    return;
  }

  const cells = piece
    .map((index) => state.cells[index])
    .filter((cell) => cell && cell.value !== ".")
    .map((cell) => cell.id);
  const result = validateSelection(cells);

  state.selection = cells;

  if (result.valid) {
    commitSelection(result);
  } else {
    state.selection = [];
    render();
  }
}

function backtrackToSolvableState() {
  let changed = false;
  let compatible = findCompatibleSolution();

  while (!compatible && state.moves.length > 0) {
    state.moves.pop();
    changed = true;
    compatible = findCompatibleSolution();
  }

  if (compatible) {
    state.solutionGroup = compatible.group;
    state.solutionTiling = compatible.tiling;
  }

  if (changed) {
    state.selection = [];
    state.activeMoveIndex = null;
    state.invalidSelection = false;
    rebuildLockedMap();
  }

  return changed;
}

function findCompatibleSolution() {
  for (const group of state.tilingGroups) {
    for (const tiling of group.tilings) {
      if (
        sameHoleMask(state.cells, tiling) &&
        tilingIncludesCompletedMoves(tiling) &&
        isValidTilingSolution(state.cells, tiling)
      ) {
        return { group, tiling };
      }
    }
  }

  return null;
}

function tilingIncludesCompletedMoves(tiling) {
  const pieceKeys = new Set(compactTilingToPieces(tiling).map((piece) => {
    const ids = piece
      .map((index) => state.cells[index])
      .filter((cell) => cell && cell.value !== ".")
      .map((cell) => cell.id);

    return cellSetKey(ids);
  }));

  return state.moves.every((move) => pieceKeys.has(cellSetKey(move.cells)));
}

function nextHiddenSolutionPiece() {
  return compactTilingToPieces(state.solutionTiling).find((piece) => {
    const cells = piece
      .map((index) => state.cells[index])
      .filter((cell) => cell && cell.value !== ".")
      .map((cell) => cell.id);

    return cells.length > 0 && cells.every((id) => !state.locked.has(id));
  });
}

function cellSetKey(ids) {
  return [...ids].sort().join("|");
}

function cycleRule() {
  const index = RULESET_ORDER.indexOf(state.ruleSetKey);

  state.ruleSetKey = RULESET_ORDER[(index + 1) % RULESET_ORDER.length] || DEFAULT_RULESET;
  newPuzzle();
}

function loadPuzzleFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const boardString = params.get(BOARD_PARAM);
  const ruleKey = params.get(RULE_PARAM);
  const modeKey = params.get(MODE_PARAM);

  if (!boardString) {
    return false;
  }

  const normalizedRule = normalizeRuleSetKey(ruleKey);
  const modeIndex = readModeIndex(modeKey);
  const group = state.tilingGroups[modeIndex];

  if (!RULESETS[normalizedRule] || !group || !isValidBoardString(boardString, normalizedRule)) {
    return false;
  }

  const solutionTiling = decodeSolutionTiling(params.get(SOLUTION_PARAM), boardString, normalizedRule, modeIndex);

  state.ruleSetKey = normalizedRule;
  state.cells = makeCellsFromBoardString(boardString);
  state.solutionGroup = group;
  state.solutionTiling = isValidSharedSolution(state.cells, group, solutionTiling)
    ? solutionTiling
    : findCompatibleSolution()?.tiling || null;
  state.solutionCount = countValidSolutions(state.cells, group, MAX_ALLOWED_SOLUTIONS + 1);
  resetProgress();
  render();
  return true;
}

function updateAddressBar() {
  if (!state.cells.length || !state.solutionGroup || !state.solutionTiling) {
    return;
  }

  window.history.replaceState(null, "", makePuzzleUrl());
}

function makePuzzleUrl() {
  const url = new URL(window.location.href);
  const boardString = makeBoardString();
  const modeIndex = state.tilingGroups.indexOf(state.solutionGroup);

  url.searchParams.set(MODE_PARAM, String(Math.max(0, modeIndex)));
  url.searchParams.set(RULE_PARAM, state.ruleSetKey);
  url.searchParams.set(BOARD_PARAM, boardString);
  url.searchParams.set(SOLUTION_PARAM, encodeSolutionTiling(state.solutionTiling, boardString, state.ruleSetKey, modeIndex));
  url.hash = "";
  return url.toString();
}

function makeBoardString() {
  return state.cells.map((cell) => cell.value).join("");
}

function makeCellsFromBoardString(boardString) {
  return radiusCells(BOARD_RADIUS).map((coord, index) => ({
    index,
    coord,
    id: coordKey(coord),
    value: boardString[index]
  }));
}

function isValidBoardString(boardString, ruleKey) {
  const digits = RULESETS[ruleKey]?.digits || [];

  return typeof boardString === "string" &&
    boardString.length === radiusCells(BOARD_RADIUS).length &&
    [...boardString].every((value) => value === "." || digits.includes(value)) &&
    boardString.split("").some((value) => value !== ".");
}

function isValidSharedSolution(board, group, tiling) {
  return typeof tiling === "string" &&
    group.tilings.includes(tiling) &&
    sameHoleMask(board, tiling) &&
    isValidTilingSolution(board, tiling);
}

function readModeIndex(value) {
  const index = Number(value);

  return Number.isInteger(index) && state.tilingGroups[index] ? index : 0;
}

function normalizeRuleSetKey(ruleKey) {
  const key = String(ruleKey || "").toLowerCase();

  return RULESETS[key] ? key : DEFAULT_RULESET;
}

function encodeSolutionTiling(tiling, boardString, ruleKey, modeIndex) {
  if (typeof tiling !== "string" || tiling.length !== boardString.length) {
    return "";
  }

  return [...tiling].map((label, index) => {
    const raw = solutionLabelValue(label);

    if (raw === null) {
      return "";
    }

    return SOLUTION_CHARS[(raw + solutionOffset(boardString, ruleKey, modeIndex, index)) % SOLUTION_CHARS.length];
  }).join("");
}

function decodeSolutionTiling(encoded, boardString, ruleKey, modeIndex) {
  if (
    typeof encoded !== "string" ||
    encoded.length !== boardString.length ||
    [...encoded].some((char) => !SOLUTION_CHARS.includes(char))
  ) {
    return null;
  }

  return [...encoded].map((char, index) => {
    const encodedValue = SOLUTION_CHARS.indexOf(char);
    const raw = mod(encodedValue - solutionOffset(boardString, ruleKey, modeIndex, index), SOLUTION_CHARS.length);

    return raw === 4 ? "." : String(raw);
  }).join("");
}

function solutionLabelValue(label) {
  if (label === ".") {
    return 4;
  }

  if (/^[0-3]$/.test(label)) {
    return Number(label);
  }

  return null;
}

function solutionOffset(boardString, ruleKey, modeIndex, index) {
  const seed = checksumString(`${boardString}|${ruleKey}|${modeIndex}`);

  return (seed + index * 3 + modeIndex * 7) % SOLUTION_CHARS.length;
}

function checksumString(value) {
  return [...value].reduce((checksum, character, index) => (
    (checksum + character.charCodeAt(0) * (index + 17)) % 1000003
  ), 0);
}

function mod(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

function toggleInfoPanel(event) {
  event.stopPropagation();

  const isOpen = !elements.infoPanel.hidden;

  elements.infoPanel.hidden = isOpen;
  elements.infoButton.setAttribute("aria-expanded", String(!isOpen));
}

function closePanelsFromOutside(event) {
  if (
    !elements.infoPanel.hidden &&
    !elements.infoPanel.contains(event.target) &&
    !elements.infoButton.contains(event.target)
  ) {
    elements.infoPanel.hidden = true;
    elements.infoButton.setAttribute("aria-expanded", "false");
  }
}

function handleKeyDown(event) {
  if (event.key === "Backspace") {
    if (state.activeMoveIndex !== null) {
      event.preventDefault();
      deleteMove(state.activeMoveIndex);
      return;
    }

    if (state.selection.length > 0) {
      event.preventDefault();
      state.selection.pop();
      render();
      return;
    }
  }

  if (event.key === "Enter" && state.selection.length >= 4) {
    const result = validateSelection(state.selection);

    event.preventDefault();
    if (result.valid) {
      commitSelection(result);
    } else {
      rejectSelection();
    }
    return;
  }

  if (event.key.toLowerCase() === "m" && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    cycleRule();
  }
}

function cellLabel(cell) {
  const lockIndex = state.locked.get(cell.id);
  const position = cell.value === "." ? `Hole at ${cell.id}` : `${cell.value} at ${cell.id}`;

  if (lockIndex === undefined) {
    return `${position}. Select hex.`;
  }

  if (isDeleteAnchorCell(cell, lockIndex)) {
    return `${position}. Remove completed piece.`;
  }

  return `${position}. Completed piece ${state.moves[lockIndex]?.values || ""}.`;
}

function isRuleTargetCell(cell, moveIndex) {
  return state.moves[moveIndex]?.targetCellIds.includes(cell.id);
}

function isDeleteAnchorCell(cell, moveIndex) {
  return state.activeMoveIndex === moveIndex && cell.id === deleteAnchorCellId(moveIndex);
}

function deleteAnchorCellId(moveIndex) {
  const move = state.moves[moveIndex];

  if (!move) {
    return null;
  }

  return move.cells
    .map(getCellById)
    .filter(Boolean)
    .sort(compareCells)[0]?.id || null;
}

function readSelectionValues(selection) {
  return selection
    .map(getCellById)
    .filter(Boolean)
    .sort(compareCells)
    .map((cell) => cell.value)
    .join("");
}

function rebuildLockedMap() {
  state.locked.clear();
  state.moves.forEach((move, moveIndex) => {
    move.cells.forEach((id) => state.locked.set(id, moveIndex));
  });
}

function currentRuleSet() {
  return RULESETS[state.ruleSetKey] || RULESETS[DEFAULT_RULESET];
}

function activeCellCount() {
  return state.cells.filter((cell) => cell.value !== ".").length;
}

function getCellById(id) {
  return state.cells.find((cell) => cell.id === id);
}

function getCellFromListById(cells, id) {
  return cells.find((cell) => cell.id === id);
}

function isConnected(cells) {
  if (cells.length === 0) {
    return false;
  }

  const ids = new Set(cells.map((cell) => cell.id));
  const visited = new Set();
  const stack = [cells[0]];

  while (stack.length > 0) {
    const cell = stack.pop();

    if (!cell || visited.has(cell.id)) {
      continue;
    }

    visited.add(cell.id);
    neighborsOf(cell.coord)
      .map((coord) => getCellFromListById(cells, coordKey(coord)))
      .filter((neighbor) => neighbor && ids.has(neighbor.id))
      .forEach((neighbor) => stack.push(neighbor));
  }

  return visited.size === cells.length;
}

function radiusCells(radius) {
  const cells = [];

  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      const s = -q - r;

      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) <= radius) {
        cells.push([q, r]);
      }
    }
  }

  return cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

function neighborsOf([q, r]) {
  return NEIGHBORS.map(([dq, dr]) => [q + dq, r + dr]);
}

function axialToPixel([q, r]) {
  return {
    x: SVG_CENTER.x + HEX_SIZE * Math.sqrt(3) * (q + r / 2),
    y: SVG_CENTER.y + HEX_SIZE * 1.5 * r
  };
}

function hexPoints(x, y, radius) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = Math.PI / 180 * (60 * index - 30);

    return `${x + radius * Math.cos(angle)},${y + radius * Math.sin(angle)}`;
  }).join(" ");
}

function coordKey([q, r]) {
  return `${q},${r}`;
}

function compareCells(a, b) {
  return a.coord[1] - b.coord[1] || a.coord[0] - b.coord[0];
}

function isNonDecreasing(values) {
  return values.every((value, index) => (
    index === 0 || Number(value) >= Number(values[index - 1])
  ));
}

function isSumLast(values) {
  return values.length >= 2 &&
    sequenceSum(values.slice(0, values.length - 1)) === Number(values[values.length - 1]);
}

function hasValueEqualToSumOfOthers(values) {
  const total = sequenceSum(values);

  return values.some((value) => Number(value) * 2 === total);
}

function hasMiddleValuesBetweenEnds(values) {
  const first = Number(values[0]);
  const last = Number(values[values.length - 1]);
  const low = Math.min(first, last);
  const high = Math.max(first, last);

  return values.length >= 3 &&
    first !== last &&
    values.slice(1, values.length - 1).every((value) => (
      Number(value) > low && Number(value) < high
    ));
}

function exactMean(values) {
  const total = sequenceSum(values);

  return total % values.length === 0 ? total / values.length : null;
}

function hasExactMeanValue(values) {
  const mean = exactMean(values);

  return mean !== null && values.some((value) => Number(value) === mean);
}

function randomItem(items) {
  return items[randomIndex(items)];
}

function randomIndex(items) {
  return Math.floor(Math.random() * items.length);
}
