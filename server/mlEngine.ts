import { parse } from 'csv-parse/sync';
import type {
  ColumnProfile,
  FeatureDriftMetric,
  FeatureImportanceItem,
  FeatureSchemaItem,
  HistogramBin,
  ModelMetrics,
  ProblemType,
} from '../src/types/mlops';

// Deterministic PRNG for reproducible splits & ensembles
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleIndices(n: number, rng: () => number): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface ParsedDataset {
  headers: string[];
  rows: Record<string, string>[];
  columns: ColumnProfile[];
  duplicateCount: number;
  missingTotal: number;
  suggestedTarget: string;
  suggestedProblemType: ProblemType;
  previewRows: Record<string, string | number | null>[];
}

function isMissing(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  return s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'nan' || s.toLowerCase() === 'na' || s === '?';
}

function parseNum(val: unknown): number | null {
  if (isMissing(val)) return null;
  const n = Number(String(val).trim());
  return Number.isFinite(n) ? n : null;
}

function computeHistogramNumerical(values: number[], numBins = 8): HistogramBin[] {
  if (values.length === 0) return [];
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === max) {
    return [{ label: `${min.toFixed(2)}`, count: values.length, proportion: 1, min, max }];
  }
  const width = (max - min) / numBins;
  const counts = new Array(numBins).fill(0);
  for (const v of values) {
    let idx = Math.floor((v - min) / width);
    if (idx >= numBins) idx = numBins - 1;
    if (idx < 0) idx = 0;
    counts[idx]++;
  }
  return counts.map((count, i) => {
    const bMin = min + i * width;
    const bMax = min + (i + 1) * width;
    return {
      label: `${bMin.toFixed(1)}–${bMax.toFixed(1)}`,
      count,
      proportion: count / values.length,
      min: bMin,
      max: bMax,
    };
  });
}

export function parseAndProfileCsv(csvText: string): ParsedDataset {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('CSV file is empty.');
  }
  const records = parse(cleaned, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  if (!records || records.length < 10) {
    throw new Error('Dataset must contain at least 10 rows for valid train/test splitting and cross-validation.');
  }

  const headers = Object.keys(records[0]).filter((h) => h.trim().length > 0);
  if (headers.length < 2) {
    throw new Error('Dataset must contain at least 2 columns (features and a target column).');
  }

  // Detect duplicate rows
  const seen = new Set<string>();
  let duplicateCount = 0;
  for (const row of records) {
    const key = headers.map((h) => String(row[h] ?? '')).join('\u0001');
    if (seen.has(key)) duplicateCount++;
    else seen.add(key);
  }

  let missingTotal = 0;
  const columns: ColumnProfile[] = headers.map((col) => {
    let missingCount = 0;
    const nonEmptyStrings: string[] = [];
    const parsedNumbers: number[] = [];

    for (const row of records) {
      const raw = row[col];
      if (isMissing(raw)) {
        missingCount++;
      } else {
        const s = String(raw).trim();
        nonEmptyStrings.push(s);
        const n = parseNum(s);
        if (n !== null) parsedNumbers.push(n);
      }
    }
    missingTotal += missingCount;

    const uniqueSet = new Set(nonEmptyStrings);
    const numericRatio = nonEmptyStrings.length > 0 ? parsedNumbers.length / nonEmptyStrings.length : 0;
    const inferredType: 'numerical' | 'categorical' =
      numericRatio >= 0.85 && parsedNumbers.length > 0 ? 'numerical' : 'categorical';

    if (inferredType === 'numerical') {
      const n = parsedNumbers.length;
      const mean = parsedNumbers.reduce((a, b) => a + b, 0) / n;
      const variance = parsedNumbers.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
      const std = Math.sqrt(variance);
      const sorted = [...parsedNumbers].sort((a, b) => a - b);
      const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
      return {
        name: col,
        inferredType,
        missingCount,
        missingPct: Number(((missingCount / records.length) * 100).toFixed(2)),
        uniqueCount: uniqueSet.size,
        mean: Number(mean.toFixed(4)),
        std: Number(std.toFixed(4)),
        min: Number(sorted[0].toFixed(4)),
        max: Number(sorted[n - 1].toFixed(4)),
        median: Number(median.toFixed(4)),
        histogram: computeHistogramNumerical(parsedNumbers),
      };
    } else {
      const freq = new Map<string, number>();
      for (const s of nonEmptyStrings) {
        freq.set(s, (freq.get(s) || 0) + 1);
      }
      const sortedFreq = [...freq.entries()].sort((a, b) => b[1] - a[1]);
      const topValues = sortedFreq.slice(0, 8).map(([value, count]) => ({ value, count }));
      const total = nonEmptyStrings.length || 1;
      const histogram: HistogramBin[] = sortedFreq.slice(0, 8).map(([label, count]) => ({
        label,
        count,
        proportion: count / total,
      }));
      return {
        name: col,
        inferredType,
        missingCount,
        missingPct: Number(((missingCount / records.length) * 100).toFixed(2)),
        uniqueCount: uniqueSet.size,
        topValues,
        histogram,
      };
    }
  });

  // Suggest target column
  const targetKeywords = ['target', 'label', 'churn', 'outcome', 'class', 'y', 'price', 'salary', 'default', 'fraud', 'survived'];
  let suggestedTarget = headers[headers.length - 1];
  for (const h of headers) {
    if (targetKeywords.some((kw) => h.toLowerCase() === kw || h.toLowerCase().endsWith(`_${kw}`))) {
      suggestedTarget = h;
      break;
    }
  }

  const targetProfile = columns.find((c) => c.name === suggestedTarget)!;
  const suggestedProblemType: ProblemType =
    targetProfile.inferredType === 'categorical' || targetProfile.uniqueCount <= 10
      ? 'classification'
      : 'regression';

  const previewRows = records.slice(0, 25).map((r) => {
    const out: Record<string, string | number | null> = {};
    for (const col of columns) {
      const v = r[col.name];
      if (isMissing(v)) {
        out[col.name] = null;
      } else if (col.inferredType === 'numerical') {
        const n = parseNum(v);
        out[col.name] = n !== null ? n : String(v);
      } else {
        out[col.name] = String(v);
      }
    }
    return out;
  });

  return {
    headers,
    rows: records,
    columns,
    duplicateCount,
    missingTotal,
    suggestedTarget,
    suggestedProblemType,
    previewRows,
  };
}

