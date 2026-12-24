import React, { useEffect, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSignMessage, useSwitchChain } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { CheckCircle2, KeyRound, Loader2, LogOut, Wallet } from "lucide-react";
import { apiFetch, trackProductEvent } from "@/lib/api";
import { shortenAddress } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";
import { robinhoodTestnet } from "@/lib/chains";

export function WalletAuthControl({ compact = false }: { compact?: boolean }) {
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connectAsync } = useConnect();
  const { disconnect } = useDisconnect();
  const { signMessageAsync } = useSignMessage();
  const { switchChainAsync } = useSwitchChain();
  const { openConnectModal } = useConnectModal();

  const {
    sessionToken,
    authenticatedAddress,
    setSession,
    clearSession,
  } = useWorkspaceStore();

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  /* Invalidate session automatically if connected wallet switches to a different address */
  useEffect(() => {
    if (
      isConnected &&
      address &&
      authenticatedAddress &&
      address.toLowerCase() !== authenticatedAddress.toLowerCase()
    ) {
      clearSession();
      apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    }
  }, [address, authenticatedAddress, clearSession, isConnected]);

  /* Hydrate verified profile on mount when sessionToken exists */
  useEffect(() => {
    if (!sessionToken) return;
    apiFetch<{
      authenticated: boolean;
      role?: "user" | "admin";
      profile?: { id: string; displayName: string | null } | null;
      wallets?: Array<{ address: string }>;
    }>("/api/v1/auth/me")
      .then((data) => {
        if (!data.authenticated || !data.profile) {
          clearSession();
        } else {
          setSession({
            token: sessionToken,
            address: data.wallets?.[0]?.address ?? authenticatedAddress,
            userId: data.profile.id,
            role: data.role ?? "user",
            displayName: data.profile.displayName,
          });
        }
      })
      .catch(() => {});
  }, [authenticatedAddress, clearSession, sessionToken, setSession]);

  const isSignedAuthenticated = Boolean(
    sessionToken &&
      authenticatedAddress &&
      (!isConnected || !address || address.toLowerCase() === authenticatedAddress.toLowerCase())
  );

  async function handleConnectWallet() {
    setErrorMsg(null);
    trackProductEvent("wallet_connect_clicked");
    if (openConnectModal) {
      openConnectModal();
      return;
    }
    const first = connectors[0];
    if (!first) {
      setErrorMsg("No EVM browser wallet detected. Install MetaMask or Rabby.");
      return;
    }
    try {
      await connectAsync({ connector: first });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Wallet connection cancelled.");
    }
  }

  async function handleSignAuthenticate() {
    if (!address) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const activeChain = chainId || robinhoodTestnet.id;
      const nonceRes = await apiFetch<{
        nonce: string;
        message: string;
        expiresAt: string;
      }>("/api/v1/auth/nonce", {
        method: "POST",
        body: JSON.stringify({
          address,
          chainId: activeChain,
        }),
      });

      const signature = await signMessageAsync({
        message: nonceRes.message,
      });

      const verifyRes = await apiFetch<{
        token: string;
        profile: { id: string; displayName: string | null; role: "user" | "admin" };
        wallet: { address: string; chainId: number };
      }>("/api/v1/auth/verify", {
        method: "POST",
        body: JSON.stringify({
          address,
          chainId: activeChain,
          nonce: nonceRes.nonce,
          message: nonceRes.message,
          signature,
        }),
      });

      setSession({
        token: verifyRes.token,
        address: verifyRes.wallet.address,
        userId: verifyRes.profile.id,
        role: verifyRes.profile.role,
        displayName: verifyRes.profile.displayName,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Signature verification failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    clearSession();
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    if (isConnected) {
      disconnect();
    }
  }

  if (!isConnected && !isSignedAuthenticated) {
    return (
      <div className="inline-flex flex-col items-end">
        <button
          type="button"
          onClick={handleConnectWallet}
          className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium whitespace-nowrap bg-[#2449F5] text-[#F4F8FF] hover:bg-[#1D3DE0] rounded-[3px] cursor-pointer transition-colors"
        >
          <Wallet className="w-3.5 h-3.5 shrink-0" />
          Connect Wallet
        </button>
        {errorMsg && !compact && (
          <span className="text-[11px] text-[#DC2626] mt-1 max-w-xs text-right">
            {errorMsg}
          </span>
        )}
      </div>
    );
  }

  if (isConnected && !isSignedAuthenticated) {
    return (
      <div className="inline-flex items-center gap-2">
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-mono border border-[#E4E9F2] bg-white text-[#657187] rounded-[3px]">
          {shortenAddress(address)}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={handleSignAuthenticate}
          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium bg-[#2449F5] text-[#F4F8FF] hover:bg-[#1C3CD0] rounded-[3px] cursor-pointer disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
          Verify Signature
        </button>
        <button
          type="button"
          onClick={() => disconnect()}
          title="Disconnect wallet"
          className="inline-flex items-center justify-center w-8 h-8 border border-[#E4E9F2] bg-white text-[#657187] hover:text-[#10172B] rounded-[3px] cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const wrongNetwork =
    isConnected && chainId !== undefined && chainId !== 4663 && chainId !== 46630;

  return (
    <div className="inline-flex items-center gap-2">
      {wrongNetwork && switchChainAsync && (
        <button
          type="button"
          onClick={() => switchChainAsync({ chainId: robinhoodTestnet.id }).catch(() => {})}
          className="h-8 px-2.5 text-[11px] font-mono bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/40 rounded-[3px] cursor-pointer"
        >
          Switch to Robinhood Chain
        </button>
      )}
      <span className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-mono bg-white border border-[#E4E9F2] text-[#10172B] rounded-[3px]">
        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
        {shortenAddress(authenticatedAddress ?? address)}
      </span>
      <button
        type="button"
        onClick={handleLogout}
        title="Sign out"
        className="inline-flex items-center justify-center w-8 h-8 border border-[#E4E9F2] bg-white text-[#657187] hover:text-[#DC2626] rounded-[3px] cursor-pointer"
      >
        <LogOut className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
