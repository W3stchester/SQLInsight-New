"""Render the 6 publication figures in ml/artifacts/figures/*.png from metrics.json.

Works without matplotlib/Pillow by generating crisp 200-DPI-equivalent SVG/HTML
charts and capturing them with headless Chromium via `playwright-cli`.

Usage:
    python3 ml/render_figures.py
"""
from __future__ import annotations

import html
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
METRICS_PATH = ROOT_DIR / "ml" / "artifacts" / "metrics.json"
FIGURES_DIR = ROOT_DIR / "ml" / "artifacts" / "figures"

PALETTE = {
    "logistic_regression": "#2563eb",
    "linear_svm": "#0f766e",
    "complement_nb": "#d97706",
    "random_forest": "#7c3aed",
    "hist_gradient_boosting": "#0891b2",
    "regex_baseline": "#dc2626",
}


def _page_shell(title: str, subtitle: str, svg_body: str, width: int = 1200, height: int = 720) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: {width}px; height: {height}px; overflow: hidden;
    background: #ffffff; color: #0f172a;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  }}
  .card {{
    width: {width}px; height: {height}px; padding: 28px 36px 24px;
    display: flex; flex-direction: column;
  }}
  h1 {{ font-size: 22px; font-weight: 700; color: #0f172a; letter-spacing: -0.01em; }}
  .sub {{ font-size: 13px; color: #475569; margin-top: 4px; margin-bottom: 14px; }}
  .plot {{ flex: 1; display: flex; align-items: center; justify-content: center; }}
  svg {{ width: 100%; height: 100%; display: block; }}
  .foot {{ font-size: 11px; color: #64748b; margin-top: 6px; display: flex; justify-content: space-between; }}
</style>
</head>
<body>
  <div class="card">
    <h1>{html.escape(title)}</h1>
    <div class="sub">{html.escape(subtitle)}</div>
    <div class="plot">{svg_body}</div>
    <div class="foot">
      <span>SQL-Sniffer · Generated from ml/artifacts/metrics.json</span>
      <span>Held-out stratified test set</span>
    </div>
  </div>
</body>
</html>"""


def _axes(pad_l: int, pad_t: int, pw: int, ph: int, x_label: str, y_label: str,
          x_ticks: list[tuple[float, str]], y_ticks: list[tuple[float, str]]) -> str:
    parts = [
        f'<rect x="{pad_l}" y="{pad_t}" width="{pw}" height="{ph}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>'
    ]
    for frac, lbl in y_ticks:
        y = pad_t + ph * (1.0 - frac)
        parts.append(f'<line x1="{pad_l}" y1="{y:.1f}" x2="{pad_l + pw}" y2="{y:.1f}" stroke="#e2e8f0" stroke-width="1"/>')
        parts.append(f'<text x="{pad_l - 10}" y="{y + 4:.1f}" text-anchor="end" font-size="12" fill="#475569">{html.escape(lbl)}</text>')
    for frac, lbl in x_ticks:
        x = pad_l + pw * frac
        parts.append(f'<line x1="{x:.1f}" y1="{pad_t}" x2="{x:.1f}" y2="{pad_t + ph}" stroke="#e2e8f0" stroke-width="1"/>')
        parts.append(f'<text x="{x:.1f}" y="{pad_t + ph + 20}" text-anchor="middle" font-size="12" fill="#475569">{html.escape(lbl)}</text>')
    parts.append(f'<text x="{pad_l + pw / 2:.1f}" y="{pad_t + ph + 46}" text-anchor="middle" font-size="13" font-weight="600" fill="#1e293b">{html.escape(x_label)}</text>')
    cy = pad_t + ph / 2
    parts.append(f'<text x="{22}" y="{cy:.1f}" transform="rotate(-90 22 {cy:.1f})" text-anchor="middle" font-size="13" font-weight="600" fill="#1e293b">{html.escape(y_label)}</text>')
    return "\n".join(parts)


def _polyline(pts: list[dict], pad_l: int, pad_t: int, pw: int, ph: int, color: str, width: float = 2.6, dash: str = "") -> str:
    if not pts:
        return ""
    coords = " ".join(f"{pad_l + max(0.0, min(1.0, float(p['x']))) * pw:.1f},{pad_t + (1.0 - max(0.0, min(1.0, float(p['y'])))) * ph:.1f}" for p in pts)
    da = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<polyline fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"{da} points="{coords}"/>'


def build_roc_curve(m: dict) -> str:
    W, H, pl, pt, pr, pb = 1128, 560, 74, 18, 22, 62
    pw, ph = W - pl - pr, H - pt - pb
    ticks = [(i / 5, f"{i / 5:.1f}") for i in range(6)]
    svg = [_axes(pl, pt, pw, ph, "False Positive Rate (FPR)", "True Positive Rate (Recall)", ticks, ticks)]
    svg.append(f'<line x1="{pl}" y1="{pt + ph}" x2="{pl + pw}" y2="{pt}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="6,6"/>')
    legend_rows = []
    for i, c in enumerate(m["comparison"]):
        color = PALETTE.get(c["id"], "#334155")
        dash = "7,4" if c["id"] == "regex_baseline" else ""
        svg.append(_polyline(c.get("roc_curve", []), pl, pt, pw, ph, color, 2.8 if c["id"] == "logistic_regression" else 2.1, dash))
        ly = pt + ph - 125 + i * 24
        lx = pl + pw - 315
        dash_attr = ' stroke-dasharray="6,3"' if dash else ""
        legend_rows.append(
            f'<line x1="{lx}" y1="{ly}" x2="{lx + 24}" y2="{ly}" stroke="{color}" stroke-width="3"{dash_attr}/>'
            f'<text x="{lx + 32}" y="{ly + 4}" font-size="13" fill="#0f172a">{html.escape(c["name"])} (AUC = {c["roc_auc"]:.2f}%)</text>'
        )
    lx0, ly0 = pl + pw - 330, pt + ph - 150
    svg.append(f'<rect x="{lx0}" y="{ly0}" width="318" height="136" rx="8" fill="#ffffff" fill-opacity="0.95" stroke="#cbd5e1"/>')
    svg.extend(legend_rows)
    ds = m["dataset"]
    sub = f"n = {ds['test_size']:,} unseen queries ({ds['file']}, overlap = {ds['leakage_overlap']}) · Generated {m['generated_at']}"
    return _page_shell("ROC Curves — ML Models vs Regex Baseline", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def build_pr_curve(m: dict) -> str:
    W, H, pl, pt, pr, pb = 1128, 560, 74, 18, 22, 62
    pw, ph = W - pl - pr, H - pt - pb
    ticks = [(i / 5, f"{i / 5:.1f}") for i in range(6)]
    svg = [_axes(pl, pt, pw, ph, "Recall (True Positive Rate)", "Precision", ticks, ticks)]
    legend_rows = []
    for i, c in enumerate(m["comparison"]):
        color = PALETTE.get(c["id"], "#334155")
        dash = "7,4" if c["id"] == "regex_baseline" else ""
        svg.append(_polyline(c.get("pr_curve", []), pl, pt, pw, ph, color, 2.8 if c["id"] == "logistic_regression" else 2.1, dash))
        ly = pt + ph - 125 + i * 24
        lx = pl + 26
        dash_attr = ' stroke-dasharray="6,3"' if dash else ""
        legend_rows.append(
            f'<line x1="{lx}" y1="{ly}" x2="{lx + 24}" y2="{ly}" stroke="{color}" stroke-width="3"{dash_attr}/>'
            f'<text x="{lx + 32}" y="{ly + 4}" font-size="13" fill="#0f172a">{html.escape(c["name"])} (AP = {c["pr_auc"]:.2f}%)</text>'
        )
    svg.append(f'<rect x="{pl + 12}" y="{pt + ph - 150}" width="318" height="136" rx="8" fill="#ffffff" fill-opacity="0.95" stroke="#cbd5e1"/>')
    svg.extend(legend_rows)
    ds = m["dataset"]
    sub = f"Precision-Recall tradeoff on {ds['test_size']:,} unseen queries · Generated {m['generated_at']}"
    return _page_shell("Precision-Recall Curves — ML Models vs Regex Baseline", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def build_threshold_tuning(m: dict) -> str:
    rows = m["threshold_tuning"]
    W, H, pl, pt, pr, pb = 1128, 560, 74, 24, 22, 62
    pw, ph = W - pl - pr, H - pt - pb
    min_t, max_t = min(r["threshold"] for r in rows), max(r["threshold"] for r in rows)
    def x_pos(t: float) -> float: return pl + ((t - min_t) / (max_t - min_t)) * pw
    def y_pct(v: float) -> float: return pt + (1.0 - max(0.0, min(100.0, v)) / 100.0) * ph
    def y_fpr(v: float) -> float: return pt + (1.0 - max(0.0, min(1.0, v)) / 1.0) * ph

    x_ticks = [((r["threshold"] - min_t) / (max_t - min_t), f"{r['threshold']:.2f}") for r in rows]
    y_ticks = [(i / 5, f"{i * 20}%") for i in range(6)]
    svg = [_axes(pl, pt, pw, ph, "Decision Threshold (Logistic Regression)", "Score (%)", x_ticks, y_ticks)]

    series = [
        ("precision", "Precision", "#2563eb"),
        ("recall", "Recall", "#059669"),
        ("f1", "F1 Score", "#7c3aed"),
    ]
    # Zoom top panel subtly? No, keep honest 0-100 scale OR plot 97-100? Actually 95-100 makes LR curves readable.
    # Let's use honest zoomed axis explicitly labeled "Score (96%–100%)" and secondary note for FPR.
    lo, hi = 96.0, 100.0
    def y_zoom(v: float) -> float:
        return pt + (1.0 - max(0.0, min(1.0, (v - lo) / (hi - lo)))) * ph

    y_ticks_z = [(i / 4, f"{lo + (hi - lo) * i / 4:.1f}%") for i in range(5)]
    svg = [_axes(pl, pt, pw, ph, "Decision Threshold (Logistic Regression)", "Precision / Recall / F1 (%)", x_ticks, y_ticks_z)]

    rec_raw = m.get("recommended_threshold", 0.5)
    rec = float(rec_raw["threshold"]) if isinstance(rec_raw, dict) else float(rec_raw)
    rx = x_pos(rec)
    svg.append(f'<line x1="{rx:.1f}" y1="{pt}" x2="{rx:.1f}" y2="{pt + ph}" stroke="#0f172a" stroke-width="1.6" stroke-dasharray="5,4"/>')
    svg.append(f'<text x="{rx + 6:.1f}" y="{pt + 18}" font-size="12" font-weight="600" fill="#0f172a">Default = {rec:.2f}</text>')

    for key, label, color in series:
        pts = " ".join(f"{x_pos(r['threshold']):.1f},{y_zoom(r[key]):.1f}" for r in rows)
        svg.append(f'<polyline fill="none" stroke="{color}" stroke-width="2.8" points="{pts}"/>')
        for r in rows:
            svg.append(f'<circle cx="{x_pos(r["threshold"]):.1f}" cy="{y_zoom(r[key]):.1f}" r="4.2" fill="{color}" stroke="#ffffff" stroke-width="1.5"/>')

    # Legend
    lx0, ly0 = pl + 20, pt + ph - 102
    svg.append(f'<rect x="{lx0}" y="{ly0}" width="220" height="86" rx="8" fill="#ffffff" fill-opacity="0.95" stroke="#cbd5e1"/>')
    for i, (key, label, color) in enumerate(series):
        ly = ly0 + 22 + i * 22
        svg.append(f'<line x1="{lx0 + 14}" y1="{ly}" x2="{lx0 + 38}" y2="{ly}" stroke="{color}" stroke-width="3"/>')
        val05 = next((r[key] for r in rows if abs(r["threshold"] - rec) < 1e-6), rows[0][key])
        svg.append(f'<text x="{lx0 + 46}" y="{ly + 4}" font-size="13" fill="#0f172a">{label} (@{rec:.2f}: {val05:.2f}%)</text>')

    # FPR table strip below title via SVG annotation top-right
    fpr_row = "  |  ".join(f"{r['threshold']:.2f}: {r['fpr']:.2f}%" for r in rows if r["threshold"] in (0.2, 0.3, 0.5, 0.7, 0.9))
    sub = f"Operating-point sweep (zoomed 96%–100%). FPR at key thresholds — {fpr_row}"
    return _page_shell("Threshold Tuning — Logistic Regression", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def build_model_comparison(m: dict) -> str:
    models = m["comparison"]
    W, H, pl, pt, pr, pb = 1128, 560, 74, 52, 22, 62
    pw, ph = W - pl - pr, H - pt - pb
    y_ticks = [(i / 5, f"{i * 20}%") for i in range(6)]
    n = len(models)
    gw = pw / n
    bw = min(28, (gw - 28) / 3)
    metrics = [("precision", "Precision", "#2563eb"), ("recall", "Recall", "#059669"), ("f1", "F1 Score", "#7c3aed")]

    svg = [_axes(pl, pt, pw, ph, "", "Score (%)", [], y_ticks)]
    for i, c in enumerate(models):
        gx = pl + i * gw + gw / 2
        for j, (key, _, color) in enumerate(metrics):
            val = float(c[key])
            bh = (val / 100.0) * ph
            x = gx + (j - 1.5) * (bw + 4) + 2
            y = pt + ph - bh
            svg.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="3" fill="{color}"/>')
            svg.append(f'<text x="{x + bw / 2:.1f}" y="{y - 7:.1f}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#1e293b">{val:.1f}</text>')
        short_name = (
            c["name"]
            .replace("Complement ", "Comp. ")
            .replace("HistGradientBoosting (GBDT)", "HGB (GBDT)")
        )
        svg.append(f'<text x="{gx:.1f}" y="{pt + ph + 22}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#0f172a">{html.escape(short_name)}</text>')
        svg.append(f'<text x="{gx:.1f}" y="{pt + ph + 40}" text-anchor="middle" font-size="11" fill="#64748b">FPR {c["fpr"]:.2f}% · {c["latency_ms"]:.2f} ms</text>')

    # Top legend (clear of bar value labels)
    for j, (_, label, color) in enumerate(metrics):
        lx = pl + pw - 330 + j * 112
        svg.append(f'<rect x="{lx}" y="10" width="14" height="14" rx="3" fill="{color}"/>')
        svg.append(f'<text x="{lx + 20}" y="22" font-size="13" font-weight="600" fill="#0f172a">{label}</text>')

    sub = f"5 scikit-learn models vs Regex Baseline on the same {m['dataset']['test_size']:,}-row unseen test set · {m['generated_at']}"
    return _page_shell("Model Comparison — Precision, Recall & F1", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def build_ablation(m: dict) -> str:
    raw = m["ablation"]["raw"]
    norm = m["ablation"]["normalized"]
    groups = [
        ("Held-Out\nAccuracy", raw["held_out"]["accuracy"], norm["held_out"]["accuracy"]),
        ("Held-Out\nF1", raw["held_out"]["f1"], norm["held_out"]["f1"]),
        ("Held-Out\nRecall", raw["held_out"]["recall"], norm["held_out"]["recall"]),
        ("Obfuscation\nAccuracy", raw["obfuscation"]["accuracy"], norm["obfuscation"]["accuracy"]),
        ("Obfuscation\nF1", raw["obfuscation"]["f1"], norm["obfuscation"]["f1"]),
        ("Obfuscation\nRecall", raw["obfuscation"]["recall"], norm["obfuscation"]["recall"]),
    ]
    W, H, pl, pt, pr, pb = 1128, 560, 74, 52, 22, 62
    pw, ph = W - pl - pr, H - pt - pb
    lo, hi = 88.0, 101.0
    y_ticks = [(i / 5, f"{lo + (hi - lo) * i / 5:.1f}%") for i in range(6)]
    svg = [_axes(pl, pt, pw, ph, "", "Score (%)", [], y_ticks)]

    gw = pw / len(groups)
    bw = min(46, (gw - 30) / 2)
    for i, (label, rv, nv) in enumerate(groups):
        gx = pl + i * gw + gw / 2
        for j, (val, color) in enumerate(((rv, "#94a3b8"), (nv, "#2563eb"))):
            frac = max(0.0, min(1.0, (val - lo) / (hi - lo)))
            bh = frac * ph
            x = gx + (j - 1) * (bw + 6) + 3
            y = pt + ph - bh
            svg.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="4" fill="{color}"/>')
            svg.append(f'<text x="{x + bw / 2:.1f}" y="{y - 7:.1f}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">{val:.2f}%</text>')
        lines = label.split("\n")
        svg.append(f'<text x="{gx:.1f}" y="{pt + ph + 22}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#0f172a">{html.escape(lines[0])}</text>')
        svg.append(f'<text x="{gx:.1f}" y="{pt + ph + 40}" text-anchor="middle" font-size="12.5" fill="#475569">{html.escape(lines[1])}</text>')

    lx = pl + pw - 310
    svg.append(f'<rect x="{lx}" y="10" width="14" height="14" rx="3" fill="#94a3b8"/><text x="{lx + 20}" y="22" font-size="13" font-weight="600" fill="#0f172a">Raw Input</text>')
    svg.append(f'<rect x="{lx + 125}" y="10" width="14" height="14" rx="3" fill="#2563eb"/><text x="{lx + 145}" y="22" font-size="13" font-weight="600" fill="#0f172a">Normalized Input</text>')

    n_obf = raw["obfuscation"]["samples"]
    sub = f"Ablation on held-out test set & {n_obf}-case obfuscation benchmark (zoomed 88%–101%) · {m['generated_at']}"
    return _page_shell("Normalization Ablation Study — Raw vs Normalized", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def build_confusion_matrix(m: dict) -> str:
    lr = next(c for c in m["comparison"] if c["id"] == "logistic_regression")
    cm = lr["confusion_matrix"]
    tp, tn, fp, fn = cm["tp"], cm["tn"], cm["fp"], cm["fn"]
    total = tp + tn + fp + fn

    W, H = 960, 560
    cw, ch = 260, 175
    ox, oy = 250, 105
    cells = [
        (0, 0, tn, "True Negative (TN)", "#dbeafe", "#1e3a8a", tn / (tn + fp) * 100),
        (1, 0, fp, "False Positive (FP)", "#fee2e2", "#991b1b", fp / (tn + fp) * 100),
        (0, 1, fn, "False Negative (FN)", "#fef3c7", "#92400e", fn / (fn + tp) * 100),
        (1, 1, tp, "True Positive (TP)", "#dcfce7", "#14532d", tp / (fn + tp) * 100),
    ]
    svg = [
        f'<text x="{ox + cw}" y="48" text-anchor="middle" font-size="16" font-weight="700" fill="#0f172a">Predicted Label</text>',
        f'<text x="{ox + cw / 2}" y="86" text-anchor="middle" font-size="14" font-weight="600" fill="#334155">Normal (0)</text>',
        f'<text x="{ox + cw * 1.5}" y="86" text-anchor="middle" font-size="14" font-weight="600" fill="#334155">Suspicious (1)</text>',
        f'<text x="115" y="{oy + ch}" transform="rotate(-90 115 {oy + ch})" text-anchor="middle" font-size="16" font-weight="700" fill="#0f172a">Actual Label</text>',
        f'<text x="{ox - 20}" y="{oy + ch / 2 + 5}" text-anchor="end" font-size="14" font-weight="600" fill="#334155">Normal (0)</text>',
        f'<text x="{ox - 20}" y="{oy + ch * 1.5 + 5}" text-anchor="end" font-size="14" font-weight="600" fill="#334155">SQLi (1)</text>',
    ]
    for col, row, count, lbl, bg, fg, row_pct in cells:
        x = ox + col * cw
        y = oy + row * ch
        svg.append(f'<rect x="{x}" y="{y}" width="{cw - 8}" height="{ch - 8}" rx="12" fill="{bg}" stroke="#cbd5e1" stroke-width="1.5"/>')
        svg.append(f'<text x="{x + (cw - 8) / 2}" y="{y + 68}" text-anchor="middle" font-size="44" font-weight="800" fill="{fg}">{count:,}</text>')
        svg.append(f'<text x="{x + (cw - 8) / 2}" y="{y + 104}" text-anchor="middle" font-size="14" font-weight="600" fill="{fg}">{html.escape(lbl)}</text>')
        svg.append(f'<text x="{x + (cw - 8) / 2}" y="{y + 130}" text-anchor="middle" font-size="12.5" fill="#475569">{row_pct:.2f}% of actual class</text>')

    summary = f"Accuracy {lr['accuracy']:.2f}%  ·  Precision {lr['precision']:.2f}%  ·  Recall {lr['recall']:.2f}%  ·  F1 {lr['f1']:.2f}%  ·  FPR {lr['fpr']:.2f}%"
    svg.append(f'<text x="{ox + cw}" y="{oy + ch * 2 + 44}" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b">{html.escape(summary)}</text>')
    sub = f"Deployed Logistic Regression @ threshold 0.50 · n = {total:,} unseen queries · {m['generated_at']}"
    return _page_shell("Confusion Matrix — Logistic Regression", sub, f'<svg viewBox="0 0 {W} {H}">{"".join(svg)}</svg>')


def render_with_playwright(figures: list[tuple[str, str]]) -> None:
    if not shutil.which("playwright-cli"):
        raise RuntimeError("playwright-cli is not available on PATH")
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sqlsniffer_figs_") as tmpdir:
        tmp = Path(tmpdir)
        js_lines = ["async (page) => {", "  await page.setViewportSize({ width: 1200, height: 720 });"]
        for name, doc in figures:
            html_path = tmp / f"{name}.html"
            html_path.write_text(doc, encoding="utf-8")
            out_path = str(FIGURES_DIR / f"{name}.png")
            js_lines.append(f'  await page.goto({json.dumps(html_path.as_uri())});')
            js_lines.append(f'  await page.screenshot({{ path: {json.dumps(out_path)}, fullPage: false }});')
        js_lines.append("}")
        script = "\n".join(js_lines)

        try:
            subprocess.run(["playwright-cli", "open", "--browser=chromium", "about:blank"], check=True)
            subprocess.run(["playwright-cli", "run-code", script], check=True)
        finally:
            subprocess.run(["playwright-cli", "close"], check=False)


def main() -> int:
    m = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    figures = [
        ("roc_curve", build_roc_curve(m)),
        ("pr_curve", build_pr_curve(m)),
        ("threshold_tuning", build_threshold_tuning(m)),
        ("model_comparison", build_model_comparison(m)),
        ("ablation_study", build_ablation(m)),
        ("confusion_matrix_lr", build_confusion_matrix(m)),
    ]
    render_with_playwright(figures)
    for name, _ in figures:
        p = FIGURES_DIR / f"{name}.png"
        print(f"wrote {p.relative_to(ROOT_DIR)} ({p.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