// ============================================================================
// PREPROCESSING PIPELINE (Leak-Free Fit/Transform)
// ============================================================================

export interface FittedPreprocessor {
  rawFeatures: {
    name: string;
    type: 'numerical' | 'categorical';
    median: number;
    mean: number;
    std: number;
    mode: string;
    categories: string[];
  }[];
  transformedFeatureNames: string[];
  inputSchema: FeatureSchemaItem[];
}

function fitPreprocessor(
  trainRows: Record<string, string>[],
  featureCols: ColumnProfile[]
): FittedPreprocessor {
  const rawFeatures: FittedPreprocessor['rawFeatures'] = [];
  const transformedFeatureNames: string[] = [];
  const inputSchema: FeatureSchemaItem[] = [];

  for (const col of featureCols) {
    if (col.inferredType === 'numerical') {
      const vals: number[] = [];
      for (const r of trainRows) {
        const n = parseNum(r[col.name]);
        if (n !== null) vals.push(n);
      }
      const sorted = [...vals].sort((a, b) => a - b);
      const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const imputed = vals.length ? vals : [0];
      const mean = imputed.reduce((a, b) => a + b, 0) / imputed.length;
      const variance = imputed.reduce((a, b) => a + (b - mean) ** 2, 0) / imputed.length;
      const std = Math.sqrt(variance) || 1;

      rawFeatures.push({
        name: col.name,
        type: 'numerical',
        median,
        mean,
        std,
        mode: '',
        categories: [],
      });
      transformedFeatureNames.push(col.name);
      inputSchema.push({
        name: col.name,
        type: 'numerical',
        required: true,
        defaultValue: Number(median.toFixed(2)),
        min: col.min,
        max: col.max,
        mean: col.mean,
      });
    } else {
      const freq = new Map<string, number>();
      for (const r of trainRows) {
        if (!isMissing(r[col.name])) {
          const s = String(r[col.name]).trim();
          freq.set(s, (freq.get(s) || 0) + 1);
        }
      }
      const sortedCats = [...freq.entries()].sort((a, b) => b[1] - a[1]);
      const mode = sortedCats[0]?.[0] ?? 'unknown';
      const categories = sortedCats.slice(0, 10).map(([c]) => c);

      rawFeatures.push({
        name: col.name,
        type: 'categorical',
        median: 0,
        mean: 0,
        std: 1,
        mode,
        categories,
      });
      for (const cat of categories) {
        transformedFeatureNames.push(`${col.name}=${cat}`);
      }
      inputSchema.push({
        name: col.name,
        type: 'categorical',
        required: true,
        defaultValue: mode,
        categories: categories.length ? categories : ['unknown'],
      });
    }
  }

  return { rawFeatures, transformedFeatureNames, inputSchema };
}

function transformRows(
  rows: Record<string, string | number>[],
  prep: FittedPreprocessor
): number[][] {
  return rows.map((row) => {
    const vec: number[] = [];
    for (const f of prep.rawFeatures) {
      if (f.type === 'numerical') {
        const n = parseNum(row[f.name]);
        const val = n !== null ? n : f.median;
        vec.push((val - f.mean) / (f.std || 1));
      } else {
        const raw = isMissing(row[f.name]) ? f.mode : String(row[f.name]).trim();
        for (const cat of f.categories) {
          vec.push(raw === cat ? 1 : 0);
        }
      }
    }
    return vec;
  });
}

// ============================================================================
// REAL ML MODELS (SERIALIZABLE ARTIFACTS)
// ============================================================================

interface TreeNode {
  leaf: boolean;
  value?: number; // regression prediction or binary class probability
  classProbs?: number[];
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

export interface SerializedModelArtifact {
  algorithm: string;
  problemType: ProblemType;
  targetColumn: string;
  classLabels?: string[];
  preprocessor: FittedPreprocessor;
  modelData:
    | { kind: 'linear_reg'; weights: number[]; bias: number }
    | { kind: 'logistic'; classWeights: number[][]; classBiases: number[] }
    | { kind: 'tree_cls'; tree: TreeNode; nClasses: number }
    | { kind: 'tree_reg'; tree: TreeNode }
    | { kind: 'rf_cls'; trees: TreeNode[]; nClasses: number }
    | { kind: 'rf_reg'; trees: TreeNode[] }
    | { kind: 'gb_cls'; initScores: number[]; learningRate: number; stages: TreeNode[][]; nClasses: number }
    | { kind: 'gb_reg'; initScore: number; learningRate: number; trees: TreeNode[] }
    | { kind: 'knn_cls'; X: number[][]; y: number[]; k: number; nClasses: number }
    | { kind: 'knn_reg'; X: number[][]; y: number[]; k: number };
}

function sigmoid(z: number): number {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(Math.min(30, v - max)));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

// --- Logistic Regression (OvR with L2) ---
function fitLogisticRegression(
  X: number[][],
  y: number[],
  nClasses: number,
  regLambda = 0.01,
  epochs = 220,
  lr = 0.15
) {
  const n = X.length;
  const d = X[0]?.length || 0;
  const classWeights: number[][] = [];
  const classBiases: number[] = [];

  for (let c = 0; c < nClasses; c++) {
    const w = new Array(d).fill(0);
    let b = 0;
    const yBin = y.map((label) => (label === c ? 1 : 0));

    for (let ep = 0; ep < epochs; ep++) {
      const gradW = new Array(d).fill(0);
      let gradB = 0;
      for (let i = 0; i < n; i++) {
        let z = b;
        const row = X[i];
        for (let j = 0; j < d; j++) z += w[j] * row[j];
        const pred = sigmoid(z);
        const err = pred - yBin[i];
        gradB += err;
        for (let j = 0; j < d; j++) gradW[j] += err * row[j];
      }
      const step = lr / Math.sqrt(1 + ep * 0.02);
      b -= step * (gradB / n);
      for (let j = 0; j < d; j++) {
        w[j] -= step * (gradW[j] / n + regLambda * w[j]);
      }
    }
    classWeights.push(w);
    classBiases.push(b);
  }

  return { classWeights, classBiases };
}

function predictLogistic(X: number[][], classWeights: number[][], classBiases: number[]): number[][] {
  const nClasses = classWeights.length;
  return X.map((row) => {
    const logits = classWeights.map((w, c) => {
      let z = classBiases[c];
      for (let j = 0; j < row.length; j++) z += w[j] * row[j];
      return z;
    });
    if (nClasses === 2) {
      const p1 = sigmoid(logits[1] - logits[0]);
      return [1 - p1, p1];
    }
    return softmax(logits);
  });
}

// --- Ridge Linear Regression (Gradient Descent with L2) ---
function fitRidgeRegression(X: number[][], y: number[], alpha = 0.01, epochs = 300, lr = 0.12) {
  const n = X.length;
  const d = X[0]?.length || 0;
  const yMean = y.reduce((a, b) => a + b, 0) / (n || 1);
  const yStd = Math.sqrt(y.reduce((a, b) => a + (b - yMean) ** 2, 0) / (n || 1)) || 1;
  const yNorm = y.map((v) => (v - yMean) / yStd);

  const w = new Array(d).fill(0);
  let b = 0;
  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let pred = b;
      const row = X[i];
      for (let j = 0; j < d; j++) pred += w[j] * row[j];
      const err = pred - yNorm[i];
      gradB += err;
      for (let j = 0; j < d; j++) gradW[j] += err * row[j];
    }
    const step = lr / Math.sqrt(1 + ep * 0.015);
    b -= step * (gradB / n);
    for (let j = 0; j < d; j++) {
      w[j] -= step * (gradW[j] / n + alpha * w[j]);
    }
  }
  // Unscale back to original y units
  const weights = w.map((wj) => wj * yStd);
  const bias = b * yStd + yMean;
  return { weights, bias };
}

