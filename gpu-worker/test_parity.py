"""
CPU / CUDA Numerical Parity Verification Script for Girnt Monte Carlo Kernel.
Run with: python gpu-worker/test_parity.py
"""

from __future__ import annotations

import numpy as np

from monte_carlo_cuda import (
    HAS_CUDA,
    simulate_gbm_cpu_from_shocks,
    simulate_gbm_cuda_from_shocks,
    summarize_simulation_arrays,
)


def main() -> None:
    rng = np.random.default_rng(20261217)
    z_shocks = rng.standard_normal(size=(2048, 60), dtype=np.float64)

    cpu_res = simulate_gbm_cpu_from_shocks(
        z_shocks=z_shocks,
        initial_capital=10_000.0,
        annual_drift=0.14,
        annual_vol=0.45,
    )
    cpu_summary = summarize_simulation_arrays(
        terminal=cpu_res["terminal"],
        max_drawdown=cpu_res["max_drawdown"],
        initial_capital=10_000.0,
        device_model="CPU Reference",
        duration_ms=0.0,
    )
    assert cpu_summary["numPaths"] == 2048
    assert cpu_summary["p5"] < cpu_summary["medianTerminalValue"] < cpu_summary["p95"]
    print("CPU reference verification passed:", cpu_summary)

    if HAS_CUDA:
        gpu_res = simulate_gbm_cuda_from_shocks(
            z_shocks=z_shocks,
            initial_capital=10_000.0,
            annual_drift=0.14,
            annual_vol=0.45,
        )
        assert np.allclose(cpu_res["terminal"], gpu_res["terminal"], rtol=1e-9, atol=1e-7)
        assert np.allclose(cpu_res["max_drawdown"], gpu_res["max_drawdown"], rtol=1e-9, atol=1e-7)
        print(
            f"CPU/CUDA parity verified on {gpu_res['device_model']} in {gpu_res['execution_duration_ms']} ms"
        )
    else:
        print("No local CUDA device attached; skipped GPU kernel invocation honestly.")


if __name__ == "__main__":
    main()
