import React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FlaskConical, FolderKanban, Sliders } from "lucide-react";
import type { StrategyDefinition } from "@girnt/strategy-schema";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { Button, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

export function StrategiesListPage() {
  const navigate = useNavigate();
  const { sessionToken } = useWorkspaceStore();

  const strategiesQuery = useQuery({
    queryKey: ["my-strategies", sessionToken],
    queryFn: () =>
      apiFetch<{
        strategies: Array<{
          id: string;
          name: string;
          description: string;
          visibility: string;
          currentVersion: number;
          updatedAt: string;
        }>;
      }>("/api/v1/strategies"),
    enabled: Boolean(sessionToken),
  });

  return (
    <AppWorkspaceShell
      title="My Strategies"
      subtitle="Immutable versioned strategy definitions and cryptographic SHA-256 rule hashes"
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="text-xs text-[#657187]">
            Every modification creates a new reproducible strategy version.
          </div>
          <Button variant="primary" size="sm" onClick={() => navigate("/app/lab")}>
            <FlaskConical className="w-3.5 h-3.5" />
            <span>New Strategy in Lab</span>
          </Button>
        </div>

        <Panel title="Saved Strategy Registry">
          {!sessionToken ? (
            <div className="py-10 text-center text-xs text-[#657187] space-y-2">
              <p>Connect and authenticate your EVM wallet to view and persist private strategies.</p>
            </div>
          ) : strategiesQuery.isLoading ? (
            <div className="py-10 text-center text-xs font-mono text-[#657187]">
              Loading strategies...
            </div>
          ) : (strategiesQuery.data?.strategies.length ?? 0) === 0 ? (
            <div className="py-10 text-center text-xs text-[#657187] space-y-3">
              <FolderKanban className="w-6 h-6 text-[#2449F5] mx-auto" />
              <div className="font-medium text-[#10172B]">No strategies saved yet</div>
              <p>Design a rule set in Strategy Lab and click Save to store versioned definitions.</p>
              <Link
                to="/app/lab"
                className="inline-flex items-center gap-1 font-mono text-[#2449F5] hover:underline"
              >
                Open Strategy Lab <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4E9F2] font-mono text-[#657187]">
                    <th className="py-2.5">NAME</th>
                    <th className="py-2.5">VISIBILITY</th>
                    <th className="py-2.5">CURRENT VERSION</th>
                    <th className="py-2.5">UPDATED</th>
                    <th className="py-2.5 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F7]/70">
                  {strategiesQuery.data!.strategies.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F5F7FC]">
                      <td className="py-3">
                        <Link
                          to={`/app/strategies/${s.id}`}
                          className="font-semibold text-[#10172B] hover:text-[#2449F5]"
                        >
                          {s.name}
                        </Link>
                        <div className="text-[#657187] truncate max-w-md">{s.description}</div>
                      </td>
                      <td className="py-3">
                        <StatusBadge
                          label={s.visibility}
                          tone={s.visibility === "public" ? "positive" : "neutral"}
                        />
                      </td>
                      <td className="py-3 font-mono">v{s.currentVersion}</td>
                      <td className="py-3 font-mono text-[#657187]">
                        {formatUtcShort(s.updatedAt)}
                      </td>
                      <td className="py-3 text-right">
                        <Link
                          to={`/app/strategies/${s.id}`}
                          className="font-mono text-[#2449F5] hover:underline"
                        >
                          Inspect Versions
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

export function StrategyDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { setActiveStrategy } = useWorkspaceStore();

  const detailQuery = useQuery({
    queryKey: ["strategy-detail", id],
    queryFn: () =>
      apiFetch<{
        strategy: {
          id: string;
          name: string;
          description: string;
          visibility: string;
          currentVersion: number;
          updatedAt: string;
        };
        versions: Array<{
          id: string;
          version: number;
          definitionHash: string;
          strategyDefinition: StrategyDefinition;
          createdAt: string;
        }>;
      }>(`/api/v1/strategies/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  });

  const latestVersion = detailQuery.data?.versions[detailQuery.data.versions.length - 1];

  return (
    <AppWorkspaceShell
      title={detailQuery.data?.strategy.name || "Strategy Inspector"}
      subtitle={`Strategy ID: ${id}`}
    >
      {detailQuery.isLoading ? (
        <div className="py-12 text-center text-xs font-mono text-[#657187]">
          Loading strategy versions...
        </div>
      ) : detailQuery.isError || !detailQuery.data ? (
        <Panel title="Strategy Not Found">
          <p className="text-xs text-[#657187]">
            This strategy does not exist or belongs to another wallet session.
          </p>
        </Panel>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E9F2] rounded-[4px] p-5">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold">{detailQuery.data.strategy.name}</h1>
                <StatusBadge label={`v${detailQuery.data.strategy.currentVersion}`} tone="cobalt" />
              </div>
              <p className="mt-1 text-xs text-[#657187]">
                {detailQuery.data.strategy.description}
              </p>
            </div>

            {latestVersion && (
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setActiveStrategy(
                      latestVersion.strategyDefinition,
                      detailQuery.data!.strategy.id
                    );
                    navigate("/app/lab");
                  }}
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Open in Strategy Lab</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setActiveStrategy(
                      latestVersion.strategyDefinition,
                      detailQuery.data!.strategy.id
                    );
                    navigate("/app/optimizer");
                  }}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Optimize Parameters</span>
                </Button>
              </div>
            )}
          </div>

          <Panel title="Version History & Definition Hashes">
            <div className="space-y-3">
              {detailQuery.data.versions
                .slice()
                .reverse()
                .map((v) => (
                  <div
                    key={v.id}
                    className="p-4 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-semibold text-[#10172B]">Version v{v.version}</span>
                      <span className="text-[#657187]">SHA-256: {v.definitionHash}</span>
                      <span className="text-[#657187]">{formatUtcShort(v.createdAt)}</span>
                    </div>
                    <pre className="p-3 bg-white border border-[#E4E9F2] rounded-[2px] text-[11px] font-mono overflow-x-auto max-h-56">
                      {JSON.stringify(v.strategyDefinition, null, 2)}
                    </pre>
                  </div>
                ))}
            </div>
          </Panel>
        </div>
      )}
    </AppWorkspaceShell>
  );
}