// --- CART Decision Tree (Classification & Regression) ---
function buildTreeClassifier(
  X: number[][],
  y: number[],
  nClasses: number,
  maxDepth: number,
  minSamplesSplit: number,
  featureSubsetSize: number | null,
  rng: () => number,
  importances: number[]
): TreeNode {
  const d = X[0]?.length || 0;

  function gini(indices: number[]): number {
    if (indices.length === 0) return 0;
    const counts = new Array(nClasses).fill(0);
    for (const idx of indices) counts[y[idx]]++;
    let sumSq = 0;
    for (const c of counts) {
      const p = c / indices.length;
      sumSq += p * p;
    }
    return 1 - sumSq;
  }

  function makeLeaf(indices: number[]): TreeNode {
    const counts = new Array(nClasses).fill(0);
    for (const idx of indices) counts[y[idx]]++;
    const total = indices.length || 1;
    return { leaf: true, classProbs: counts.map((c) => c / total) };
  }

  function splitNode(indices: number[], depth: number): TreeNode {
    if (depth >= maxDepth || indices.length < minSamplesSplit) {
      return makeLeaf(indices);
    }
    const parentGini = gini(indices);
    if (parentGini < 1e-7) return makeLeaf(indices);

    let candidateFeatures = Array.from({ length: d }, (_, i) => i);
    if (featureSubsetSize && featureSubsetSize < d) {
      candidateFeatures = shuffleIndices(d, rng).slice(0, featureSubsetSize);
    }

    let bestGain = 0;
    let bestFeat = -1;
    let bestThresh = 0;
    let bestLeft: number[] = [];
    let bestRight: number[] = [];

    for (const f of candidateFeatures) {
      const vals = indices.map((i) => X[i][f]);
      const uniqueSorted = [...new Set(vals)].sort((a, b) => a - b);
      if (uniqueSorted.length <= 1) continue;

      // Sample up to 16 quantile thresholds for speed
      const step = Math.max(1, Math.floor(uniqueSorted.length / 16));
      for (let tIdx = 0; tIdx < uniqueSorted.length - 1; tIdx += step) {
        const thresh = (uniqueSorted[tIdx] + uniqueSorted[tIdx + 1]) / 2;
        const left: number[] = [];
        const right: number[] = [];
        for (const idx of indices) {
          if (X[idx][f] <= thresh) left.push(idx);
          else right.push(idx);
        }
        if (left.length === 0 || right.length === 0) continue;

        const weightedGini =
          (left.length / indices.length) * gini(left) +
          (right.length / indices.length) * gini(right);
        const gain = parentGini - weightedGini;
        if (gain > bestGain) {
          bestGain = gain;
          bestFeat = f;
          bestThresh = thresh;
          bestLeft = left;
          bestRight = right;
        }
      }
    }

    if (bestFeat === -1 || bestGain <= 1e-7) {
      return makeLeaf(indices);
    }

    importances[bestFeat] += bestGain * indices.length;
    return {
      leaf: false,
      featureIdx: bestFeat,
      threshold: bestThresh,
      left: splitNode(bestLeft, depth + 1),
      right: splitNode(bestRight, depth + 1),
    };
  }

  return splitNode(Array.from({ length: X.length }, (_, i) => i), 0);
}

