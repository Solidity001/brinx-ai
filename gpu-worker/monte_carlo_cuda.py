"""
Girnt Optional Serverless GPU Worker: CUDA Monte Carlo Kernel
Activated only when GPU_ENABLED=true and deployed to Runpod Serverless.
Performs real CUDA execution via CuPy / numba.cuda when an NVIDIA GPU is attached,
and exposes a CPU reference path using identical normal shocks for numerical parity verification.
"""

from __future__ import annotations

import math
import time
from typing import Any, Dict, List, Optional

import numpy as np

try:
    import cupy as cp  # type: ignore
    from numba import cuda  # type: ignore

    HAS_CUDA = bool(cuda.is_available())
except Exception:
    cp = None
    cuda = None
    HAS_CUDA = False


if HAS_CUDA and cuda is not None:

    @cuda.jit
    def _gbm_single_asset_cuda_kernel(
        z_shocks,
        initial_capital: float,
        drift_step: float,
        vol_step: float,
        out_terminal,
        out_max_drawdown,
    ):
        path_idx = cuda.grid(1)
        if path_idx >= z_shocks.shape[0]:
            return

        horizon = z_shocks.shape[1]
        equity = initial_capital
        peak = initial_capital
        max_dd = 0.0

        for step in range(horizon):
            shock = z_shocks[path_idx, step]
            equity = equity * math.exp(drift_step + vol_step * shock)
            if equity > peak:
                peak = equity
            dd = (peak - equity) / peak if peak > 0.0 else 0.0
            if dd > max_dd:
                max_dd = dd

        out_terminal[path_idx] = equity
        out_max_drawdown[path_idx] = max_dd


def simulate_gbm_cpu_from_shocks(
    z_shocks: np.ndarray,
    initial_capital: float,
    annual_drift: float,
    annual_vol: float,
    trading_days_per_year: float = 252.0,
) -> Dict[str, np.ndarray]:
    """Reference deterministic CPU evaluation given pre-generated (num_paths, horizon) shocks."""
    dt = 1.0 / trading_days_per_year
    drift_step = (annual_drift - 0.5 * annual_vol * annual_vol) * dt
    vol_step = annual_vol * math.sqrt(dt)

    log_increments = drift_step + vol_step * z_shocks
    cum_log = np.cumsum(log_increments, axis=1)
    equity_paths = initial_capital * np.exp(cum_log)
    full_paths = np.concatenate(
        [np.full((z_shocks.shape[0], 1), initial_capital, dtype=np.float64), equity_paths],
        axis=1,
    )
    running_peaks = np.maximum.accumulate(full_paths, axis=1)
    drawdowns = (running_peaks - full_paths) / np.maximum(running_peaks, 1e-12)

    return {
        "terminal": equity_paths[:, -1],
        "max_drawdown": np.max(drawdowns, axis=1),
    }


def simulate_gbm_cuda_from_shocks(
    z_shocks: np.ndarray,
    initial_capital: float,
    annual_drift: float,
    annual_vol: float,
    trading_days_per_year: float = 252.0,
) -> Dict[str, Any]:
    """Executes the numba.cuda kernel on an attached NVIDIA GPU and records real device telemetry."""
    if not HAS_CUDA or cuda is None or cp is None:
        raise RuntimeError(
            "CUDA runtime is not available on this host. Do not fabricate GPU execution."
        )

    props = cp.cuda.runtime.getDeviceProperties(0)
    raw_name = props.get("name", b"NVIDIA GPU")
    device_name = raw_name.decode("utf-8") if isinstance(raw_name, bytes) else str(raw_name)

    dt = 1.0 / trading_days_per_year
    drift_step = (annual_drift - 0.5 * annual_vol * annual_vol) * dt
    vol_step = annual_vol * math.sqrt(dt)

    num_paths = z_shocks.shape[0]
    t0 = time.perf_counter()

    d_z = cuda.to_device(np.ascontiguousarray(z_shocks, dtype=np.float64))
    d_terminal = cuda.device_array(num_paths, dtype=np.float64)
    d_max_dd = cuda.device_array(num_paths, dtype=np.float64)

    threads_per_block = 256
    blocks = (num_paths + threads_per_block - 1) // threads_per_block
    _gbm_single_asset_cuda_kernel[blocks, threads_per_block](
        d_z, initial_capital, drift_step, vol_step, d_terminal, d_max_dd
    )
    cuda.synchronize()

    terminal = d_terminal.copy_to_host()
    max_dd = d_max_dd.copy_to_host()
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 3)

    return {
        "terminal": terminal,
        "max_drawdown": max_dd,
        "device_model": device_name,
        "execution_duration_ms": duration_ms,
    }


def summarize_simulation_arrays(
    terminal: np.ndarray,
    max_drawdown: np.ndarray,
    initial_capital: float,
    device_model: Optional[str],
    duration_ms: float,
) -> Dict[str, Any]:
    sorted_term = np.sort(terminal)
    losses = initial_capital - sorted_term
    sorted_losses = np.sort(losses)
    n = len(sorted_term)
    var95 = max(0.0, float(np.percentile(sorted_losses, 95)))
    tail_idx = int(math.floor(0.95 * n))
    cvar95 = max(0.0, float(np.mean(sorted_losses[tail_idx:])))

    return {
        "numPaths": int(n),
        "initialCapital": round(float(initial_capital), 2),
        "medianTerminalValue": round(float(np.median(sorted_term)), 2),
        "meanTerminalValue": round(float(np.mean(sorted_term)), 2),
        "p5": round(float(np.percentile(sorted_term, 5)), 2),
        "p95": round(float(np.percentile(sorted_term, 95)), 2),
        "var95Usd": round(var95, 2),
        "expectedShortfall95Usd": round(cvar95, 2),
        "medianMaxDrawdownPct": round(float(np.median(max_drawdown) * 100.0), 2),
        "deviceModel": device_model,
        "executionDurationMs": duration_ms,
    }
