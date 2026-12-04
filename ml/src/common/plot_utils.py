"""Matplotlib visualization builders for Mother ML evaluation reports."""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def _style_ax(ax: plt.Axes) -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(axis="y", linestyle="--", alpha=0.25)


def plot_class_distribution(
    counts_by_split: dict[str, dict[str, int]],
    class_order: Sequence[str],
    title: str,
    out_path: Path,
) -> None:
    """Render grouped class counts across dataset states (e.g. Raw vs Cleaned)."""
    splits = list(counts_by_split.keys())
    x = np.arange(len(class_order))
    width = 0.72 / max(1, len(splits))
    palette = ["#49383D", "#C87D87", "#E6B47B", "#7E6B70"]

    fig, ax = plt.subplots(figsize=(8.2, 4.8), dpi=160)
    for idx, split_name in enumerate(splits):
        vals = [counts_by_split[split_name].get(c, 0) for c in class_order]
        offset = (idx - (len(splits) - 1) / 2.0) * width
        bars = ax.bar(
            x + offset,
            vals,
            width=width * 0.92,
            label=split_name,
            color=palette[idx % len(palette)],
        )
        for bar in bars:
            h = bar.get_height()
            ax.annotate(
                f"{int(h)}",
                xy=(bar.get_x() + bar.get_width() / 2, h),
                xytext=(0, 3),
                textcoords="offset points",
                ha="center",
                va="bottom",
                fontsize=9,
            )

    ax.set_xticks(x)
    ax.set_xticklabels(class_order, fontsize=10)
    ax.set_ylabel("Record Count", fontsize=10)
    ax.set_title(title, fontsize=12, fontweight="bold", pad=12)
    if len(splits) > 1:
        ax.legend(frameon=False, fontsize=9)
    _style_ax(ax)
    fig.tight_layout()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=160)
    plt.close(fig)


def plot_confusion_matrices(
    matrices: dict[str, np.ndarray],
    class_labels: Sequence[str],
    title: str,
    out_path: Path,
) -> None:
    """Plot side-by-side confusion matrix heatmaps for multiple trained algorithms."""
    n = len(matrices)
    fig, axes = plt.subplots(1, n, figsize=(4.5 * n, 4.3), dpi=160)
    if n == 1:
        axes = [axes]

    for ax, (model_name, cm) in zip(axes, matrices.items()):
        im = ax.imshow(cm, interpolation="nearest", cmap="YlOrRd")
        ax.set_title(model_name, fontsize=10.5, fontweight="bold", pad=8)
        ticks = np.arange(len(class_labels))
        ax.set_xticks(ticks)
        ax.set_yticks(ticks)
        ax.set_xticklabels(class_labels, rotation=20, ha="right", fontsize=8.5)
        ax.set_yticklabels(class_labels, fontsize=8.5)
        ax.set_xlabel("Predicted Label", fontsize=9)
        ax.set_ylabel("True Label", fontsize=9)

        thresh = cm.max() / 2.0 if cm.max() > 0 else 0
        for i in range(cm.shape[0]):
            for j in range(cm.shape[1]):
                ax.text(
                    j,
                    i,
                    f"{int(cm[i, j])}",
                    ha="center",
                    va="center",
                    fontsize=10,
                    fontweight="bold",
                    color="white" if cm[i, j] > thresh else "#2b2124",
                )
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)

    fig.suptitle(title, fontsize=12.5, fontweight="bold", y=1.02)
    fig.tight_layout()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=160, bbox_inches="tight")
    plt.close(fig)


def plot_model_comparison(
    model_names: Sequence[str],
    metric_rows: dict[str, Sequence[float]],
    title: str,
    out_path: Path,
) -> None:
    """Grouped bar chart comparing Accuracy, Precision, Recall, and F1 across models."""
    metrics = list(metric_rows.keys())
    x = np.arange(len(model_names))
    width = 0.78 / max(1, len(metrics))
    palette = ["#6C5B7B", "#C06C84", "#F67280", "#F8B195"]

    fig, ax = plt.subplots(figsize=(9.2, 5.0), dpi=160)
    for idx, metric_name in enumerate(metrics):
        vals = metric_rows[metric_name]
        offset = (idx - (len(metrics) - 1) / 2.0) * width
        bars = ax.bar(
            x + offset,
            vals,
            width=width * 0.92,
            label=metric_name,
            color=palette[idx % len(palette)],
        )
        for bar in bars:
            h = bar.get_height()
            ax.annotate(
                f"{h:.2f}",
                xy=(bar.get_x() + bar.get_width() / 2, h),
                xytext=(0, 3),
                textcoords="offset points",
                ha="center",
                va="bottom",
                fontsize=8,
            )

    ax.set_xticks(x)
    ax.set_xticklabels(model_names, fontsize=10)
    ax.set_ylim(0, 1.12)
    ax.set_ylabel("Score (0.0 – 1.0)", fontsize=10)
    ax.set_title(title, fontsize=12, fontweight="bold", pad=12)
    ax.legend(frameon=False, ncol=min(4, len(metrics)), loc="upper right", fontsize=9)
    _style_ax(ax)
    fig.tight_layout()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=160)
    plt.close(fig)


def plot_feature_importance(
    feature_names: Sequence[str],
    scores_by_model: dict[str, Sequence[float]],
    title: str,
    out_path: Path,
) -> None:
    """Horizontal bar plots comparing normalized or signed feature influences."""
    n = len(scores_by_model)
    fig, axes = plt.subplots(1, n, figsize=(5.2 * n, 4.4), dpi=160)
    if n == 1:
        axes = [axes]

    for ax, (panel_title, vals) in zip(axes, scores_by_model.items()):
        arr = np.asarray(vals, dtype=float)
        order = np.argsort(np.abs(arr))
        ordered_names = [feature_names[i] for i in order]
        ordered_vals = arr[order]
        colors = ["#B85D6E" if v >= 0 else "#5B7B8C" for v in ordered_vals]

        y = np.arange(len(ordered_names))
        ax.barh(y, ordered_vals, color=colors, height=0.6)
        ax.set_yticks(y)
        ax.set_yticklabels(ordered_names, fontsize=9)
        ax.axvline(0, color="#49383D", linewidth=0.8, alpha=0.6)
        ax.set_title(panel_title, fontsize=10.5, fontweight="bold", pad=8)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.grid(axis="x", linestyle="--", alpha=0.25)

    fig.suptitle(title, fontsize=12.5, fontweight="bold", y=1.02)
    fig.tight_layout()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=160, bbox_inches="tight")
    plt.close(fig)