function buildTreeRegressor(
  X: number[][],
  y: number[],
  maxDepth: number,
  minSamplesSplit: number,
  featureSubsetSize: number | null,
  rng: () => number,
  importances: number[]
): TreeNode {
  const d = X[0]?.length || 0;

  function mse(indices: number[]): { mean: number; err: number } {
    if (indices.length === 0) return { mean: 0, err: 0 };
    let sum = 0;
    for (const idx of indices) sum += y[idx];
    const mean = sum / indices.length;
    let err = 0;
    for (const idx of indices) {
      const diff = y[idx] - mean;
      err += diff * diff;
    }
    return { mean, err: err / indices.length };
  }

  function splitNode(indices: number[], depth: number): TreeNode {
    const parent = mse(indices);
    if (depth >= maxDepth || indices.length < minSamplesSplit || parent.err < 1e-9) {
      return { leaf: true, value: parent.mean };
    }

    let candidateFeatures = Array.from({ length: d }, (_, i) => i);
    if (featureSubsetSize && featureSubsetSize < d) {
      candidateFeatures = shuffleIndices(d, rng).slice(0, featureSubsetSize);
    }

    let bestGain = 0;
    let bestFeat = -1;
    let bestThresh = 0;
    let bestLeft: number[] = [];
    let bestRight: number[] = [];

    for (const f of candidateFeatures) {
      const vals = indices.map((i) => X[i][f]);
      const uniqueSorted = [...new Set(vals)].sort((a, b) => a - b);
      if (uniqueSorted.length <= 1) continue;

      const step = Math.max(1, Math.floor(uniqueSorted.length / 16));
      for (let tIdx = 0; tIdx < uniqueSorted.length - 1; tIdx += step) {
        const thresh = (uniqueSorted[tIdx] + uniqueSorted[tIdx + 1]) / 2;
        const left: number[] = [];
        const right: number[] = [];
        for (const idx of indices) {
          if (X[idx][f] <= thresh) left.push(idx);
          else right.push(idx);
        }
        if (left.length === 0 || right.length === 0) continue;

        const weightedErr =
          (left.length / indices.length) * mse(left).err +
          (right.length / indices.length) * mse(right).err;
        const gain = parent.err - weightedErr;
        if (gain > bestGain) {
          bestGain = gain;
          bestFeat = f;
          bestThresh = thresh;
          bestLeft = left;
          bestRight = right;
        }
      }
    }

    if (bestFeat === -1 || bestGain <= 1e-9) {
      return { leaf: true, value: parent.mean };
    }

    importances[bestFeat] += bestGain * indices.length;
    return {
      leaf: false,
      featureIdx: bestFeat,
      threshold: bestThresh,
      left: splitNode(bestLeft, depth + 1),
      right: splitNode(bestRight, depth + 1),
    };
  }

  return splitNode(Array.from({ length: X.length }, (_, i) => i), 0);
}

function predictTreeProbs(tree: TreeNode, row: number[]): number[] {
  let node = tree;
  while (!node.leaf && node.featureIdx !== undefined && node.threshold !== undefined) {
    node = row[node.featureIdx] <= node.threshold ? node.left! : node.right!;
  }
  return node.classProbs!;
}

function predictTreeValue(tree: TreeNode, row: number[]): number {
  let node = tree;
  while (!node.leaf && node.featureIdx !== undefined && node.threshold !== undefined) {
    node = row[node.featureIdx] <= node.threshold ? node.left! : node.right!;
  }
  return node.value ?? 0;
}

// --- Gradient Boosting ---
function fitGradientBoostingClassifier(
  X: number[][],
  y: number[],
  nClasses: number,
  nEstimators = 18,
  learningRate = 0.2,
  maxDepth = 3,
  rng: () => number,
  importances: number[]
) {
  const n = X.length;
  const initScores = new Array(nClasses).fill(0);
  const stages: TreeNode[][] = [];
  const fScores = Array.from({ length: n }, () => new Array(nClasses).fill(0));

  for (let m = 0; m < nEstimators; m++) {
    const probs = fScores.map((row) => softmax(row));
    const stageTrees: TreeNode[] = [];
    for (let c = 0; c < nClasses; c++) {
      const residuals = y.map((label, i) => (label === c ? 1 : 0) - probs[i][c]);
      const tree = buildTreeRegressor(X, residuals, maxDepth, 4, null, rng, importances);
      stageTrees.push(tree);
      for (let i = 0; i < n; i++) {
        fScores[i][c] += learningRate * predictTreeValue(tree, X[i]);
      }
    }
    stages.push(stageTrees);
  }
  return { initScores, learningRate, stages, nClasses };
}

function fitGradientBoostingRegressor(
  X: number[][],
  y: number[],
  nEstimators = 25,
  learningRate = 0.18,
  maxDepth = 3,
  rng: () => number,
  importances: number[]
) {
  const n = X.length;
  const initScore = y.reduce((a, b) => a + b, 0) / (n || 1);
  const preds = new Array(n).fill(initScore);
  const trees: TreeNode[] = [];

  for (let m = 0; m < nEstimators; m++) {
    const residuals = y.map((val, i) => val - preds[i]);
    const tree = buildTreeRegressor(X, residuals, maxDepth, 4, null, rng, importances);
    trees.push(tree);
    for (let i = 0; i < n; i++) {
      preds[i] += learningRate * predictTreeValue(tree, X[i]);
    }
  }
  return { initScore, learningRate, trees };
}

// ============================================================================
// CORE TRAINING, EVALUATION, AND INFERENCE API
// ============================================================================

export const ALGORITHM_CATALOG: Record<
  ProblemType,
  { id: string; label: string; description: string; defaultHyperparams: Record<string, string | number> }[]
> = {
  classification: [
    {
      id: 'logistic_regression',
      label: 'Logistic Regression',
      description: 'L2-regularized linear classifier with calibrated probabilities',
      defaultHyperparams: { regularization_C: 1.0, max_iter: 220, solver: 'gd-l2' },
    },
    {
      id: 'decision_tree',
      label: 'Decision Tree',
      description: 'CART classifier using Gini impurity splitting',
      defaultHyperparams: { max_depth: 6, min_samples_split: 5, criterion: 'gini' },
    },
    {
      id: 'random_forest',
      label: 'Random Forest',
      description: 'Bagged ensemble of 20 decorrelated decision trees',
      defaultHyperparams: { n_estimators: 20, max_depth: 7, max_features: 'sqrt' },
    },
    {
      id: 'gradient_boosting',
      label: 'Gradient Boosted Trees',
      description: 'Stagewise additive boosted decision trees',
      defaultHyperparams: { n_estimators: 18, learning_rate: 0.2, max_depth: 3 },
    },
    {
      id: 'knn',
      label: 'K-Nearest Neighbors',
      description: 'Distance-weighted instance classifier on scaled features',
      defaultHyperparams: { n_neighbors: 5, weights: 'distance', metric: 'euclidean' },
    },
  ],
  regression: [
    {
      id: 'ridge_regression',
      label: 'Ridge Regression',
      description: 'L2-regularized linear regression on standardized features',
      defaultHyperparams: { alpha: 0.01, max_iter: 300, fit_intercept: 1 },
    },
    {
      id: 'decision_tree_reg',
      label: 'Decision Tree Regressor',
      description: 'CART regressor minimizing variance / MSE',
      defaultHyperparams: { max_depth: 6, min_samples_split: 5, criterion: 'mse' },
    },
    {
      id: 'random_forest_reg',
      label: 'Random Forest Regressor',
      description: 'Bagged ensemble of 20 regression trees',
      defaultHyperparams: { n_estimators: 20, max_depth: 7, max_features: 'sqrt' },
    },
    {
      id: 'gradient_boosting_reg',
      label: 'Gradient Boosted Regressor',
      description: 'Additive boosted regression trees on residuals',
      defaultHyperparams: { n_estimators: 25, learning_rate: 0.18, max_depth: 3 },
    },
    {
      id: 'knn_reg',
      label: 'KNN Regressor',
      description: 'Distance-weighted nearest-neighbor regression',
      defaultHyperparams: { n_neighbors: 5, weights: 'distance', metric: 'euclidean' },
    },
  ],
};

