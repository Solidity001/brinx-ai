import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus, ShieldCheck } from "lucide-react";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatUsdgMinor, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

export function SettingsPage() {
  const { authenticatedAddress, userRole } = useWorkspaceStore();
  const [category, setCategory] = useState<
    "strategy_lab" | "markets" | "gpu_compute" | "agent_api" | "general"
  >("gpu_compute");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 5) return;
    await apiFetch("/api/v1/feedback", {
      method: "POST",
      body: JSON.stringify({ category, message }),
    });
    setSubmitted(true);
    setMessage("");
  }

  return (
    <AppWorkspaceShell
      title="Workspace Settings & Demand Feedback"
      subtitle="Account diagnostics, data retention notes, and computational roadmap input"
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Session & Security Profile">
          <div className="space-y-3 text-xs font-mono">
            <div className="flex justify-between py-2 border-b border-[#E4E9F2]">
              <span className="text-[#657187]">AUTHENTICATED WALLET</span>
              <span>{authenticatedAddress || "Anonymous Session"}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#E4E9F2]">
              <span className="text-[#657187]">ROLE</span>
              <StatusBadge label={userRole} tone={userRole === "admin" ? "cobalt" : "neutral"} />
            </div>
            <div className="flex justify-between py-2 border-b border-[#E4E9F2]">
              <span className="text-[#657187]">CUSTODY MODEL</span>
              <span>Non-Custodial (Zero Private Key Access)</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[#657187]">PRIVATE STRATEGY ISOLATION</span>
              <span>Supabase Row Level Security</span>
            </div>
          </div>
        </Panel>

        <Panel
          title="What Would You Like to Compute Next?"
          subtitle="Customer demand directly determines which GPU workloads are prioritized"
        >
          {submitted ? (
            <div className="p-3 bg-[#16A34A]/10 border border-[#16A34A]/30 rounded-[3px] text-xs text-[#10172B]">
              Thank you. Your computational workload request has been recorded.
            </div>
          ) : (
            <form onSubmit={handleSubmitFeedback} className="space-y-3 text-xs">
              <div>
                <label className="block font-mono text-[#657187] mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(
                      e.target.value as
                        | "strategy_lab"
                        | "markets"
                        | "gpu_compute"
                        | "agent_api"
                        | "general"
                    )
                  }
                  className="w-full h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono"
                >
                  <option value="gpu_compute">Compute & GPU Workload Request</option>
                  <option value="strategy_lab">Strategy Lab / Indicator Request</option>
                  <option value="agent_api">External Agent API</option>
                  <option value="markets">Markets & Stock Tokens</option>
                  <option value="general">General Feedback</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[#657187] mb-1">Details</label>
                <textarea
                  rows={4}
                  required
                  minLength={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe the assets, timeframes, simulation counts, or agent integrations you want to run..."
                  className="w-full p-2.5 border border-[#E4E9F2] rounded-[3px]"
                />
              </div>
              <Button type="submit" variant="primary" size="sm">
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>Submit Feedback</span>
              </Button>
            </form>
          )}
        </Panel>
      </div>
    </AppWorkspaceShell>
  );
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [configKey, setConfigKey] = useState("workload_limits");
  const [configJson, setConfigJson] = useState(
    JSON.stringify({ maxOptimizationEvaluations: 500, maxSimulationPaths: 10000 }, null, 2)
  );
  const [saveNote, setSaveNote] = useState<string | null>(null);

  const adminQuery = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () =>
      apiFetch<{
        overview: {
          registeredProfiles: number;
          totalJobs: number;
          failedJobs: number;
          confirmedPayments: number;
          totalRevenueMinorUnits: number;
          totalInternalCostMinorUnits: number;
          gpuEarlyAccessCount: number;
          feedbackCount: number;
          eventFunnel: Record<string, number>;
          recentFeedback: Array<{ id: string; category: string; message: string; createdAt: string }>;
          recentGpuRequests: Array<{
            id: string;
            workloadType: string;
            expectedFrequency: string;
            requestedComputeScale: string;
            estimatedBudget: string;
            createdAt: string;
          }>;
        };
      }>("/api/v1/admin/overview"),
    retry: false,
  });

  async function handleUpdateConfig(e: React.FormEvent) {
    e.preventDefault();
    const parsed = JSON.parse(configJson) as Record<string, unknown>;
    await apiFetch("/api/v1/admin/config", {
      method: "POST",
      body: JSON.stringify({ key: configKey, value: parsed }),
    });
    setSaveNote(`Updated ${configKey} and recorded admin audit log.`);
    await queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
  }

  return (
    <AppWorkspaceShell
      title="Administrator Console"
      subtitle="Server-verified demand validation funnel, provider costs, GPU interest, and platform configuration"
    >
      {adminQuery.isLoading ? (
        <div className="py-12 text-center text-xs font-mono text-[#657187]">
          Verifying server-side administrator role...
        </div>
      ) : adminQuery.isError || !adminQuery.data ? (
        <Panel title="Administrator Authorization Required">
          <p className="text-xs text-[#DC2626]">
            Access denied by server-side authorization check. Only wallets listed in ADMIN_WALLET_ADDRESSES or profiles with server-assigned admin role can inspect platform telemetry.
          </p>
        </Panel>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile
              label="Registered Profiles"
              value={String(adminQuery.data.overview.registeredProfiles)}
              subValue={`Failed Jobs: ${adminQuery.data.overview.failedJobs}`}
            />
            <MetricTile
              label="Total Compute Jobs"
              value={String(adminQuery.data.overview.totalJobs)}
              subValue={`Confirmed Payments: ${adminQuery.data.overview.confirmedPayments}`}
            />
            <MetricTile
              label="Verified Revenue"
              value={formatUsdgMinor(adminQuery.data.overview.totalRevenueMinorUnits)}
              subValue={`Internal Cost: ${formatUsdgMinor(
                adminQuery.data.overview.totalInternalCostMinorUnits
              )}`}
              tone="positive"
            />
            <MetricTile
              label="GPU Early Access"
              value={String(adminQuery.data.overview.gpuEarlyAccessCount)}
              subValue={`Feedback Items: ${adminQuery.data.overview.feedbackCount}`}
              tone="cobalt"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel title="Demand Validation Event Funnel">
              <div className="space-y-1.5 text-xs font-mono">
                {Object.entries(adminQuery.data.overview.eventFunnel).length === 0 ? (
                  <p className="text-[#657187]">No funnel events recorded yet.</p>
                ) : (
                  Object.entries(adminQuery.data.overview.eventFunnel).map(([evt, count]) => (
                    <div
                      key={evt}
                      className="flex items-center justify-between py-1.5 border-b border-[#E4E9F2]/60"
                    >
                      <span>{evt}</span>
                      <span className="font-semibold text-[#2449F5]">{count}</span>
                    </div>
                  ))
                )}
              </div>
            </Panel>

            <Panel title="Audited Platform Configuration">
              <form onSubmit={handleUpdateConfig} className="space-y-3 text-xs">
                <input
                  type="text"
                  value={configKey}
                  onChange={(e) => setConfigKey(e.target.value)}
                  className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px] font-mono"
                />
                <textarea
                  rows={4}
                  value={configJson}
                  onChange={(e) => setConfigJson(e.target.value)}
                  className="w-full p-2.5 border border-[#E4E9F2] rounded-[3px] font-mono"
                />
                <Button type="submit" variant="primary" size="sm">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Apply Audited Config</span>
                </Button>
                {saveNote && <div className="text-[#16A34A] font-mono">{saveNote}</div>}
              </form>
            </Panel>
          </div>

          <Panel title="GPU Early Access Demand Queue (Separate from Completed Jobs)">
            {adminQuery.data.overview.recentGpuRequests.length === 0 ? (
              <p className="text-xs text-[#657187]">No GPU early access submissions yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#E4E9F2] text-[#657187]">
                      <th className="py-2">DATE</th>
                      <th className="py-2">WORKLOAD</th>
                      <th className="py-2">FREQUENCY</th>
                      <th className="py-2">SCALE</th>
                      <th className="py-2">BUDGET</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1F7]/60">
                    {adminQuery.data.overview.recentGpuRequests.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 text-[#657187]">{formatUtcShort(r.createdAt)}</td>
                        <td className="py-2">{r.workloadType}</td>
                        <td className="py-2">{r.expectedFrequency}</td>
                        <td className="py-2">{r.requestedComputeScale}</td>
                        <td className="py-2">{r.estimatedBudget}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </AppWorkspaceShell>
  );
}
