/* ============================================================
   Smart Route Planner — app.js
   Algorithms: ACO, Nearest Neighbor, 2-Opt
   ============================================================ */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

const state = {
  startNode: null,           // { id, name }
  destinations: [],          // [{ id, name, distFromStart }]
  distMatrix: {},            // { "idA|idB": number } symmetric
  algorithm: 'aco',
  animating: false,
  nodePositions: {},         // { id: { x, y } }
  svgDims: { w: 0, h: 0 },
  stepDelay: 900,            // ms per step
};

let nextId = 1;
const getId = () => `n${nextId++}`;

// ─── DOM refs ─────────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);

const DOM = {
  startName:    $('startNodeName'),
  btnSetStart:  $('btnSetStart'),
  startHint:    $('startHint'),
  destName:     $('destName'),
  destDist:     $('destDist'),
  btnAddDest:   $('btnAddDest'),
  addHint:      $('addHint'),
  matrixSection:$('matrixSection'),
  matrixCont:   $('matrixContainer'),
  destListSec:  $('destListSection'),
  destList:     $('destList'),
  algoTabs:     $('algoTabs'),
  algoDesc:     $('algoDesc'),
  btnSolve:     $('btnSolve'),
  btnReset:     $('btnReset'),
  speedSlider:  $('speedSlider'),
  canvasStatus: $('canvasStatus'),
  svgWrapper:   $('svgWrapper'),
  svg:          $('routeSvg'),
  edgesLayer:   $('edgesLayer'),
  animLayer:    $('animLayer'),
  nodesLayer:   $('nodesLayer'),
  labelsLayer:  $('labelsLayer'),
  emptyState:   $('emptyState'),
  totalDist:    $('totalDist'),
  stepCount:    $('stepCount'),
  metricCost:   $('metricCost'),
  metricSteps:  $('metricSteps'),
  statusDot:    $('statusDot'),
  statusText:   $('statusText'),
  pathLog:      $('pathLog'),
  routeSummary: $('routeSummary'),
  routeSumCont: $('routeSummaryContent'),
  toast:        $('toast'),
};

// ─── Algorithm Descriptions ───────────────────────────────────────────────────

const ALGO_DESC = {
  aco:  '<strong>Ant Colony Optimization</strong> — Simulates ants depositing pheromones to find near-optimal paths through probabilistic exploration.',
  nn:   '<strong>Nearest Neighbor</strong> — Greedy heuristic that always travels to the closest unvisited city. Fast and intuitive.',
  '2opt': '<strong>2-Opt Improvement</strong> — Starts with Nearest Neighbor then iteratively swaps edge pairs to eliminate route crossings.',
};

// ─── Utilities ────────────────────────────────────────────────────────────────