function trainSingleModel(
  algorithmId: string,
  problemType: ProblemType,
  targetColumn: string,
  trainRows: Record<string, string>[],
  featureCols: ColumnProfile[],
  classLabels: string[] | undefined,
  seed: number
): { artifact: SerializedModelArtifact; featureImportance: FeatureImportanceItem[] } {
  const rng = createRng(seed);
  const preprocessor = fitPreprocessor(trainRows, featureCols);
  const X = transformRows(trainRows, preprocessor);
  const d = preprocessor.transformedFeatureNames.length;
  const importances = new Array(d).fill(0);

  if (problemType === 'classification') {
    const labels = classLabels!;
    const labelMap = new Map(labels.map((l, idx) => [l, idx]));
    const y = trainRows.map((r) => labelMap.get(String(r[targetColumn]).trim()) ?? 0);
    const nClasses = labels.length;

    let modelData: SerializedModelArtifact['modelData'];
    if (algorithmId === 'logistic_regression') {
      const fitted = fitLogisticRegression(X, y, nClasses);
      modelData = { kind: 'logistic', ...fitted };
      for (let j = 0; j < d; j++) {
        importances[j] = fitted.classWeights.reduce((acc, w) => acc + Math.abs(w[j]), 0) / nClasses;
      }
    } else if (algorithmId === 'decision_tree') {
      const tree = buildTreeClassifier(X, y, nClasses, 6, 5, null, rng, importances);
      modelData = { kind: 'tree_cls', tree, nClasses };
    } else if (algorithmId === 'random_forest') {
      const trees: TreeNode[] = [];
      const sub = Math.max(1, Math.floor(Math.sqrt(d)));
      for (let t = 0; t < 20; t++) {
        const bootX: number[][] = [];
        const bootY: number[] = [];
        for (let i = 0; i < X.length; i++) {
          const idx = Math.floor(rng() * X.length);
          bootX.push(X[idx]);
          bootY.push(y[idx]);
        }
        trees.push(buildTreeClassifier(bootX, bootY, nClasses, 7, 4, sub, rng, importances));
      }
      modelData = { kind: 'rf_cls', trees, nClasses };
    } else if (algorithmId === 'gradient_boosting') {
      const gb = fitGradientBoostingClassifier(X, y, nClasses, 18, 0.2, 3, rng, importances);
      modelData = { kind: 'gb_cls', ...gb };
    } else {
      // knn
      const cap = Math.min(X.length, 400);
      modelData = { kind: 'knn_cls', X: X.slice(0, cap), y: y.slice(0, cap), k: Math.min(5, cap), nClasses };
      // Estimate permutation-free variance importance fallback
      for (let j = 0; j < d; j++) importances[j] = 1 / Math.max(1, d);
    }

    const artifact: SerializedModelArtifact = {
      algorithm: algorithmId,
      problemType,
      targetColumn,
      classLabels: labels,
      preprocessor,
      modelData,
    };
    return {
      artifact,
      featureImportance: aggregateFeatureImportance(preprocessor, importances),
    };
  } else {
    const y = trainRows.map((r) => parseNum(r[targetColumn]) ?? 0);
    let modelData: SerializedModelArtifact['modelData'];
    if (algorithmId === 'ridge_regression') {
      const fitted = fitRidgeRegression(X, y);
      modelData = { kind: 'linear_reg', ...fitted };
      for (let j = 0; j < d; j++) importances[j] = Math.abs(fitted.weights[j]);
    } else if (algorithmId === 'decision_tree_reg') {
      const tree = buildTreeRegressor(X, y, 6, 5, null, rng, importances);
      modelData = { kind: 'tree_reg', tree };
    } else if (algorithmId === 'random_forest_reg') {
      const trees: TreeNode[] = [];
      const sub = Math.max(1, Math.floor(Math.sqrt(d)));
      for (let t = 0; t < 20; t++) {
        const bootX: number[][] = [];
        const bootY: number[] = [];
        for (let i = 0; i < X.length; i++) {
          const idx = Math.floor(rng() * X.length);
          bootX.push(X[idx]);
          bootY.push(y[idx]);
        }
        trees.push(buildTreeRegressor(bootX, bootY, 7, 4, sub, rng, importances));
      }
      modelData = { kind: 'rf_reg', trees };
    } else if (algorithmId === 'gradient_boosting_reg') {
      const gb = fitGradientBoostingRegressor(X, y, 25, 0.18, 3, rng, importances);
      modelData = { kind: 'gb_reg', ...gb };
    } else {
      const cap = Math.min(X.length, 400);
      modelData = { kind: 'knn_reg', X: X.slice(0, cap), y: y.slice(0, cap), k: Math.min(5, cap) };
      for (let j = 0; j < d; j++) importances[j] = 1 / Math.max(1, d);
    }

    const artifact: SerializedModelArtifact = {
      algorithm: algorithmId,
      problemType,
      targetColumn,
      preprocessor,
      modelData,
    };
    return {
      artifact,
      featureImportance: aggregateFeatureImportance(preprocessor, importances),
    };
  }
}

function aggregateFeatureImportance(
  prep: FittedPreprocessor,
  rawImportances: number[]
): FeatureImportanceItem[] {
  const map = new Map<string, number>();
  let idx = 0;
  for (const f of prep.rawFeatures) {
    if (f.type === 'numerical') {
      map.set(f.name, rawImportances[idx++] || 0);
    } else {
      let sum = 0;
      for (let k = 0; k < f.categories.length; k++) {
        sum += rawImportances[idx++] || 0;
      }
      map.set(f.name, sum);
    }
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0) || 1;
  return [...map.entries()]
    .map(([feature, val]) => ({
      feature,
      importance: Number((val / total).toFixed(4)),
    }))
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 12);
}

