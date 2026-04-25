const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

// ── Identity ──────────────────────────────────────────────────────────────────
const USER_ID = "TAMILSINDHU_31102005";
const EMAIL_ID = "ts5363@srmist.edu.in";
const COLLEGE_ROLL = "RA2311003020545";

// ── Validation ────────────────────────────────────────────────────────────────
const VALID_EDGE = /^[A-Z]->[A-Z]$/;

function classifyEntry(raw) {
  const entry = raw.trim();
  if (!entry) return { valid: false, entry };
  if (!VALID_EDGE.test(entry)) return { valid: false, entry };
  const [parent, child] = entry.split("->");
  if (parent === child) return { valid: false, entry }; // self-loop
  return { valid: true, entry, parent, child };
}

// ── Graph helpers ─────────────────────────────────────────────────────────────

/** Union-Find for grouping connected components */
class UF {
  constructor() { this.parent = {}; }
  find(x) {
    if (this.parent[x] === undefined) this.parent[x] = x;
    if (this.parent[x] !== x) this.parent[x] = this.find(this.parent[x]);
    return this.parent[x];
  }
  union(a, b) { this.parent[this.find(a)] = this.find(b); }
}

function hasCycleInGroup(nodes, adjList) {
  const visited = new Set();
  const stack = new Set();

  function dfs(node) {
    if (stack.has(node)) return true;
    if (visited.has(node)) return false;
    visited.add(node);
    stack.add(node);
    for (const child of (adjList[node] || [])) {
      if (dfs(child)) return true;
    }
    stack.delete(node);
    return false;
  }

  for (const n of nodes) {
    if (!visited.has(n) && dfs(n)) return true;
  }
  return false;
}

function buildTree(root, adjList) {
  const result = {};
  function recurse(node, obj) {
    obj[node] = {};
    for (const child of (adjList[node] || [])) {
      recurse(child, obj[node]);
    }
  }
  recurse(root, result);
  return result;
}

function calcDepth(node, adjList) {
  const children = adjList[node] || [];
  if (children.length === 0) return 1;
  return 1 + Math.max(...children.map(c => calcDepth(c, adjList)));
}

// ── Main handler ──────────────────────────────────────────────────────────────
app.post("/bfhl", (req, res) => {
  const data = req.body?.data;
  if (!Array.isArray(data)) {
    return res.status(400).json({ error: "data must be an array" });
  }

  const invalidEntries = [];
  const duplicateEdges = [];
  const seenEdges = new Set();
  const adjList = {};   // parent -> [children]  (diamond: first parent wins)
  const childSet = new Set(); // nodes that appear as a child
  const allNodes = new Set();
  const childParentMap = {}; // child -> first parent (diamond resolution)

  for (const raw of data) {
    const { valid, entry, parent, child } = classifyEntry(raw);
    if (!valid) { invalidEntries.push(entry); continue; }

    const edgeKey = `${parent}->${child}`;

    // Duplicate check
    if (seenEdges.has(edgeKey)) {
      if (!duplicateEdges.includes(edgeKey)) duplicateEdges.push(edgeKey);
      continue;
    }
    seenEdges.add(edgeKey);

    // Diamond: if child already has a parent, discard this edge silently
    if (childParentMap[child] !== undefined) continue;

    childParentMap[child] = parent;
    childSet.add(child);
    allNodes.add(parent);
    allNodes.add(child);

    if (!adjList[parent]) adjList[parent] = [];
    adjList[parent].push(child);
  }

  // ── Group connected components ─────────────────────────────────────────────
  const uf = new UF();
  for (const node of allNodes) uf.find(node); // register all
  for (const [parent, children] of Object.entries(adjList)) {
    for (const child of children) uf.union(parent, child);
  }

  const groups = {};
  for (const node of allNodes) {
    const rep = uf.find(node);
    if (!groups[rep]) groups[rep] = new Set();
    groups[rep].add(node);
  }

  // ── Build hierarchies ──────────────────────────────────────────────────────
  const hierarchies = [];
  let largestDepth = -1;
  let largestRoot = null;

  for (const groupSet of Object.values(groups)) {
    const nodes = [...groupSet].sort();

    // Find root(s): nodes that never appear as a child within this group
    const roots = nodes.filter(n => !childSet.has(n));

    const cyclic = hasCycleInGroup(nodes, adjList);

    if (cyclic) {
      // Pure cycle: no natural root → use lex smallest
      const root = roots.length > 0 ? roots.sort()[0] : nodes[0];
      hierarchies.push({ root, tree: {}, has_cycle: true });
    } else {
      // Non-cyclic tree(s) – each root is its own tree
      const treeRoots = roots.length > 0 ? roots.sort() : [nodes[0]];
      for (const root of treeRoots) {
        const tree = buildTree(root, adjList);
        const depth = calcDepth(root, adjList);
        hierarchies.push({ root, tree, depth });

        // Track largest
        if (
          depth > largestDepth ||
          (depth === largestDepth && root < largestRoot)
        ) {
          largestDepth = depth;
          largestRoot = root;
        }
      }
    }
  }

  // Sort hierarchies: non-cyclic first (by root), then cyclic
  hierarchies.sort((a, b) => {
    if (a.has_cycle && !b.has_cycle) return 1;
    if (!a.has_cycle && b.has_cycle) return -1;
    return a.root < b.root ? -1 : 1;
  });

  const totalTrees = hierarchies.filter(h => !h.has_cycle).length;
  const totalCycles = hierarchies.filter(h => h.has_cycle).length;

  return res.json({
    user_id: USER_ID,
    email_id: EMAIL_ID,
    college_roll_number: COLLEGE_ROLL,
    hierarchies,
    invalid_entries: invalidEntries,
    duplicate_edges: duplicateEdges,
    summary: {
      total_trees: totalTrees,
      total_cycles: totalCycles,
      largest_tree_root: largestRoot ?? "",
    },
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`BFHL API running on port ${PORT}`));