function toast(msg, type = '') {
  DOM.toast.textContent = msg;
  DOM.toast.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(DOM.toast._timer);
  DOM.toast._timer = setTimeout(() => {
    DOM.toast.className = 'toast';
  }, 2800);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function getSpeedDelay() {
  const v = parseInt(DOM.speedSlider.value); // 1–5
  return [1400, 950, 620, 380, 200][v - 1];
}

function setStatus(text, type = '') {
  DOM.statusText.textContent = text;
  DOM.statusDot.className = 'status-dot' + (type ? ' ' + type : '');
}

function updateMetric(el, value, unit) {
  el.textContent = value;
  el.classList.add('updating');
  setTimeout(() => el.classList.remove('updating'), 300);
}

// ─── Matrix distance helpers ──────────────────────────────────────────────────

function distKey(a, b) {
  return [a, b].sort().join('|');
}

function getDist(a, b) {
  if (a === b) return 0;
  const k = distKey(a, b);
  return state.distMatrix[k] ?? Infinity;
}

function setDist(a, b, v) {
  state.distMatrix[distKey(a, b)] = v;
}

// ─── All nodes (start + destinations) ────────────────────────────────────────

function allNodes() {
  const nodes = [];
  if (state.startNode) nodes.push(state.startNode);
  nodes.push(...state.destinations);
  return nodes;
}

// ─── Set Start Node ───────────────────────────────────────────────────────────

DOM.btnSetStart.addEventListener('click', () => {
  const name = DOM.startName.value.trim();
  if (!name) { toast('Enter a starting point name.', 'error'); return; }

  // Remove old start from matrix & distances
  if (state.startNode) {
    const oldId = state.startNode.id;
    Object.keys(state.distMatrix).forEach(k => {
      if (k.includes(oldId)) delete state.distMatrix[k];
    });
  }

  state.startNode = { id: getId(), name };
  DOM.startHint.textContent = `Start: ${name}`;
  DOM.startName.value = '';

  // Re-link destinations with default distance if not set
  state.destinations.forEach(d => {
    const k = distKey(state.startNode.id, d.id);
    if (!(k in state.distMatrix)) {
      state.distMatrix[k] = d.distFromStart;
    }
  });

  renderMatrix();
  renderGraph();
  toast(`Starting point set: ${name}`, 'success');
});

// ─── Add Destination ──────────────────────────────────────────────────────────

DOM.btnAddDest.addEventListener('click', addDestination);
DOM.destDist.addEventListener('keydown', e => { if (e.key === 'Enter') addDestination(); });
DOM.destName.addEventListener('keydown', e => { if (e.key === 'Enter') DOM.destDist.focus(); });

function addDestination() {
  const name = DOM.destName.value.trim();
  const dist = parseFloat(DOM.destDist.value);
  if (!name) { toast('Enter a destination name.', 'error'); return; }
  if (!state.startNode) { toast('Set a starting point first.', 'error'); return; }
  if (isNaN(dist) || dist <= 0) { toast('Enter a valid distance from start.', 'error'); return; }
  if (state.destinations.find(d => d.name.toLowerCase() === name.toLowerCase())) {
    toast('Destination already exists.', 'error'); return;
  }

  const dest = { id: getId(), name, distFromStart: dist };
  state.destinations.push(dest);

  // Set distance from start
  setDist(state.startNode.id, dest.id, dist);
  // Set distances between new dest and existing dests (default 0 = needs user input)

  DOM.destName.value = '';
  DOM.destDist.value = '';

  renderDestList();
  renderMatrix();
  renderGraph();
  DOM.addHint.textContent = `${state.destinations.length} destination(s) added.`;
  toast(`Added: ${name}`, 'success');
}

function removeDestination(id) {
  state.destinations = state.destinations.filter(d => d.id !== id);
  Object.keys(state.distMatrix).forEach(k => {
    if (k.includes(id)) delete state.distMatrix[k];
  });
  renderDestList();
  renderMatrix();
  renderGraph();
}

// ─── Render destination list ──────────────────────────────────────────────────

function renderDestList() {
  if (state.destinations.length === 0) {
    DOM.destListSec.style.display = 'none';
    return;
  }
  DOM.destListSec.style.display = '';
  DOM.destList.innerHTML = '';
  state.destinations.forEach(d => {
    const li = document.createElement('li');
    li.className = 'dest-list-item';
    li.innerHTML = `
      <span class="node-name">${escHtml(d.name)}</span>
      <span class="node-dist">${d.distFromStart} km from start</span>
      <button class="dest-remove" title="Remove" data-id="${d.id}">✕</button>
    `;
    li.querySelector('.dest-remove').addEventListener('click', () => removeDestination(d.id));
    DOM.destList.appendChild(li);
  });
}

function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Matrix rendering ─────────────────────────────────────────────────────────

function renderMatrix() {
  const nodes = allNodes();
  if (!state.startNode || state.destinations.length < 2) {
    DOM.matrixSection.style.display = 'none';
    return;
  }
  DOM.matrixSection.style.display = '';

  const table = document.createElement('table');
  table.className = 'matrix-table';

  // Header row
  const thead = document.createElement('thead');
  const hrow = document.createElement('tr');
  hrow.appendChild(document.createElement('th')); // empty corner
  nodes.forEach(n => {
    const th = document.createElement('th');
    th.textContent = n.name.substring(0, 8);
    hrow.appendChild(th);
  });
  thead.appendChild(hrow);
  table.appendChild(thead);

  // Body
  const tbody = document.createElement('tbody');
  nodes.forEach((rowN, ri) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = rowN.name.substring(0, 8);
    tr.appendChild(th);

    nodes.forEach((colN, ci) => {
      const td = document.createElement('td');
      if (ri === ci) {
        td.className = 'diagonal';
        td.textContent = '—';
      } else if (ci < ri) {
        // Mirror: just show value (read-only)
        const k = distKey(rowN.id, colN.id);
        td.textContent = state.distMatrix[k] ?? '?';
        td.style.color = 'var(--ink-xlight)';
      } else {
        // Editable
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'matrix-input';
        inp.min = 1;
        inp.max = 9999;
        const k = distKey(rowN.id, colN.id);
        inp.value = state.distMatrix[k] ?? '';
        inp.placeholder = '?';
        inp.addEventListener('change', () => {
          const v = parseFloat(inp.value);
          if (!isNaN(v) && v > 0) {
            setDist(rowN.id, colN.id, v);
            renderGraph(); // refresh edge weights on graph
            renderMatrix(); // refresh mirror cells
          }
        });
        td.appendChild(inp);
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  DOM.matrixCont.innerHTML = '';
  DOM.matrixCont.appendChild(table);
}

// ─── Graph layout ─────────────────────────────────────────────────────────────

function computeLayout() {
  const nodes = allNodes();
  if (nodes.length === 0) return;

  const wrapper = DOM.svgWrapper;
  const W = wrapper.clientWidth || 600;
  const H = wrapper.clientHeight || 400;
  state.svgDims = { w: W, h: H };

  DOM.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  DOM.svg.setAttribute('width', W);
  DOM.svg.setAttribute('height', H);

  const cx = W / 2, cy = H / 2;
  const n = nodes.length;

  if (n === 1) {
    state.nodePositions[nodes[0].id] = { x: cx, y: cy };
    return;
  }

  // Margin so nodes don't clip
  const rx = Math.min(cx - 52, (W - 104) / 2);
  const ry = Math.min(cy - 52, (H - 104) / 2);

  nodes.forEach((node, i) => {
    // Offset start angle so start node sits at top
    const angle = (2 * Math.PI * i / n) - Math.PI / 2;
    state.nodePositions[node.id] = {
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle)),
    };
  });
}

// ─── SVG helpers ─────────────────────────────────────────────────────────────

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function clearLayer(layer) { while (layer.firstChild) layer.removeChild(layer.firstChild); }

// ─── Render Graph ─────────────────────────────────────────────────────────────

function renderGraph() {
  const nodes = allNodes();
  DOM.emptyState.classList.toggle('hidden', nodes.length > 0);

  if (nodes.length === 0) {
    clearLayer(DOM.edgesLayer);
    clearLayer(DOM.nodesLayer);
    clearLayer(DOM.labelsLayer);
    clearLayer(DOM.animLayer);
    DOM.canvasStatus.textContent = 'Add nodes to begin';
    return;
  }

  computeLayout();
  clearLayer(DOM.edgesLayer);
  clearLayer(DOM.nodesLayer);
  clearLayer(DOM.labelsLayer);
  clearLayer(DOM.animLayer);

  // Draw edges (all pairs)
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const pa = state.nodePositions[a.id], pb = state.nodePositions[b.id];
      const d = getDist(a.id, b.id);

      const line = svgEl('line', {
        x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y,
        class: 'edge-line',
        'data-a': a.id, 'data-b': b.id,
      });
      DOM.edgesLayer.appendChild(line);

      // Edge weight label
      if (d !== Infinity) {
        const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
        const bg = svgEl('rect', {
          x: mx - 14, y: my - 9, width: 28, height: 14,
          rx: 3, fill: 'white', opacity: 0.85,
        });
        const txt = svgEl('text', {
          x: mx, y: my + 1,
          class: 'edge-label',
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
          'data-edge': `${a.id}|${b.id}`,
        });
        txt.textContent = d;
        DOM.labelsLayer.appendChild(bg);
        DOM.labelsLayer.appendChild(txt);
      }
    }
  }

  // Draw nodes
  nodes.forEach((node, idx) => {
    const pos = state.nodePositions[node.id];
    const isStart = node.id === state.startNode?.id;
    const cls = isStart ? 'node-start-circle' : 'node-dest-circle';
    const r = isStart ? 16 : 12;

    // Node circle with shadow
    const circle = svgEl('circle', {
      cx: pos.x, cy: pos.y, r,
      class: `node-circle ${cls} node-appearing`,
      'data-id': node.id,
      filter: 'url(#nodeShadow)',
    });
    // Stagger each node's entrance
    circle.style.animationDelay = `${idx * 60}ms`;
    DOM.nodesLayer.appendChild(circle);

    // Inner white dot for start
    if (isStart) {
      const dot = svgEl('circle', {
        cx: pos.x, cy: pos.y, r: 5,
        fill: 'white', opacity: 0.8,
        'pointer-events': 'none',
      });
      DOM.nodesLayer.appendChild(dot);
    }

    // Label below/above node
    const above = pos.y > state.svgDims.h / 2;
    const labelY = above ? pos.y - r - 6 : pos.y + r + 14;

    const lbl = svgEl('text', {
      x: pos.x, y: labelY,
      class: 'node-label',
      'text-anchor': 'middle',
      'data-label': node.id,
    });
    lbl.textContent = node.name;
    DOM.labelsLayer.appendChild(lbl);
  });

  DOM.canvasStatus.textContent = `${nodes.length} node${nodes.length !== 1 ? 's' : ''} · ${state.destinations.length} destination${state.destinations.length !== 1 ? 's' : ''}`;
}

// ─── Algorithm Tabs ───────────────────────────────────────────────────────────

DOM.algoTabs.querySelectorAll('.algo-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    DOM.algoTabs.querySelectorAll('.algo-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.algorithm = btn.dataset.algo;
    DOM.algoDesc.innerHTML = ALGO_DESC[state.algorithm];
  });
});