export function predictWithArtifact(
  artifact: SerializedModelArtifact,
  rows: Record<string, string | number>[]
): { predictions: (string | number)[]; probabilities?: Record<string, number>[] } {
  const X = transformRows(rows, artifact.preprocessor);
  const md = artifact.modelData;

  if (artifact.problemType === 'classification') {
    const labels = artifact.classLabels || ['0', '1'];
    let probMatrix: number[][] = [];

    if (md.kind === 'logistic') {
      probMatrix = predictLogistic(X, md.classWeights, md.classBiases);
    } else if (md.kind === 'tree_cls') {
      probMatrix = X.map((r) => predictTreeProbs(md.tree, r));
    } else if (md.kind === 'rf_cls') {
      probMatrix = X.map((r) => {
        const avg = new Array(md.nClasses).fill(0);
        for (const tree of md.trees) {
          const p = predictTreeProbs(tree, r);
          for (let c = 0; c < md.nClasses; c++) avg[c] += p[c] / md.trees.length;
        }
        return avg;
      });
    } else if (md.kind === 'gb_cls') {
      probMatrix = X.map((r) => {
        const scores = [...md.initScores];
        for (const stage of md.stages) {
          for (let c = 0; c < md.nClasses; c++) {
            scores[c] += md.learningRate * predictTreeValue(stage[c], r);
          }
        }
        return softmax(scores);
      });
    } else if (md.kind === 'knn_cls') {
      probMatrix = X.map((r) => {
        const dists = md.X.map((tx, idx) => {
          let sum = 0;
          for (let j = 0; j < r.length; j++) {
            const diff = r[j] - tx[j];
            sum += diff * diff;
          }
          return { dist: Math.sqrt(sum), label: md.y[idx] };
        });
        dists.sort((a, b) => a.dist - b.dist);
        const top = dists.slice(0, md.k);
        const probs = new Array(md.nClasses).fill(0);
        let wSum = 0;
        for (const item of top) {
          const w = 1 / (item.dist + 1e-4);
          probs[item.label] += w;
          wSum += w;
        }
        return probs.map((p) => p / (wSum || 1));
      });
    }

    const predictions = probMatrix.map((probs) => {
      let bestIdx = 0;
      for (let i = 1; i < probs.length; i++) {
        if (probs[i] > probs[bestIdx]) bestIdx = i;
      }
      return labels[bestIdx];
    });

    const probabilities = probMatrix.map((probs) => {
      const obj: Record<string, number> = {};
      labels.forEach((l, idx) => {
        obj[l] = Number((probs[idx] ?? 0).toFixed(4));
      });
      return obj;
    });

    return { predictions, probabilities };
  } else {
    let preds: number[] = [];
    if (md.kind === 'linear_reg') {
      preds = X.map((r) => {
        let s = md.bias;
        for (let j = 0; j < r.length; j++) s += md.weights[j] * r[j];
        return s;
      });
    } else if (md.kind === 'tree_reg') {
      preds = X.map((r) => predictTreeValue(md.tree, r));
    } else if (md.kind === 'rf_reg') {
      preds = X.map(
        (r) => md.trees.reduce((sum, t) => sum + predictTreeValue(t, r), 0) / md.trees.length
      );
    } else if (md.kind === 'gb_reg') {
      preds = X.map((r) => {
        let s = md.initScore;
        for (const t of md.trees) s += md.learningRate * predictTreeValue(t, r);
        return s;
      });
    } else if (md.kind === 'knn_reg') {
      preds = X.map((r) => {
        const dists = md.X.map((tx, idx) => {
          let sum = 0;
          for (let j = 0; j < r.length; j++) {
            const diff = r[j] - tx[j];
            sum += diff * diff;
          }
          return { dist: Math.sqrt(sum), val: md.y[idx] };
        });
        dists.sort((a, b) => a.dist - b.dist);
        const top = dists.slice(0, md.k);
        let num = 0;
        let den = 0;
        for (const item of top) {
          const w = 1 / (item.dist + 1e-4);
          num += w * item.val;
          den += w;
        }
        return num / (den || 1);
      });
    }

    return { predictions: preds.map((v) => Number(v.toFixed(4))) };
  }
}

