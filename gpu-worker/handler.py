"""
Runpod Serverless Handler for Girnt GPU Workloads.
Deploy only when GPU_ENABLED=true and validated customer demand warrants GPU activation.
"""

from __future__ import annotations

import time
from typing import Any, Dict

import numpy as np

from monte_carlo_cuda import (
    HAS_CUDA,
    simulate_gbm_cuda_from_shocks,
    summarize_simulation_arrays,
)


def handler(job: Dict[str, Any]) -> Dict[str, Any]:
    job_input = job.get("input", {})
    operation = job_input.get("operation")

    if not HAS_CUDA:
        return {
            "error": "NO_CUDA_DEVICE_AVAILABLE",
            "message": "Runpod GPU worker requires an active CUDA device and refuses to fake GPU execution.",
        }

    if operation != "simulation":
        return {
            "error": "UNSUPPORTED_GPU_OPERATION",
            "message": f"Operation '{operation}' is not yet enabled on the CUDA worker.",
        }

    payload = job_input.get("payload", {})
    initial_capital = float(payload.get("initialCapital", 10000.0))
    horizon_days = int(payload.get("horizonDays", 90))
    num_paths = min(int(payload.get("numPaths", 50000)), 500000)
    seed = int(payload.get("seed", 42))
    annual_drift = float(payload.get("annualDrift", 0.12))
    annual_vol = float(payload.get("annualVolatility", 0.55))

    rng = np.random.default_rng(seed)
    z_shocks = rng.standard_normal(size=(num_paths, horizon_days), dtype=np.float64)

    cuda_out = simulate_gbm_cuda_from_shocks(
        z_shocks=z_shocks,
        initial_capital=initial_capital,
        annual_drift=annual_drift,
        annual_vol=annual_vol,
    )

    summary = summarize_simulation_arrays(
        terminal=cuda_out["terminal"],
        max_drawdown=cuda_out["max_drawdown"],
        initial_capital=initial_capital,
        device_model=cuda_out["device_model"],
        duration_ms=cuda_out["execution_duration_ms"],
    )

    return {
        "engine": "girnt-cuda-worker@0.1.0",
        "deviceModel": cuda_out["device_model"],
        "executionDurationMs": cuda_out["execution_duration_ms"],
        "metrics": summary,
    }


if __name__ == "__main__":
    import runpod  # type: ignore

    runpod.serverless.start({"handler": handler})