// ─── Solve ────────────────────────────────────────────────────────────────────

DOM.btnSolve.addEventListener('click', async () => {
  if (state.animating) return;
  if (!state.startNode) { toast('Set a starting point first.', 'error'); return; }
  if (state.destinations.length < 2) { toast('Add at least 2 destinations.', 'error'); return; }

  // Validate distances
  const nodes = allNodes();
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (getDist(nodes[i].id, nodes[j].id) === Infinity) {
        toast(`Missing distance: ${nodes[i].name} ↔ ${nodes[j].name}`, 'error');
        return;
      }
    }
  }

  state.animating = true;
  DOM.btnSolve.disabled = true;
  setStatus('Running…', 'running');
  resetVisuals();
  clearPathLog();
  DOM.routeSummary.style.display = 'none';
  DOM.metricCost.classList.add('active');
  DOM.metricSteps.classList.add('active');
  updateMetric(DOM.totalDist, 0, 'km');
  updateMetric(DOM.stepCount, 0, '');

  try {
    let tour;
    switch (state.algorithm) {
      case 'aco': tour = await solveACO(nodes); break;
      case 'nn':  tour = solveNN(nodes); break;
      case '2opt':tour = solve2Opt(nodes); break;
    }

    await animateTour(tour);

    const totalCost = tourCost(tour);
    updateMetric(DOM.totalDist, totalCost.toFixed(1), 'km');
    updateMetric(DOM.stepCount, tour.length - 1, '');
    setStatus('Route optimised ✓', 'done');

    // Show summary
    DOM.routeSummary.style.display = '';
    DOM.routeSumCont.innerHTML = `
      <div class="route-seq">${tour.map(n => n.name).join(' → ')}</div>
      <div class="total-line">Total: ${totalCost.toFixed(1)} km</div>
    `;

    addLogEntry(`Route complete`, 'final');
    DOM.canvasStatus.textContent = `Optimal route found · ${totalCost.toFixed(1)} km`;
    toast(`Route solved: ${totalCost.toFixed(1)} km`, 'success');

  } catch (e) {
    console.error(e);
    setStatus('Error occurred', 'error');
    toast('Something went wrong. Check distances.', 'error');
  }

  state.animating = false;
  DOM.btnSolve.disabled = false;
});