function computeRocAucBinary(yTrueBin: number[], yProbPos: number[]): number {
  const pairs = yTrueBin.map((y, i) => ({ y, p: yProbPos[i] })).sort((a, b) => b.p - a.p);
  const posCount = yTrueBin.filter((y) => y === 1).length;
  const negCount = yTrueBin.length - posCount;
  if (posCount === 0 || negCount === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevTpr = 0;
  let prevFpr = 0;
  let auc = 0;

  for (const item of pairs) {
    if (item.y === 1) tp++;
    else fp++;
    const tpr = tp / posCount;
    const fpr = fp / negCount;
    auc += ((fpr - prevFpr) * (tpr + prevTpr)) / 2;
    prevTpr = tpr;
    prevFpr = fpr;
  }
  return Math.max(0, Math.min(1, auc));
}

export function evaluatePredictions(
  problemType: ProblemType,
  yTrueRaw: (string | number)[],
  preds: (string | number)[],
  probabilities: Record<string, number>[] | undefined,
  classLabels: string[] | undefined,
  cvScores: number[]
): ModelMetrics {
  const cvMean = cvScores.reduce((a, b) => a + b, 0) / (cvScores.length || 1);
  const cvVar = cvScores.reduce((a, b) => a + (b - cvMean) ** 2, 0) / (cvScores.length || 1);
  const cvStd = Math.sqrt(cvVar);

  if (problemType === 'classification') {
    const labels = classLabels || [...new Set(yTrueRaw.map(String))];
    const idxMap = new Map(labels.map((l, i) => [l, i]));
    const k = labels.length;
    const matrix = Array.from({ length: k }, () => new Array(k).fill(0));
    let correct = 0;

    for (let i = 0; i < yTrueRaw.length; i++) {
      const t = idxMap.get(String(yTrueRaw[i])) ?? 0;
      const p = idxMap.get(String(preds[i])) ?? 0;
      matrix[t][p]++;
      if (t === p) correct++;
    }

    const accuracy = correct / (yTrueRaw.length || 1);
    let precSum = 0;
    let recSum = 0;
    let f1Sum = 0;
    for (let c = 0; c < k; c++) {
      const tp = matrix[c][c];
      let fp = 0;
      let fn = 0;
      for (let r = 0; r < k; r++) {
        if (r !== c) {
          fp += matrix[r][c];
          fn += matrix[c][r];
        }
      }
      const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
      const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
      const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
      precSum += prec;
      recSum += rec;
      f1Sum += f1;
    }

    let rocAuc = accuracy;
    if (probabilities && k >= 2) {
      if (k === 2) {
        const posLabel = labels[1];
        const yBin = yTrueRaw.map((v) => (String(v) === posLabel ? 1 : 0));
        const pPos = probabilities.map((pr) => pr[posLabel] ?? 0.5);
        rocAuc = computeRocAucBinary(yBin, pPos);
      } else {
        let aucSum = 0;
        for (const lbl of labels) {
          const yBin = yTrueRaw.map((v) => (String(v) === lbl ? 1 : 0));
          const pPos = probabilities.map((pr) => pr[lbl] ?? 0);
          aucSum += computeRocAucBinary(yBin, pPos);
        }
        rocAuc = aucSum / k;
      }
    }

    const f1Score = f1Sum / k;
    return {
      accuracy: Number(accuracy.toFixed(4)),
      precision: Number((precSum / k).toFixed(4)),
      recall: Number((recSum / k).toFixed(4)),
      f1Score: Number(f1Score.toFixed(4)),
      rocAuc: Number(rocAuc.toFixed(4)),
      confusionMatrix: { labels, matrix },
      cvMean: Number(cvMean.toFixed(4)),
      cvStd: Number(cvStd.toFixed(4)),
      cvScores: cvScores.map((s) => Number(s.toFixed(4))),
      primaryMetricName: 'F1 Score',
      primaryMetricValue: Number(f1Score.toFixed(4)),
    };
  } else {
    const yT = yTrueRaw.map(Number);
    const yP = preds.map(Number);
    const n = yT.length || 1;
    const meanT = yT.reduce((a, b) => a + b, 0) / n;
    let ssRes = 0;
    let ssTot = 0;
    let absErr = 0;
    let apeSum = 0;
    let apeCount = 0;

    for (let i = 0; i < yT.length; i++) {
      const err = yT[i] - yP[i];
      ssRes += err * err;
      ssTot += (yT[i] - meanT) ** 2;
      absErr += Math.abs(err);
      if (Math.abs(yT[i]) > 1e-6) {
        apeSum += Math.abs(err / yT[i]);
        apeCount++;
      }
    }

    const r2 = ssTot > 1e-9 ? 1 - ssRes / ssTot : 0;
    const rmse = Math.sqrt(ssRes / n);
    const mae = absErr / n;
    const mape = apeCount > 0 ? (apeSum / apeCount) * 100 : 0;

    return {
      r2: Number(r2.toFixed(4)),
      rmse: Number(rmse.toFixed(4)),
      mae: Number(mae.toFixed(4)),
      mape: Number(mape.toFixed(2)),
      cvMean: Number(cvMean.toFixed(4)),
      cvStd: Number(cvStd.toFixed(4)),
      cvScores: cvScores.map((s) => Number(s.toFixed(4))),
      primaryMetricName: 'R² Score',
      primaryMetricValue: Number(r2.toFixed(4)),
    };
  }
}

export interface TrainingRunResult {
  algorithm: string;
  algorithmLabel: string;
  hyperparameters: Record<string, string | number>;
  metrics: ModelMetrics;
  featureSchema: FeatureSchemaItem[];
  featureImportance: FeatureImportanceItem[];
  artifact: SerializedModelArtifact;
  trainingTimeMs: number;
}

export function runAutoMlTraining(params: {
  csvText: string;
  columns: ColumnProfile[];
  targetColumn: string;
  problemType: ProblemType;
  algorithms: string[];
  testSize: number;
  cvFolds: number;
}): TrainingRunResult[] {
  const records = parse(params.csvText.replace(/^\uFEFF/, '').trim(), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  // Drop rows where target is missing
  const validRows = records.filter((r) => !isMissing(r[params.targetColumn]));
  if (validRows.length < 10) {
    throw new Error('Not enough rows with non-missing target values (minimum 10 required).');
  }

  const featureCols = params.columns.filter((c) => c.name !== params.targetColumn);
  if (featureCols.length === 0) {
    throw new Error('No feature columns remain after selecting the target column.');
  }

  let classLabels: string[] | undefined;
  if (params.problemType === 'classification') {
    const unique = [...new Set(validRows.map((r) => String(r[params.targetColumn]).trim()))].sort();
    if (unique.length < 2) {
      throw new Error('Classification target column must have at least 2 distinct classes.');
    }
    if (unique.length > 20) {
      throw new Error(`Target column has ${unique.length} unique classes; consider switching to Regression.`);
    }
    classLabels = unique;
  } else {
    const numCount = validRows.filter((r) => parseNum(r[params.targetColumn]) !== null).length;
    if (numCount < validRows.length * 0.8) {
      throw new Error('Selected target column is non-numeric; switch problem type to Classification.');
    }
  }

  const rng = createRng(42);
  const shuffledIdx = shuffleIndices(validRows.length, rng);
  const orderedRows = shuffledIdx.map((i) => validRows[i]);

  const splitIdx = Math.max(
    4,
    Math.min(orderedRows.length - 3, Math.floor(orderedRows.length * (1 - params.testSize)))
  );
  const trainRows = orderedRows.slice(0, splitIdx);
  const testRows = orderedRows.slice(splitIdx);
  const yTest = testRows.map((r) =>
    params.problemType === 'classification'
      ? String(r[params.targetColumn]).trim()
      : (parseNum(r[params.targetColumn]) ?? 0)
  );

  const catalog = ALGORITHM_CATALOG[params.problemType];
  const selectedCatalog = catalog.filter((c) => params.algorithms.includes(c.id));
  if (selectedCatalog.length === 0) {
    throw new Error('Please select at least one valid algorithm.');
  }

  const results: TrainingRunResult[] = [];

  for (const algo of selectedCatalog) {
    const t0 = performance.now();

    // K-fold CV on trainRows
    const folds = Math.max(2, Math.min(params.cvFolds, Math.floor(trainRows.length / 3)));
    const foldSize = Math.floor(trainRows.length / folds);
    const cvScores: number[] = [];

    for (let f = 0; f < folds; f++) {
      const valStart = f * foldSize;
      const valEnd = f === folds - 1 ? trainRows.length : (f + 1) * foldSize;
      const cvVal = trainRows.slice(valStart, valEnd);
      const cvTrain = [...trainRows.slice(0, valStart), ...trainRows.slice(valEnd)];

      const { artifact: cvArt } = trainSingleModel(
        algo.id,
        params.problemType,
        params.targetColumn,
        cvTrain,
        featureCols,
        classLabels,
        100 + f
      );
      const cvPreds = predictWithArtifact(cvArt, cvVal);
      const yVal = cvVal.map((r) =>
        params.problemType === 'classification'
          ? String(r[params.targetColumn]).trim()
          : (parseNum(r[params.targetColumn]) ?? 0)
      );
      const evalFold = evaluatePredictions(
        params.problemType,
        yVal,
        cvPreds.predictions,
        cvPreds.probabilities,
        classLabels,
        [0]
      );
      cvScores.push(evalFold.primaryMetricValue);
    }

    // Fit final model on full trainRows and evaluate on held-out testRows
    const { artifact, featureImportance } = trainSingleModel(
      algo.id,
      params.problemType,
      params.targetColumn,
      trainRows,
      featureCols,
      classLabels,
      42
    );
    const testPreds = predictWithArtifact(artifact, testRows);
    const metrics = evaluatePredictions(
      params.problemType,
      yTest,
      testPreds.predictions,
      testPreds.probabilities,
      classLabels,
      cvScores
    );

    const trainingTimeMs = Math.max(1, Math.round(performance.now() - t0));

    results.push({
      algorithm: algo.id,
      algorithmLabel: algo.label,
      hyperparameters: algo.defaultHyperparams,
      metrics,
      featureSchema: artifact.preprocessor.inputSchema,
      featureImportance,
      artifact,
      trainingTimeMs,
    });
  }

  // Sort best first by primary metric
  results.sort((a, b) => b.metrics.primaryMetricValue - a.metrics.primaryMetricValue);
  return results;
}

// ============================================================================
// REAL STATISTICAL DATA DRIFT (PSI + MEAN SHIFT Z-SCORE)
// ============================================================================

export function computeDriftMetrics(
  baselineColumns: ColumnProfile[],
  featureSchema: FeatureSchemaItem[],
  recentInputs: Record<string, string | number>[],
  psiThreshold: number
): FeatureDriftMetric[] {
  if (recentInputs.length < 3) return [];

  const featureNames = new Set(featureSchema.map((f) => f.name));
  const relevantCols = baselineColumns.filter((c) => featureNames.has(c.name));

  return relevantCols.map((col) => {
    const eps = 1e-4;
    if (col.inferredType === 'numerical') {
      const vals = recentInputs
        .map((r) => parseNum(r[col.name]))
        .filter((v): v is number => v !== null);
      if (vals.length === 0 || col.histogram.length === 0) {
        return { feature: col.name, type: 'numerical', psi: 0, status: 'Nominal' };
      }

      const currMean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const refMean = col.mean ?? currMean;
      const refStd = col.std && col.std > 0 ? col.std : 1;
      const meanShiftZ = Math.abs(currMean - refMean) / refStd;

      // PSI across baseline histogram bins
      const binCounts = new Array(col.histogram.length).fill(0);
      for (const v of vals) {
        let placed = false;
        for (let b = 0; b < col.histogram.length; b++) {
          const bin = col.histogram[b];
          const bMin = bin.min ?? -Infinity;
          const bMax = bin.max ?? Infinity;
          if ((b === 0 && v <= bMax) || (b === col.histogram.length - 1 && v >= bMin) || (v >= bMin && v <= bMax)) {
            binCounts[b]++;
            placed = true;
            break;
          }
        }
        if (!placed) binCounts[binCounts.length - 1]++;
      }

      let psi = 0;
      for (let b = 0; b < col.histogram.length; b++) {
        const expected = Math.max(eps, col.histogram[b].proportion);
        const actual = Math.max(eps, binCounts[b] / vals.length);
        psi += (actual - expected) * Math.log(actual / expected);
      }
      psi = Math.max(0, Number(psi.toFixed(4)));

      const status: FeatureDriftMetric['status'] =
        psi >= psiThreshold ? 'Drift Detected' : psi >= psiThreshold * 0.5 ? 'Moderate' : 'Nominal';

      return {
        feature: col.name,
        type: 'numerical',
        psi,
        meanShiftZ: Number(meanShiftZ.toFixed(3)),
        referenceMean: Number(refMean.toFixed(3)),
        currentMean: Number(currMean.toFixed(3)),
        status,
      };
    } else {
      const vals = recentInputs
        .map((r) => (isMissing(r[col.name]) ? null : String(r[col.name]).trim()))
        .filter((v): v is string => v !== null);
      if (vals.length === 0 || col.histogram.length === 0) {
        return { feature: col.name, type: 'categorical', psi: 0, status: 'Nominal' };
      }

      const freq = new Map<string, number>();
      for (const v of vals) freq.set(v, (freq.get(v) || 0) + 1);

      let psi = 0;
      for (const bin of col.histogram) {
        const expected = Math.max(eps, bin.proportion);
        const actual = Math.max(eps, (freq.get(bin.label) || 0) / vals.length);
        psi += (actual - expected) * Math.log(actual / expected);
      }
      psi = Math.max(0, Number(psi.toFixed(4)));
      const status: FeatureDriftMetric['status'] =
        psi >= psiThreshold ? 'Drift Detected' : psi >= psiThreshold * 0.5 ? 'Moderate' : 'Nominal';

      return {
        feature: col.name,
        type: 'categorical',
        psi,
        status,
      };
    }
  });
}
