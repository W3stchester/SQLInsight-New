"""Clean, undergraduate-readable ML models for SQL-Sniffer (pure Python 3.11).

Implements the 4 comparable classifiers for Project A:
  1. LogisticRegressionSGD   - L2-regularized Logistic Regression (Log-Loss + Sigmoid)
  2. LinearSVMSGD            - L2-regularized Linear SVM (Hinge Loss + max margin)
  3. ComplementNaiveBayes    - Complement Naive Bayes for imbalanced text n-grams
  4. RandomForestLite        - Bagged Gini decision trees over structural SQL features
"""
from __future__ import annotations

import math
import random


def sigmoid(z: float) -> float:
    if z > 30.0:
        return 1.0 / (1.0 + math.exp(-30.0))
    if z < -30.0:
        return 1.0 / (1.0 + math.exp(30.0))
    return 1.0 / (1.0 + math.exp(-z))


def _class_weights(labels: list[int]) -> tuple[float, float]:
    n = len(labels)
    pos = sum(1 for y in labels if y == 1)
    neg = n - pos
    return n / (2.0 * max(1, pos)), n / (2.0 * max(1, neg))


class LogisticRegressionSGD:
    """Class-balanced L2 Logistic Regression trained with SGD (Log-Loss)."""

    def __init__(self, epochs: int = 12, lr: float = 0.06, l2: float = 2e-5, seed: int = 42) -> None:
        self.epochs = epochs
        self.lr = lr
        self.l2 = l2
        self.seed = seed
        self.weights: list[float] = []
        self.bias: float = 0.0

    def fit(self, vectors: list[list[tuple[int, float]]], labels: list[int], num_features: int) -> None:
        w_pos, w_neg = _class_weights(labels)
        weights = [0.0] * num_features
        bias = 0.0
        order = list(range(len(labels)))
        rng = random.Random(self.seed)

        for epoch in range(self.epochs):
            rng.shuffle(order)
            step_lr = self.lr / (1.0 + 0.2 * epoch)
            for idx in order:
                vec = vectors[idx]
                y = labels[idx]
                z = bias
                for f_id, val in vec:
                    z += weights[f_id] * val
                err = (sigmoid(z) - y) * (w_pos if y == 1 else w_neg)
                bias -= step_lr * err
                for f_id, val in vec:
                    w = weights[f_id]
                    weights[f_id] = w - step_lr * (err * val + self.l2 * w)

        self.weights = weights
        self.bias = bias

    def decision_scores(self, vectors: list[list[tuple[int, float]]]) -> list[float]:
        w = self.weights
        b = self.bias
        out: list[float] = []
        for vec in vectors:
            z = b
            for f_id, val in vec:
                z += w[f_id] * val
            out.append(z)
        return out

    def predict_proba(self, vectors: list[list[tuple[int, float]]]) -> list[float]:
        return [sigmoid(z) for z in self.decision_scores(vectors)]


class LinearSVMSGD:
    """Class-balanced L2 Linear SVM trained with SGD (Hinge Loss)."""

    def __init__(self, epochs: int = 12, lr: float = 0.04, l2: float = 1e-4, seed: int = 42) -> None:
        self.epochs = epochs
        self.lr = lr
        self.l2 = l2
        self.seed = seed
        self.weights: list[float] = []
        self.bias: float = 0.0

    def fit(self, vectors: list[list[tuple[int, float]]], labels: list[int], num_features: int) -> None:
        w_pos, w_neg = _class_weights(labels)
        weights = [0.0] * num_features
        bias = 0.0
        order = list(range(len(labels)))
        rng = random.Random(self.seed)

        for epoch in range(self.epochs):
            rng.shuffle(order)
            step_lr = self.lr / (1.0 + 0.25 * epoch)
            for idx in order:
                vec = vectors[idx]
                y_bin = labels[idx]
                y_pm = 1.0 if y_bin == 1 else -1.0
                cw = w_pos if y_bin == 1 else w_neg

                z = bias
                for f_id, val in vec:
                    z += weights[f_id] * val

                # Hinge loss subgradient: active only when margin y*(w.x + b) < 1
                if y_pm * z < 1.0:
                    bias += step_lr * cw * y_pm
                    for f_id, val in vec:
                        w = weights[f_id]
                        weights[f_id] = w - step_lr * (self.l2 * w - cw * y_pm * val)
                else:
                    # Regularize only the active features for fast sparse updates
                    for f_id, _val in vec:
                        weights[f_id] *= 1.0 - step_lr * self.l2

        self.weights = weights
        self.bias = bias

    def decision_scores(self, vectors: list[list[tuple[int, float]]]) -> list[float]:
        w = self.weights
        b = self.bias
        out: list[float] = []
        for vec in vectors:
            z = b
            for f_id, val in vec:
                z += w[f_id] * val
            out.append(z)
        return out

    def predict_proba(self, vectors: list[list[tuple[int, float]]]) -> list[float]:
        # Map margin scores monotonically to (0, 1) for uniform ROC/PR curve comparison.
        return [sigmoid(1.5 * z) for z in self.decision_scores(vectors)]


