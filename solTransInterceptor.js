import { Connection, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import fs from 'fs/promises';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

const RECIPIENT_WALLET = process.env.SOL_RECIPIENT_ADDRESS;
const mainnetUrl = process.env.RPC_URL;
const DATA_FILE = path.join(process.cwd(), 'data.json');

// Minimum SOL amount to save (0.001 SOL)
const MIN_SOL_AMOUNT = 0.001;

// SPL tokens to monitor
const TOKENS = {
   USDT: {
      mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      decimals: 6,
      symbol: 'USDT'
   },
   USDC: {
      mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      decimals: 6,
      symbol: 'USDC'
   }
};

const connectionConfig = {
   commitment: 'confirmed',
   confirmTransactionInitialTimeout: 60000,
   wsEndpoint: mainnetUrl.replace('https', 'wss')
};

// Function to save transaction data to data.json
async function saveTransactionToFile(transactionData) {
   try {
      let data = {};

      // Read existing data if file exists
      try {
         const fileContent = await fs.readFile(DATA_FILE, 'utf-8');
         data = JSON.parse(fileContent);
      } catch (error) {
         // File doesn't exist or is empty, start with empty object
         data = {};
      }

      // Add transaction data
      if (!data.transactions) {
         data.transactions = [];
      }

      data.transactions.push({
         from: transactionData.from,
         amount: transactionData.amount,
         currency: transactionData.currency,
         timestamp: new Date().toISOString(),
         transactionHash: transactionData.transactionHash
      });

      // Write back to file
      await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
      console.log('Transaction saved to data.json:', transactionData);
   } catch (error) {
      console.error('Error saving transaction to file:', error);
   }
}

// Function to process incoming transaction
async function processIncomingTransaction(signature) {
   try {
      console.log('Processing transaction:', signature);
      const connection = new Connection(mainnetUrl, connectionConfig);
      const transaction = await connection.getTransaction(signature, {
         maxSupportedTransactionVersion: 0
      });

      if (!transaction) {
         console.log('Transaction not found');
         return;
      }

      const accountKeys =
         transaction.transaction.message.staticAccountKeys ||
         transaction.transaction.message.getAccountKeys()?.get();

      if (!accountKeys) {
         console.log('No account keys found in transaction');
         return;
      }

      // Check transaction type
      const isTokenTransaction =
         transaction.meta?.preTokenBalances?.length > 0 ||
         transaction.meta?.postTokenBalances?.length > 0;

      if (isTokenTransaction) {
         console.log('Processing as SPL token transaction');
         await processSplTokenTransfer(transaction, accountKeys);
      } else {
         console.log('Processing as SOL transaction');
         await processSolTransfer(transaction, accountKeys);
      }
   } catch (error) {
      console.error('Error in processIncomingTransaction:', error);
   }
}

async function processSolTransfer(transaction, accountKeys) {
   try {
      const recipientIndex = accountKeys.findIndex(
         (key) => key.toString() === RECIPIENT_WALLET
      );

      if (recipientIndex === -1) return;

      const preBalance = transaction.meta.preBalances[recipientIndex];
      const postBalance = transaction.meta.postBalances[recipientIndex];
      const amount = (postBalance - preBalance) / LAMPORTS_PER_SOL;

      if (amount <= 0) return;

      // Skip very small SOL transactions
      if (amount < MIN_SOL_AMOUNT) {
         console.log(
            `Skipping small SOL transaction: ${amount} SOL (minimum: ${MIN_SOL_AMOUNT} SOL)`
         );
         return;
      }

      const fromWallet = accountKeys[0].toString();

      // Save transaction to data.json
      await saveTransactionToFile({
         from: fromWallet,
         amount: amount,
         currency: 'SOL',
         transactionHash: transaction.transaction.signatures[0]
      });
   } catch (error) {
      console.error('Error in processSolTransfer:', error);
   }
}

async function processSplTokenTransfer(transaction, accountKeys) {
   try {
      const tokenAccounts = transaction.meta.postTokenBalances || [];

      for (const tokenAccount of tokenAccounts) {
         if (tokenAccount.owner !== RECIPIENT_WALLET) continue;

         const mintAddress = tokenAccount.mint;
         const token = Object.entries(TOKENS).find(
            ([_, info]) => info.mint === mintAddress
         );

         if (!token) continue;

         const [tokenName, tokenInfo] = token;
         const preBalance =
            transaction.meta.preTokenBalances.find(
               (b) => b.accountIndex === tokenAccount.accountIndex
            )?.uiTokenAmount.uiAmount || 0;

         const postBalance = tokenAccount.uiTokenAmount.uiAmount;
         const amount = postBalance - preBalance;

         if (amount <= 0) continue;

         const fromWallet = accountKeys[0].toString();

         // Save transaction to data.json
         await saveTransactionToFile({
            from: fromWallet,
            amount: amount,
            currency: tokenName,
            transactionHash: transaction.transaction.signatures[0]
         });
      }
   } catch (error) {
      console.error('Error in processSplTokenTransfer:', error);
   }
}

const startSolTransactionMonitoring = () => {
   console.log('🚀 Starting transaction monitoring...');
   console.log('📱 Monitoring wallet:', RECIPIENT_WALLET);

   // Display configured tokens information
   console.log('💱 Configured tokens:');
   Object.entries(TOKENS).forEach(([name, info]) => {
      console.log(
         `  - ${name} (${info.symbol}): ${info.mint} (${info.decimals} decimals)`
      );
   });

   console.log('🌐 RPC URL:', mainnetUrl);

   const connection = new Connection(mainnetUrl, connectionConfig);

   // Monitor main SOL account
   const solSubscription = connection.onAccountChange(
      new PublicKey(RECIPIENT_WALLET),
      async (accountInfo, context) => {
         console.log('\n💰 SOL account changed:', {
            slot: context.slot,
            lamports: accountInfo.lamports
         });

         // Get latest transaction for this account
         const signatures = await connection.getSignaturesForAddress(
            new PublicKey(RECIPIENT_WALLET),
            { limit: 1 }
         );

         if (signatures && signatures[0]) {
            await processIncomingTransaction(signatures[0].signature);
         }
      },
      'confirmed'
   );

   // Monitor token accounts
   const monitorTokenAccount = async (tokenMint, walletAddress, label = '') => {
      try {
         // Get all token accounts for the wallet
         const { value: allTokenAccounts } =
            await connection.getParsedTokenAccountsByOwner(
               new PublicKey(walletAddress),
               {
                  programId: new PublicKey(
                     'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
                  )
               }
            );

         if (!allTokenAccounts || allTokenAccounts.length === 0) {
            console.log(
               `⚠️ No token accounts found for wallet. Token account for ${label} will be created on first transfer.`
            );
            return null;
         }

         // Find token account that matches our token mint
         const tokenAccount = allTokenAccounts.find((account) => {
            const mint = account.account?.data?.parsed?.info?.mint;
            return mint === tokenMint;
         });

         if (tokenAccount) {
            const tokenAccountPubkey = tokenAccount.pubkey;
            console.log(
               `📈 Monitoring ${label} token account: ${tokenAccountPubkey.toString()}`
            );

            return connection.onAccountChange(
               tokenAccountPubkey,
               async (accountInfo, context) => {
                  console.log(`\n💎 Token account changed (${label}):`, {
                     slot: context.slot,
                     mint: tokenMint,
                     wallet: walletAddress
                  });

                  // Get latest transaction
                  const signatures = await connection.getSignaturesForAddress(
                     tokenAccountPubkey,
                     { limit: 1 }
                  );

                  if (signatures && signatures[0]) {
                     await processIncomingTransaction(signatures[0].signature);
                  }
               },
               'confirmed'
            );
         } else {
            console.log(
               `⚠️ No token account found for ${label} (${tokenMint}). Token account will be created on first transfer.`
            );
            // Log available token accounts for debugging
            if (allTokenAccounts.length > 0) {
               console.log(
                  `   Available token accounts:`,
                  allTokenAccounts.map((acc) => ({
                     mint: acc.account?.data?.parsed?.info?.mint,
                     pubkey: acc.pubkey.toString()
                  }))
               );
            }
            return null;
         }
      } catch (error) {
         console.error(`Error setting up ${label} token monitoring:`, error);
         return null;
      }
   };

   // Start monitoring token accounts
   const monitoringPromises = [
      monitorTokenAccount(TOKENS.USDC.mint, RECIPIENT_WALLET, 'usdc'),
      monitorTokenAccount(TOKENS.USDT.mint, RECIPIENT_WALLET, 'usdt')
   ];

   Promise.all(monitoringPromises).then((subscriptions) => {
      const [usdc, usdt] = subscriptions;

      console.log('✅ Monitoring active with subscriptions:', {
         sol: solSubscription,
         usdc: usdc,
         usdt: usdt
      });
   });

   // Connection check every 5 minutes
   setInterval(async () => {
      try {
         const blockHeight = await connection.getBlockHeight();
         console.log('🔗 Connection active, block:', blockHeight);
      } catch (error) {
         console.error('❌ Connection check failed:', error);
      }
   }, 5 * 60 * 1000);
};

// Handle process shutdown
process.on('SIGINT', () => {
   console.log('Stopping transaction monitoring...');
   process.exit();
});

// Start monitoring
startSolTransactionMonitoring();