// ─── Reset ────────────────────────────────────────────────────────────────────

DOM.btnReset.addEventListener('click', () => {
  if (state.animating) return;
  state.startNode = null;
  state.destinations = [];
  state.distMatrix = {};
  state.nodePositions = {};

  DOM.startHint.textContent = 'No starting point set yet.';
  DOM.addHint.textContent = 'Add at least 2 destinations.';

  renderDestList();
  renderMatrix();
  renderGraph();
  resetVisuals();
  clearPathLog();
  DOM.routeSummary.style.display = 'none';
  DOM.totalDist.textContent = '—';
  DOM.stepCount.textContent = '—';
  DOM.metricCost.classList.remove('active');
  DOM.metricSteps.classList.remove('active');
  setStatus('Ready to solve', '');
  DOM.canvasStatus.textContent = 'Add nodes to begin';
  toast('Reset complete');
  nextId = 1;
});

// ─── Visual helpers ───────────────────────────────────────────────────────────

function resetVisuals() {
  clearLayer(DOM.animLayer);
  // Restore all nodes & edges to default style
  DOM.nodesLayer.querySelectorAll('.node-circle').forEach(c => {
    const id = c.dataset.id;
    const isStart = id === state.startNode?.id;
    c.setAttribute('class', `node-circle ${isStart ? 'node-start-circle' : 'node-dest-circle'}`);
    c.setAttribute('r', isStart ? 16 : 12);
  });
  DOM.edgesLayer.querySelectorAll('.edge-line').forEach(l => {
    l.setAttribute('class', 'edge-line');
    l.removeAttribute('marker-end');
    l.removeAttribute('stroke');
    l.removeAttribute('stroke-width');
  });
}

