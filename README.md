# Transaction Bonus Tracker

A simple and secure solution for tracking blockchain transactions to your wallet addresses without relying on frontend confirmations or smart contracts.

## Problem

When you need to track transactions for bonus distribution or payment verification, relying on frontend-to-backend confirmations after successful transactions is not secure. This repository provides a safe way to monitor transactions directly on-chain.

## Solution

This solution tracks transactions to your wallet addresses for:

-  **Solana (SOL)** - using direct node monitoring
-  **Ethereum (ETH) / Binance Smart Chain (BSC)** - using Moralis webhooks (free tier available)

All transactions are saved to `data.json` with sender address, amount, currency, network, and transaction hash. You can easily customize this solution by connecting your own database or modifying the `saveTransactionToFile` function in the code to suit your needs.

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Environment Variables

Create a `.env` file in the root directory:

```env
SOL_RECIPIENT_ADDRESS=your_solana_wallet_address
RPC_URL=https://mainnet.helius-rpc.com/?api-key=your_api_key
EVM_RECIPIENT_ADDRESS=your_evm_wallet_address
MORALIS_STREAM_ID=your_moralis_stream_id
```

### 3. Moralis Setup

1. Register at [https://admin.moralis.com/](https://admin.moralis.com/)
2. Create a new Stream for your wallet address
3. Configure the webhook URL to point to your server endpoint: `http://your-domain:4000/moralis`
4. Copy the Stream ID to your `.env` file

**Note:** For webhook to work, you need a public domain. Use a production server or tunneling service (like ngrok) for local testing.

## Usage

### Start Solana Transaction Monitor

```bash
npm run start-sol
```

### Start EVM Webhook Server

```bash
npm start
```

The server will run on port 4000 by default. Make sure to configure your Moralis webhook URL accordingly.

## How It Works

-  **Solana**: Monitors wallet and token accounts directly via RPC connection
-  **EVM (ETH/BSC)**: Receives webhook notifications from Moralis when transactions occur
-  All transactions are saved to `data.json` with duplicate detection
-  Small transactions below minimum thresholds are filtered out

## Transaction Data Format

Transactions are saved in `data.json`:

```json
{
   "transactions": [
      {
         "from": "wallet_address",
         "amount": 0.1,
         "currency": "SOL",
         "network": "SOL",
         "timestamp": "2024-01-01T00:00:00.000Z",
         "transactionHash": "tx_hash"
      }
   ]
}
```
