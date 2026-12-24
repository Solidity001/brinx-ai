import { defineChain, parseAbi } from "viem";

export const robinhoodChain = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.mainnet.chain.robinhood.com"],
    },
  },
  blockExplorers: {
    default: {
      name: "Robinhood Chain Explorer",
      url: "https://robinhoodchain.blockscout.com",
    },
  },
  testnet: false,
});

export const robinhoodTestnet = defineChain({
  id: 46630,
  name: "Robinhood Chain Testnet",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.testnet.chain.robinhood.com"],
    },
  },
  blockExplorers: {
    default: {
      name: "Robinhood Testnet Explorer",
      url: "https://explorer.testnet.chain.robinhood.com",
    },
  },
  testnet: true,
});

export const robinhoodChainMainnet = robinhoodChain;
export const robinhoodChainTestnet = robinhoodTestnet;

export const USDG_MAINNET_CONTRACT = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
export const USDG_MAINNET_ADDRESS = USDG_MAINNET_CONTRACT;
export const USDG_DECIMALS = 6;

export const ERC20_BALANCE_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function transfer(address to, uint256 value) returns (bool)",
]);

export function getExplorerTxUrl(chainId: number, txHash: string): string {
  const base =
    chainId === 4663
      ? robinhoodChain.blockExplorers.default.url
      : robinhoodTestnet.blockExplorers.default.url;
  return `${base}/tx/${txHash}`;
}

export function getExplorerAddressUrl(chainId: number, address: string): string {
  const base =
    chainId === 4663
      ? robinhoodChain.blockExplorers.default.url
      : robinhoodTestnet.blockExplorers.default.url;
  return `${base}/address/${address}`;
}