function clearPathLog() {
  DOM.pathLog.innerHTML = '<div class="log-empty">No route computed yet.</div>';
}

function addLogEntry(text, type = 'step') {
  const empty = DOM.pathLog.querySelector('.log-empty');
  if (empty) empty.remove();
  const div = document.createElement('div');
  div.className = `log-entry ${type}`;
  div.innerHTML = text;
  DOM.pathLog.appendChild(div);
  DOM.pathLog.scrollTop = DOM.pathLog.scrollHeight;
}

// ─── Animate Tour ─────────────────────────────────────────────────────────────

async function animateTour(tour) {
  const delay = getSpeedDelay();
  let cumDist = 0;

  for (let i = 0; i < tour.length - 1; i++) {
    const from = tour[i], to = tour[i + 1];
    const pFrom = state.nodePositions[from.id];
    const pTo   = state.nodePositions[to.id];
    const d = getDist(from.id, to.id);
    cumDist += d;

    // 1. Highlight "from" node as active
    setNodeState(from.id, 'active');
    addPulseRing(from.id);

    DOM.canvasStatus.textContent = `Visiting: ${from.name} → ${to.name}`;

    await sleep(delay * 0.25);

    // 2. Animate edge
    await animateEdge(pFrom, pTo, delay * 0.65);

    // 3. Mark "from" as visited, set "to" as active
    setNodeState(from.id, 'visited');
    setNodeState(to.id, 'active');
    addPulseRing(to.id);

    // 4. Update cost counter
    updateMetric(DOM.totalDist, cumDist.toFixed(1), 'km');
    updateMetric(DOM.stepCount, i + 1, '');

    // 5. Log step
    addLogEntry(
      `<span class="log-arrow">→</span> ${from.name} <span class="log-arrow">→</span> ${to.name} <span class="log-dist">${d} km</span>`,
      'step'
    );

    // Mark edge as visited
    markEdgeVisited(from.id, to.id);

    await sleep(delay * 0.1);
  }

  // Mark last node as visited
  if (tour.length > 0) {
    setNodeState(tour[tour.length - 1].id, 'visited');
  }
}

function setNodeState(nodeId, stateStr) {
  const circle = DOM.nodesLayer.querySelector(`[data-id="${nodeId}"]`);
  if (!circle) return;
  const isStart = nodeId === state.startNode?.id;
  const classes = {
    active:  'node-active-circle',
    visited: 'node-visited-circle',
    default: isStart ? 'node-start-circle' : 'node-dest-circle',
  };
  circle.setAttribute('class', `node-circle ${classes[stateStr] || classes.default}`);
  circle.setAttribute('r', stateStr === 'active' ? (isStart ? 18 : 14) : (isStart ? 16 : 12));
}

function addPulseRing(nodeId) {
  const pos = state.nodePositions[nodeId];
  if (!pos) return;
  const ring = svgEl('circle', {
    cx: pos.x, cy: pos.y, r: 16,
    class: 'visit-ring',
  });
  DOM.animLayer.appendChild(ring);
  ring.addEventListener('animationend', () => ring.remove());
}

function markEdgeVisited(aId, bId) {
  const edge = DOM.edgesLayer.querySelector(`[data-a="${aId}"][data-b="${bId}"], [data-a="${bId}"][data-b="${aId}"]`);
  if (edge) {
    edge.setAttribute('class', 'edge-line visited-edge');
    edge.setAttribute('marker-end', 'url(#arrowhead-grey)');
  }
}

