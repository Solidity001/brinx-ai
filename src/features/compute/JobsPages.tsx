import React from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, RefreshCw, XCircle } from "lucide-react";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatUsdgMinor, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

export interface ComputeJobDto {
  id: string;
  operation: string;
  provider: string;
  executionType: string;
  status: string;
  progress: number | null;
  inputHash: string;
  maxAuthorizedMinorUnits: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export function JobsListPage() {
  const { sessionToken } = useWorkspaceStore();
  const queryClient = useQueryClient();

  const jobsQuery = useQuery({
    queryKey: ["workspace-jobs", sessionToken],
    queryFn: () => apiFetch<{ jobs: ComputeJobDto[] }>("/api/v1/compute/jobs"),
    enabled: Boolean(sessionToken),
    refetchInterval: 12_000,
  });

  async function handleCancel(jobId: string) {
    await apiFetch(`/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
    await queryClient.invalidateQueries({ queryKey: ["workspace-jobs"] });
  }

  return (
    <AppWorkspaceShell
      title="Compute Jobs"
      subtitle="Asynchronous job orchestration, idempotent execution telemetry, and real lifecycle status"
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="text-xs text-[#657187]">
            Job states reflect actual Worker, Queue, or configured provider execution without synthetic progress bars.
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: ["workspace-jobs"] })}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
        </div>

        <Panel title="Account Compute Ledger">
          {!sessionToken ? (
            <div className="py-10 text-center text-xs text-[#657187]">
              Authenticate with your EVM wallet signature to inspect personal compute jobs.
            </div>
          ) : jobsQuery.isLoading ? (
            <div className="py-10 text-center text-xs font-mono text-[#657187]">
              Loading compute jobs...
            </div>
          ) : (jobsQuery.data?.jobs.length ?? 0) === 0 ? (
            <div className="py-10 text-center text-xs text-[#657187] space-y-2">
              <Cpu className="w-6 h-6 text-[#2449F5] mx-auto" />
              <div className="font-medium text-[#10172B]">No compute jobs recorded yet</div>
              <p>Submit a backtest, parameter optimization, or Monte Carlo simulation to populate this ledger.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#E4E9F2] text-[#657187]">
                    <th className="py-2.5">JOB ID</th>
                    <th className="py-2.5">OPERATION</th>
                    <th className="py-2.5">EXECUTION LAYER</th>
                    <th className="py-2.5">STATUS</th>
                    <th className="py-2.5">CREATED</th>
                    <th className="py-2.5 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F7]/70">
                  {jobsQuery.data!.jobs.map((j) => (
                    <tr key={j.id} className="hover:bg-[#F5F7FC]">
                      <td className="py-3">
                        <Link
                          to={`/app/jobs/${j.id}`}
                          className="text-[#2449F5] font-semibold hover:underline"
                        >
                          {j.id.slice(0, 12)}...
                        </Link>
                      </td>
                      <td className="py-3">{j.operation}</td>
                      <td className="py-3 text-[#657187]">{j.executionType}</td>
                      <td className="py-3">
                        <StatusBadge
                          label={j.status}
                          tone={
                            j.status === "COMPLETED"
                              ? "positive"
                              : j.status === "FAILED" || j.status === "CANCELLED"
                                ? "negative"
                                : "cobalt"
                          }
                        />
                      </td>
                      <td className="py-3 text-[#657187]">{formatUtcShort(j.createdAt)}</td>
                      <td className="py-3 text-right space-x-2">
                        {["CREATED", "AWAITING_PAYMENT", "QUEUED", "RUNNING"].includes(
                          j.status
                        ) && (
                          <button
                            type="button"
                            onClick={() => handleCancel(j.id)}
                            className="inline-flex items-center gap-1 text-[#DC2626] hover:underline cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Cancel
                          </button>
                        )}
                        <Link to={`/app/jobs/${j.id}`} className="text-[#2449F5] hover:underline">
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </AppWorkspaceShell>
  );
}

export function JobDetailPage() {
  const { id = "" } = useParams<{ id: string }>();

  const jobQuery = useQuery({
    queryKey: ["job-detail", id],
    queryFn: () =>
      apiFetch<{
        job: ComputeJobDto & { input: Record<string, unknown> };
        payment: {
          id: string;
          transactionHash: string;
          amountMinorUnits: number;
          chainId: number;
          status: string;
          confirmedAt: string | null;
        } | null;
      }>(`/api/v1/jobs/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
    refetchInterval: 8_000,
  });

  const resultQuery = useQuery({
    queryKey: ["job-result", id],
    queryFn: () =>
      apiFetch<{
        result: {
          metrics: Record<string, unknown>;
          resultInline: Record<string, unknown> | null;
          datasetHash: string | null;
          engineVersion: string;
          createdAt: string;
        };
      }>(`/api/v1/jobs/${encodeURIComponent(id)}/result`),
    enabled: Boolean(id) && jobQuery.data?.job.status === "COMPLETED",
    retry: false,
  });

  const job = jobQuery.data?.job;
  const durationMs =
    job?.startedAt && job?.completedAt
      ? new Date(job.completedAt).getTime() - new Date(job.startedAt).getTime()
      : null;

  return (
    <AppWorkspaceShell title="Compute Job Inspector" subtitle={`Job ID: ${id}`}>
      {jobQuery.isLoading ? (
        <div className="py-12 text-center text-xs font-mono text-[#657187]">
          Loading job telemetry...
        </div>
      ) : !job ? (
        <Panel title="Job Not Found">
          <p className="text-xs text-[#657187]">
            This compute job was not found or belongs to a different owner.
          </p>
        </Panel>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile
              label="Operation"
              value={job.operation}
              subValue={`Provider: ${job.provider}`}
            />
            <MetricTile
              label="Execution Type"
              value={job.executionType}
              subValue={`Status: ${job.status}`}
              tone="cobalt"
            />
            <MetricTile
              label="Processing Duration"
              value={durationMs !== null ? `${durationMs} ms` : "Pending / N/A"}
              subValue={`Created: ${formatUtcShort(job.createdAt)}`}
            />
            <MetricTile
              label="Authorized Budget"
              value={formatUsdgMinor(job.maxAuthorizedMinorUnits)}
              subValue={`Input Hash: ${job.inputHash.slice(0, 12)}...`}
            />
          </div>

          {job.errorMessage && (
            <Panel title="Execution Error Diagnostic">
              <div className="p-3 bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-[3px] text-xs font-mono text-[#DC2626]">
                [{job.errorCode || "ERROR"}] {job.errorMessage}
              </div>
            </Panel>
          )}

          {jobQuery.data?.payment && (
            <Panel title="Verified Onchain Payment Receipt">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                <div>
                  <span className="text-[#657187] block">AMOUNT</span>
                  <span>{formatUsdgMinor(jobQuery.data.payment.amountMinorUnits)}</span>
                </div>
                <div>
                  <span className="text-[#657187] block">CHAIN ID</span>
                  <span>{jobQuery.data.payment.chainId}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#657187] block">TX HASH</span>
                  <span className="break-all">{jobQuery.data.payment.transactionHash}</span>
                </div>
              </div>
            </Panel>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel title="Validated Input Payload">
              <pre className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-[11px] font-mono overflow-x-auto max-h-80">
                {JSON.stringify(job.input, null, 2)}
              </pre>
            </Panel>

            <Panel
              title="Computed Result Metrics"
              subtitle={
                resultQuery.data?.result
                  ? `Engine ${resultQuery.data.result.engineVersion}`
                  : "Awaiting completion"
              }
            >
              <pre className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-[11px] font-mono overflow-x-auto max-h-80">
                {JSON.stringify(
                  resultQuery.data?.result?.metrics ?? { status: job.status },
                  null,
                  2
                )}
              </pre>
            </Panel>
          </div>
        </div>
      )}
    </AppWorkspaceShell>
  );
}