class ComplementNaiveBayes:
    """Complement Naive Bayes (Rennie et al., 2003) for sparse text features.

    Scores each class using the *complement* of that class (all other classes),
    making it naturally robust to class imbalance in security datasets.
    """

    def __init__(self, alpha: float = 1.0) -> None:
        self.alpha = alpha
        self.diff_weights: list[float] = []
        self.bias: float = 0.0

    def fit(self, vectors: list[list[tuple[int, float]]], labels: list[int], num_features: int) -> None:
        # In binary classification:
        #   complement of class 1 is class 0; complement of class 0 is class 1.
        sum_c0 = [0.0] * num_features
        sum_c1 = [0.0] * num_features
        tot_c0 = 0.0
        tot_c1 = 0.0

        for vec, y in zip(vectors, labels):
            if y == 1:
                for f_id, val in vec:
                    sum_c1[f_id] += val
                    tot_c1 += val
            else:
                for f_id, val in vec:
                    sum_c0[f_id] += val
                    tot_c0 += val

        alpha = self.alpha
        denom_c0 = tot_c0 + alpha * num_features  # complement of class 1
        denom_c1 = tot_c1 + alpha * num_features  # complement of class 0

        # w1_i = -log((sum_c0[i] + alpha) / denom_c0)
        # w0_i = -log((sum_c1[i] + alpha) / denom_c1)
        # score(1) - score(0) = sum_i x_i * (w1_i - w0_i)
        raw_w = [
            math.log((sum_c1[i] + alpha) / denom_c1) - math.log((sum_c0[i] + alpha) / denom_c0)
            for i in range(num_features)
        ]

        # Calibrate scalar bias against the empirical positive log-prior on training mean
        scores = []
        for vec in vectors:
            s = 0.0
            for f_id, val in vec:
                s += raw_w[f_id] * val
            scores.append(s)

        # Normalize scale so scores map smoothly through sigmoid
        pos_mean = sum(s for s, y in zip(scores, labels) if y == 1) / max(1, sum(labels))
        neg_mean = sum(s for s, y in zip(scores, labels) if y == 0) / max(1, len(labels) - sum(labels))
        midpoint = 0.5 * (pos_mean + neg_mean)
        spread = max(1e-6, abs(pos_mean - neg_mean))
        scale = 6.0 / spread  # typical separation maps to [-3, +3]

        self.diff_weights = [w * scale for w in raw_w]
        self.bias = -midpoint * scale

    def predict_proba(self, vectors: list[list[tuple[int, float]]]) -> list[float]:
        w = self.diff_weights
        b = self.bias
        out: list[float] = []
        for vec in vectors:
            z = b
            for f_id, val in vec:
                z += w[f_id] * val
            out.append(sigmoid(z))
        return out


# ---------------- Random Forest over structural numeric features ----------------

class _TreeNode:
    __slots__ = ("feat", "thresh", "left", "right", "prob")

    def __init__(
        self,
        prob: float,
        feat: int = -1,
        thresh: float = 0.0,
        left: _TreeNode | None = None,
        right: _TreeNode | None = None,
    ) -> None:
        self.prob = prob
        self.feat = feat
        self.thresh = thresh
        self.left = left
        self.right = right