async function animateEdge(pFrom, pTo, duration) {
  const dx = pTo.x - pFrom.x, dy = pTo.y - pFrom.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;

  // Shorten line to not overlap node circles
  const shrink = 18;
  const ratio = shrink / length;
  const x1 = pFrom.x + dx * ratio, y1 = pFrom.y + dy * ratio;
  const x2 = pTo.x   - dx * ratio, y2 = pTo.y   - dy * ratio;
  const shortLen = Math.hypot(x2 - x1, y2 - y1);

  // Use a polyline-style approach: animate with JS requestAnimationFrame
  // to avoid SVG CSS-variable stroke-dashoffset cross-browser issues
  const line = svgEl('line', {
    x1, y1, x2, y2,
    class: 'anim-line',
    'marker-end': 'url(#arrowhead)',
    'stroke-dasharray': shortLen,
    'stroke-dashoffset': shortLen,
  });
  DOM.animLayer.appendChild(line);

  // rAF-based draw animation
  await new Promise(resolve => {
    const start = performance.now();
    function frame(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      line.setAttribute('stroke-dashoffset', shortLen * (1 - eased));
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        line.setAttribute('stroke-dashoffset', 0);
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });

  await sleep(60);
  // Fade out the animated line (the permanent visited edge takes over)
  line.style.transition = 'opacity 0.3s';
  line.style.opacity = '0';
  setTimeout(() => { if (line.parentNode) line.remove(); }, 380);
}

// ─── Tour Cost ────────────────────────────────────────────────────────────────

function tourCost(tour) {
  let c = 0;
  for (let i = 0; i < tour.length - 1; i++) c += getDist(tour[i].id, tour[i+1].id);
  return c;
}

// ─── ALGORITHM 1: Nearest Neighbor ───────────────────────────────────────────

function solveNN(nodes) {
  // Start from startNode, visit all destinations, return to start
  const start = state.startNode;
  const unvisited = new Set(state.destinations.map(d => d.id));
  const tour = [start];
  let current = start;

  while (unvisited.size > 0) {
    let best = null, bestD = Infinity;
    for (const id of unvisited) {
      const d = getDist(current.id, id);
      if (d < bestD) { bestD = d; best = id; }
    }
    const nextNode = nodes.find(n => n.id === best);
    tour.push(nextNode);
    unvisited.delete(best);
    current = nextNode;
  }

  tour.push(start); // return to start
  return tour;
}

// ─── ALGORITHM 2: 2-Opt ───────────────────────────────────────────────────────

function solve2Opt(nodes) {
  // Get initial tour from NN, then improve
  const init = solveNN(nodes);
  // Work with destination indices only (exclude start/end)
  let route = init.slice(1, -1).map(n => n.id);

  let improved = true;
  let iterations = 0;
  const maxIter = 200;

  while (improved && iterations < maxIter) {
    improved = false;
    for (let i = 0; i < route.length - 1; i++) {
      for (let j = i + 2; j < route.length; j++) {
        const a = state.startNode.id;
        const ni = route[i], nj = route[j];
        const ni1 = i === 0 ? a : route[i - 1];
        const nj1 = j === route.length - 1 ? a : route[j + 1];

        const before = getDist(ni1, ni) + getDist(nj, nj1);
        const after  = getDist(ni1, nj) + getDist(ni, nj1);

        if (after < before - 0.001) {
          // Reverse segment [i..j]
          route = [
            ...route.slice(0, i),
            ...route.slice(i, j + 1).reverse(),
            ...route.slice(j + 1),
          ];
          improved = true;
        }
      }
    }
    iterations++;
  }

  const start = state.startNode;
  const tour = [start, ...route.map(id => nodes.find(n => n.id === id)), start];
  return tour;
}

// ─── ALGORITHM 3: ACO (Ant Colony Optimization) ──────────────────────────────

async function solveACO(nodes) {
  const ids = nodes.map(n => n.id);
  const n = ids.length;
  const startId = state.startNode.id;
  const destIds = state.destinations.map(d => d.id);

  // Parameters
  const NUM_ANTS       = Math.max(10, n * 3);
  const ITERATIONS     = Math.max(30, n * 8);
  const ALPHA          = 1.0;   // pheromone weight
  const BETA           = 3.0;   // heuristic (1/dist) weight
  const RHO            = 0.15;  // evaporation rate
  const Q              = 100;   // pheromone deposit constant

  // Init pheromones
  const phero = {};
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      phero[distKey(ids[i], ids[j])] = 1.0;
    }
  }

  const getPh = (a, b) => phero[distKey(a, b)] ?? 1.0;

  let bestTour = null;
  let bestCost = Infinity;

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const antTours = [];

    for (let ant = 0; ant < NUM_ANTS; ant++) {
      // Each ant starts at startNode, visits all destIds
      const unvisited = new Set(destIds);
      const tour = [startId];
      let current = startId;

      while (unvisited.size > 0) {
        const candidates = [...unvisited];
        // Compute probability for each candidate
        const weights = candidates.map(cId => {
          const d = getDist(current, cId);
          if (d === 0 || d === Infinity) return 0;
          return Math.pow(getPh(current, cId), ALPHA) * Math.pow(1 / d, BETA);
        });

        const total = weights.reduce((s, w) => s + w, 0);
        let next;
        if (total === 0) {
          next = candidates[Math.floor(Math.random() * candidates.length)];
        } else {
          let r = Math.random() * total;
          next = candidates[candidates.length - 1]; // fallback
          for (let k = 0; k < candidates.length; k++) {
            r -= weights[k];
            if (r <= 0) { next = candidates[k]; break; }
          }
        }

        tour.push(next);
        unvisited.delete(next);
        current = next;
      }

      tour.push(startId); // return to start
      const tourNodes = tour.map(id => nodes.find(n => n.id === id));
      const cost = tourCost(tourNodes);
      antTours.push({ tour: tourNodes, cost });

      if (cost < bestCost) { bestCost = cost; bestTour = tourNodes; }
    }

    // Pheromone evaporation
    Object.keys(phero).forEach(k => { phero[k] *= (1 - RHO); if (phero[k] < 0.001) phero[k] = 0.001; });

    // Deposit pheromones (top 30% of ants)
    antTours.sort((a, b) => a.cost - b.cost);
    const topAnts = antTours.slice(0, Math.max(1, Math.floor(NUM_ANTS * 0.3)));
    topAnts.forEach(({ tour, cost }) => {
      const deposit = Q / cost;
      for (let i = 0; i < tour.length - 1; i++) {
        const k = distKey(tour[i].id, tour[i + 1].id);
        phero[k] = (phero[k] || 1) + deposit;
      }
    });

    // Elitist: extra deposit for global best
    if (bestTour) {
      for (let i = 0; i < bestTour.length - 1; i++) {
        const k = distKey(bestTour[i].id, bestTour[i+1].id);
        phero[k] = (phero[k] || 1) + (Q * 2) / bestCost;
      }
    }

    // Yield control every few iterations to avoid blocking
    if (iter % 5 === 0) await sleep(0);
  }

  return bestTour;
}

