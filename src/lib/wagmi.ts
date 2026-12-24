import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  metaMaskWallet,
  rabbyWallet,
  walletConnectWallet,
  injectedWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { robinhoodChain, robinhoodTestnet } from "./chains";

const wcProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim() || "";

const connectors = wcProjectId
  ? connectorsForWallets(
      [
        {
          groupName: "Supported EVM Wallets",
          wallets: [metaMaskWallet, rabbyWallet, walletConnectWallet, injectedWallet],
        },
      ],
      {
        appName: "BRINX",
        projectId: wcProjectId,
      }
    )
  : [injected()];

export const wagmiConfig = createConfig({
  chains: [robinhoodTestnet, robinhoodChain],
  connectors,
  transports: {
    [robinhoodTestnet.id]: http("https://rpc.testnet.chain.robinhood.com"),
    [robinhoodChain.id]: http("https://rpc.mainnet.chain.robinhood.com"),
  },
  ssr: false,
});