def _gini(pos: int, total: int) -> float:
    if total == 0:
        return 0.0
    p = pos / total
    return 1.0 - p * p - (1.0 - p) * (1.0 - p)


def _build_tree(
    X: list[list[float]],
    y: list[int],
    indices: list[int],
    depth: int,
    max_depth: int,
    min_samples: int,
    n_features: int,
    m_try: int,
    rng: random.Random,
) -> _TreeNode:
    total = len(indices)
    pos = sum(y[i] for i in indices)
    prob = pos / total if total else 0.0

    if depth >= max_depth or total < min_samples or pos == 0 or pos == total:
        return _TreeNode(prob=prob)

    parent_gini = _gini(pos, total)
    best_gain = 0.0
    best_feat = -1
    best_thresh = 0.0
    best_left: list[int] = []
    best_right: list[int] = []

    feat_subset = rng.sample(range(n_features), min(m_try, n_features))
    for f_idx in feat_subset:
        # Sample up to 9 quantile thresholds for fast deterministic pure-Python splitting
        vals = [X[i][f_idx] for i in indices]
        vals.sort()
        uniq_candidates: list[float] = []
        if vals[0] == vals[-1]:
            continue
        step = max(1, len(vals) // 8)
        seen = set()
        for k in range(step, len(vals), step):
            t = vals[k]
            if t not in seen:
                seen.add(t)
                uniq_candidates.append(t)

        for thresh in uniq_candidates:
            l_pos = r_pos = l_cnt = r_cnt = 0
            for i in indices:
                if X[i][f_idx] <= thresh:
                    l_cnt += 1
                    l_pos += y[i]
                else:
                    r_cnt += 1
                    r_pos += y[i]
            if l_cnt == 0 or r_cnt == 0:
                continue
            weighted_gini = (l_cnt / total) * _gini(l_pos, l_cnt) + (r_cnt / total) * _gini(r_pos, r_cnt)
            gain = parent_gini - weighted_gini
            if gain > best_gain:
                best_gain = gain
                best_feat = f_idx
                best_thresh = thresh

    if best_feat == -1 or best_gain < 1e-4:
        return _TreeNode(prob=prob)

    for i in indices:
        if X[i][best_feat] <= best_thresh:
            best_left.append(i)
        else:
            best_right.append(i)

    return _TreeNode(
        prob=prob,
        feat=best_feat,
        thresh=best_thresh,
        left=_build_tree(X, y, best_left, depth + 1, max_depth, min_samples, n_features, m_try, rng),
        right=_build_tree(X, y, best_right, depth + 1, max_depth, min_samples, n_features, m_try, rng),
    )


def _tree_predict(node: _TreeNode, row: list[float]) -> float:
    while node.feat != -1:
        if row[node.feat] <= node.thresh:
            node = node.left  # type: ignore[assignment]
        else:
            node = node.right  # type: ignore[assignment]
    return node.prob


class RandomForestLite:
    """Bagged ensemble of Gini decision trees over compact structural features."""

    def __init__(
        self,
        n_estimators: int = 15,
        max_depth: int = 8,
        min_samples: int = 12,
        subsample_size: int = 6000,
        seed: int = 42,
    ) -> None:
        self.n_estimators = n_estimators
        self.max_depth = max_depth
        self.min_samples = min_samples
        self.subsample_size = subsample_size
        self.seed = seed
        self.trees: list[_TreeNode] = []

    def fit(self, X: list[list[float]], y: list[int]) -> None:
        n = len(X)
        n_features = len(X[0])
        m_try = max(2, int(math.sqrt(n_features)))
        rng = random.Random(self.seed)
        sample_n = min(n, self.subsample_size)
        self.trees = []

        for _ in range(self.n_estimators):
            bag = [rng.randrange(n) for _ in range(sample_n)]
            tree = _build_tree(
                X, y, bag, 0, self.max_depth, self.min_samples, n_features, m_try, rng
            )
            self.trees.append(tree)

    def predict_proba(self, X: list[list[float]]) -> list[float]:
        trees = self.trees
        nt = len(trees)
        out: list[float] = []
        for row in X:
            s = 0.0
            for t in trees:
                s += _tree_predict(t, row)
            out.append(s / nt)
        return out
