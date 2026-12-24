import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { Button, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatUsdgMinor, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

const ALL_SCOPES = [
  "markets:read",
  "research:run",
  "jobs:read",
  "jobs:write",
];

export function AgentsWorkspacePage() {
  const { sessionToken } = useWorkspaceStore();
  const queryClient = useQueryClient();

  /* Create Agent Profile */
  const [agentName, setAgentName] = useState("Momentum Research Agent");
  const [agentFramework, setAgentFramework] = useState<
    "openclaw" | "python" | "langchain" | "mcp" | "custom"
  >("openclaw");
  const [agentDesc, setAgentDesc] = useState(
    "Autonomous strategy tester and parameter optimizer."
  );

  /* Create Scoped API Key */
  const [keyName, setKeyName] = useState("OpenClaw Production Key");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "markets:read",
    "research:run",
    "jobs:read",
    "jobs:write",
  ]);
  const [perJobLimitUsdg, setPerJobLimitUsdg] = useState("2.00");
  const [dailyBudgetUsdg, setDailyBudgetUsdg] = useState("10.00");
  const [issuedSecretOnce, setIssuedSecretOnce] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agentsQuery = useQuery({
    queryKey: ["agents-dashboard", sessionToken],
    queryFn: () =>
      apiFetch<{
        agents: Array<{
          id: string;
          name: string;
          description: string;
          framework: string;
          createdAt: string;
        }>;
        apiKeys: Array<{
          id: string;
          name: string;
          keyPrefix: string;
          scopes: string[];
          perJobLimitMinorUnits: number;
          dailyBudgetMinorUnits: number;
          revokedAt: string | null;
          lastUsedAt: string | null;
          createdAt: string;
        }>;
        usage: Array<{
          id: string;
          operation: string;
          provider: string;
          billedAmountMinorUnits: number;
          createdAt: string;
        }>;
      }>("/api/v1/agents"),
    enabled: Boolean(sessionToken),
  });

  function toggleScope(scope: string) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/agents", {
        method: "POST",
        body: JSON.stringify({
          name: agentName,
          description: agentDesc,
          framework: agentFramework,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ["agents-dashboard"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create agent profile.");
    }
  }

  async function handleIssueApiKey(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIssuedSecretOnce(null);
    try {
      const res = await apiFetch<{
        plaintextKey: string;
      }>("/api/v1/api-keys", {
        method: "POST",
        body: JSON.stringify({
          name: keyName,
          scopes: selectedScopes,
          perJobLimitUsdg,
          dailyBudgetUsdg,
        }),
      });
      setIssuedSecretOnce(res.plaintextKey);
      await queryClient.invalidateQueries({ queryKey: ["agents-dashboard"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate API key.");
    }
  }

  async function handleRevokeKey(id: string) {
    await apiFetch(`/api/v1/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" });
    await queryClient.invalidateQueries({ queryKey: ["agents-dashboard"] });
  }

  return (
    <AppWorkspaceShell
      title="External Agents & Scoped API Keys"
      subtitle="Provision bounded, revocable API credentials for OpenClaw, MCP, LangChain, and Python trading agents"
    >
      {!sessionToken ? (
        <Panel title="Wallet Authentication Required">
          <div className="py-10 text-center text-xs text-[#657187]">
            Connect and verify your EVM wallet signature in the top bar to register agent profiles and generate scoped API keys.
          </div>
        </Panel>
      ) : (
        <div className="space-y-6">
          <TierErrorBanner message={error} />

          {issuedSecretOnce && (
            <div className="p-4 bg-[#061525] text-[#F4F8FF] border border-[#2449F5] rounded-[4px] space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-[#91D5FF]">
                <span>NEW SCOPED API KEY (DISPLAYED ONLY ONCE)</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(issuedSecretOnce);
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#2449F5] text-white rounded-[2px] cursor-pointer"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSecret ? "Copied" : "Copy Secret"}</span>
                </button>
              </div>
              <div className="p-2.5 bg-[#030B14] border border-[#102B50] rounded-[2px] font-mono text-xs break-all">
                {issuedSecretOnce}
              </div>
              <p className="text-[11px] text-[#C4E4F9]/75">
                Store this secret immediately. BRINX stores only its SHA-256 digest and prefix in the database.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Agent Profile Form */}
            <Panel title="1. Register Agent Profile">
              <form onSubmit={handleCreateAgent} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-mono text-[#657187] mb-1">Agent Name</label>
                    <input
                      type="text"
                      required
                      value={agentName}
                      onChange={(e) => setAgentName(e.target.value)}
                      className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px]"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[#657187] mb-1">Framework</label>
                    <select
                      value={agentFramework}
                      onChange={(e) =>
                        setAgentFramework(
                          e.target.value as
                            | "openclaw"
                            | "python"
                            | "langchain"
                            | "mcp"
                            | "custom"
                        )
                      }
                      className="w-full h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono"
                    >
                      <option value="openclaw">OpenClaw</option>
                      <option value="mcp">MCP Client</option>
                      <option value="python">Python SDK</option>
                      <option value="langchain">LangChain</option>
                      <option value="custom">Custom HTTP</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Description</label>
                  <input
                    type="text"
                    value={agentDesc}
                    onChange={(e) => setAgentDesc(e.target.value)}
                    className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px]"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Agent Profile</span>
                </Button>
              </form>

              {(agentsQuery.data?.agents.length ?? 0) > 0 && (
                <div className="mt-4 pt-3 border-t border-[#E4E9F2] space-y-2 text-xs">
                  {agentsQuery.data!.agents.map((ag) => (
                    <div
                      key={ag.id}
                      className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2">
                        <Bot className="w-3.5 h-3.5 text-[#2449F5]" />
                        <span className="font-semibold">{ag.name}</span>
                      </div>
                      <StatusBadge label={ag.framework} tone="cobalt" />
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            {/* Scoped API Key Generator */}
            <Panel title="2. Issue Scoped API Key & Budget Caps">
              <form onSubmit={handleIssueApiKey} className="space-y-3 text-xs">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Key Label</label>
                  <input
                    type="text"
                    required
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px]"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">Permission Scopes</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_SCOPES.map((sc) => {
                      const active = selectedScopes.includes(sc);
                      return (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => toggleScope(sc)}
                          className={`px-2 py-1 font-mono text-[11px] rounded-[2px] border cursor-pointer ${
                            active
                              ? "bg-[#2449F5] text-white border-[#2449F5]"
                              : "bg-[#F5F7FC] text-[#657187] border-[#E4E9F2]"
                          }`}
                        >
                          {sc}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-mono text-[#657187] mb-1">
                      Per-Job Limit (USDG)
                    </label>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      value={perJobLimitUsdg}
                      onChange={(e) => setPerJobLimitUsdg(e.target.value)}
                      className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[#657187] mb-1">
                      Daily Budget (USDG)
                    </label>
                    <input
                      type="number"
                      step={1}
                      min={0}
                      value={dailyBudgetUsdg}
                      onChange={(e) => setDailyBudgetUsdg(e.target.value)}
                      className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px] font-mono"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={selectedScopes.length === 0}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Generate Scoped API Key</span>
                </Button>
              </form>
            </Panel>
          </div>

          {/* Issued API Keys Table */}
          <Panel title="Active & Revoked API Keys">
            {(agentsQuery.data?.apiKeys.length ?? 0) === 0 ? (
              <div className="py-6 text-center text-xs text-[#657187]">
                No API keys generated yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#E4E9F2] text-[#657187]">
                      <th className="py-2">NAME</th>
                      <th className="py-2">PREFIX</th>
                      <th className="py-2">SCOPES</th>
                      <th className="py-2 text-right">PER-JOB CAP</th>
                      <th className="py-2 text-right">DAILY CAP</th>
                      <th className="py-2 text-right">STATUS</th>
                      <th className="py-2 text-right">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1F7]/60">
                    {agentsQuery.data!.apiKeys.map((k) => (
                      <tr key={k.id}>
                        <td className="py-2.5 font-sans font-medium">{k.name}</td>
                        <td className="py-2.5 text-[#657187]">{k.keyPrefix}...</td>
                        <td className="py-2.5 text-[11px]">{k.scopes.join(", ")}</td>
                        <td className="py-2.5 text-right">
                          {formatUsdgMinor(k.perJobLimitMinorUnits)}
                        </td>
                        <td className="py-2.5 text-right">
                          {formatUsdgMinor(k.dailyBudgetMinorUnits)}
                        </td>
                        <td className="py-2.5 text-right">
                          <StatusBadge
                            label={k.revokedAt ? "REVOKED" : "ACTIVE"}
                            tone={k.revokedAt ? "negative" : "positive"}
                          />
                        </td>
                        <td className="py-2.5 text-right">
                          {!k.revokedAt && (
                            <button
                              type="button"
                              onClick={() => handleRevokeKey(k.id)}
                              className="inline-flex items-center gap-1 text-[#DC2626] hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {/* Usage Records */}
          <Panel title="Metered Compute Usage Ledger">
            {(agentsQuery.data?.usage.length ?? 0) === 0 ? (
              <div className="py-6 text-center text-xs text-[#657187]">
                No metered compute usage records yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#E4E9F2] text-[#657187]">
                      <th className="py-2">TIMESTAMP</th>
                      <th className="py-2">OPERATION</th>
                      <th className="py-2">PROVIDER</th>
                      <th className="py-2 text-right">BILLED AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1F7]/60">
                    {agentsQuery.data!.usage.slice(0, 20).map((u) => (
                      <tr key={u.id}>
                        <td className="py-2 text-[#657187]">{formatUtcShort(u.createdAt)}</td>
                        <td className="py-2">{u.operation}</td>
                        <td className="py-2">{u.provider}</td>
                        <td className="py-2 text-right">
                          {formatUsdgMinor(u.billedAmountMinorUnits)}
                        </td>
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