// ─── Window resize ────────────────────────────────────────────────────────────

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (allNodes().length > 0) renderGraph();
  }, 200);
});

// ─── Speed slider live feedback ───────────────────────────────────────────────

DOM.speedSlider.addEventListener('input', () => {
  const labels = ['Very Slow', 'Slow', 'Normal', 'Fast', 'Very Fast'];
  const v = parseInt(DOM.speedSlider.value);
  DOM.canvasStatus.textContent = `Animation speed: ${labels[v - 1]}`;
});

// ─── Initial render ───────────────────────────────────────────────────────────

renderGraph();

// ─── Demo preload (optional: comment out to start blank) ─────────────────────
// Uncomment the block below to auto-populate a sample problem on load:

/*
(function loadDemo() {
  DOM.startName.value = 'Home';
  DOM.btnSetStart.click();
  const demoNodes = [
    { name: 'Office', dist: 10 },
    { name: 'Market', dist: 7  },
    { name: 'Park',   dist: 15 },
    { name: 'Cafe',   dist: 5  },
  ];
  demoNodes.forEach(({ name, dist }) => {
    DOM.destName.value = name;
    DOM.destDist.value = dist;
    DOM.btnAddDest.click();
  });
  // Fill in inter-city distances
  const dests = state.destinations;
  const pairs = [
    [0,1,8], [0,2,12], [0,3,6],
    [1,2,9], [1,3,11],
    [2,3,14],
  ];
  pairs.forEach(([i,j,d]) => setDist(dests[i].id, dests[j].id, d));
  renderMatrix();
  renderGraph();
})();
*/
