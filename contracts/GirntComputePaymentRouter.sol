// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/**
 * @title GirntComputePaymentRouter
 * @notice Minimal non-custodial per-quote payment contract for USDG on Robinhood Chain.
 *         Transfers exact quote amounts directly to the configured treasury without holding balances,
 *         while binding each settlement to a unique quoteId and workloadHash to prevent replay.
 *
 *         NOTE: Do not deploy to Robinhood Chain Mainnet (4663) until formal security review is completed.
 */
contract GirntComputePaymentRouter {
    address public immutable paymentToken;
    address public treasury;
    address public owner;

    mapping(bytes32 => bool) public settledQuotes;

    event QuoteSettled(
        bytes32 indexed quoteId,
        bytes32 indexed workloadHash,
        address indexed payer,
        address treasuryRecipient,
        uint256 amountMinorUnits
    );

    event TreasuryUpdated(address indexed previousTreasury, address indexed nextTreasury);

    error Unauthorized();
    error InvalidAddress();
    error InvalidAmount();
    error QuoteExpired();
    error QuoteAlreadySettled();
    error TokenTransferFailed();

    constructor(address _paymentToken, address _treasury) {
        if (_paymentToken == address(0) || _treasury == address(0)) revert InvalidAddress();
        paymentToken = _paymentToken;
        treasury = _treasury;
        owner = msg.sender;
    }

    function payForQuote(
        bytes32 quoteId,
        bytes32 workloadHash,
        uint256 amountMinorUnits,
        uint256 expiresAtUnix
    ) external {
        if (amountMinorUnits == 0) revert InvalidAmount();
        if (block.timestamp > expiresAtUnix) revert QuoteExpired();
        if (settledQuotes[quoteId]) revert QuoteAlreadySettled();

        settledQuotes[quoteId] = true;

        bool ok = IERC20Minimal(paymentToken).transferFrom(msg.sender, treasury, amountMinorUnits);
        if (!ok) revert TokenTransferFailed();

        emit QuoteSettled(quoteId, workloadHash, msg.sender, treasury, amountMinorUnits);
    }

    function setTreasury(address nextTreasury) external {
        if (msg.sender != owner) revert Unauthorized();
        if (nextTreasury == address(0)) revert InvalidAddress();
        address prev = treasury;
        treasury = nextTreasury;
        emit TreasuryUpdated(prev, nextTreasury);
    }
}
