import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const router = express.Router();
const PRESALE_WALLET = process.env.EVM_RECIPIENT_ADDRESS;
const VALID_STREAM_ID = process.env.MORALIS_STREAM_ID;
const DATA_FILE = path.join(process.cwd(), 'data.json');

// Minimum amounts to save (in native currency)
const MIN_ETH_AMOUNT = 0.00001;
const MIN_BNB_AMOUNT = 0.00001;
const MIN_STABLE_COIN_AMOUNT = 0.01;

function getNetworkByChainId(chainId) {
   switch (chainId) {
      case '0x1':
         return 'ETH';
      case '0x38':
         return 'BSC';
      default:
         return 'UNKNOWN';
   }
}

function formatAmount(value, decimals = 18) {
   return parseFloat(value) / Math.pow(10, decimals);
}

function validateStreamId(req, res, next) {
   const { streamId } = req.body;
   if (streamId !== VALID_STREAM_ID) {
      console.error('Invalid stream ID:', streamId);
      return res
         .status(403)
         .json({ success: false, error: 'Invalid stream ID' });
   }
   next();
}

async function transactionExists(transactionHash) {
   try {
      const fileContent = await fs.readFile(DATA_FILE, 'utf-8');
      const data = JSON.parse(fileContent);

      if (!data.transactions || !Array.isArray(data.transactions)) {
         return false;
      }

      return data.transactions.some(
         (tx) => tx.transactionHash === transactionHash
      );
   } catch (error) {
      // File doesn't exist or is empty, transaction doesn't exist
      return false;
   }
}

async function saveTransactionToFile(transactionData) {
   try {
      const exists = await transactionExists(transactionData.transactionHash);
      if (exists) {
         console.log(
            `Transaction ${transactionData.transactionHash} already exists, skipping duplicate`
         );
         return false;
      }

      let data = {};

      try {
         const fileContent = await fs.readFile(DATA_FILE, 'utf-8');
         data = JSON.parse(fileContent);
      } catch (error) {
         data = {};
      }

      if (!data.transactions) {
         data.transactions = [];
      }

      data.transactions.push({
         from: transactionData.from,
         amount: transactionData.amount,
         currency: transactionData.currency,
         network: transactionData.network,
         timestamp: new Date().toISOString(),
         transactionHash: transactionData.transactionHash
      });

      await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
      console.log('Transaction saved to data.json:', transactionData);
      return true;
   } catch (error) {
      console.error('Error saving transaction to file:', error);
      return false;
   }
}

router.post('/moralis', express.json(), validateStreamId, async (req, res) => {
   try {
      const { body } = req;

      // Check if PRESALE_WALLET is configured
      if (!PRESALE_WALLET) {
         console.error(
            '[Moralis Webhook] EVM_RECIPIENT_ADDRESS is not set in environment variables'
         );
         return res
            .status(500)
            .json({ success: false, error: 'Server configuration error' });
      }

      console.log('[Moralis Webhook] Received webhook data:', {
         streamId: body.streamId,
         chainId: body.chainId,
         hasTransactions: !!body.txs && body.txs.length > 0,
         hasERC20: !!body.erc20Transfers && body.erc20Transfers.length > 0
      });

      const network = getNetworkByChainId(body.chainId);

      // Process native transactions (ETH/BNB)
      if (body.txs && body.txs.length > 0) {
         console.log(
            `[Moralis Webhook] Processing ${body.txs.length} native transactions`
         );
         for (const tx of body.txs) {
            if (!tx.toAddress) {
               console.log(
                  '[Moralis Webhook] Missing toAddress in transaction',
                  { tx: JSON.stringify(tx, null, 2) }
               );
               continue;
            }

            if (
               tx.toAddress.toLowerCase() === PRESALE_WALLET.toLowerCase() &&
               tx.value !== '0'
            ) {
               const amount = formatAmount(tx.value);
               const currency = network === 'BSC' ? 'BNB' : 'ETH';

               const status =
                  tx.receiptStatus === '1'
                     ? 'confirmed'
                     : tx.receiptStatus === '0'
                     ? 'failed'
                     : 'pending';

               if (status !== 'confirmed') {
                  continue;
               }

               const minAmount =
                  network === 'BSC' ? MIN_BNB_AMOUNT : MIN_ETH_AMOUNT;
               if (amount < minAmount) {
                  console.log(
                     `Skipping small ${currency} transaction: ${amount} ${currency} (minimum: ${minAmount} ${currency})`
                  );
                  continue;
               }

               await saveTransactionToFile({
                  from: tx.fromAddress,
                  amount: amount,
                  currency: currency,
                  network: network,
                  transactionHash: tx.hash
               });
            }
         }
      }

      // Process ERC20 transactions (USDT/USDC)
      if (body.erc20Transfers && body.erc20Transfers.length > 0) {
         console.log(
            `[Moralis Webhook] Processing ${body.erc20Transfers.length} ERC20 transfers`
         );
         for (const transfer of body.erc20Transfers) {
            if (!transfer.to) {
               console.log(
                  '[Moralis Webhook] Missing transfer.to in ERC20 transfer',
                  { transfer: JSON.stringify(transfer, null, 2) }
               );
               continue;
            }

            console.log(
               `[Moralis Webhook] Checking ERC20 transfer: ${transfer.tokenSymbol} from ${transfer.from} to ${transfer.to}`
            );
            if (transfer.to.toLowerCase() === PRESALE_WALLET.toLowerCase()) {
               const amount = parseFloat(transfer.valueWithDecimals);
               const currency = `${transfer.tokenSymbol}_${network}`;
               const status = 'confirmed';

               console.log(
                  `[Moralis Webhook] Found matching ERC20 transfer: ${amount} ${currency}`
               );

               if (status !== 'confirmed') {
                  continue;
               }

               if (amount < MIN_STABLE_COIN_AMOUNT) {
                  console.log(
                     `Skipping small ${currency} transaction: ${amount} ${currency} (minimum: ${MIN_STABLE_COIN_AMOUNT} ${currency})`
                  );
                  continue;
               }

               await saveTransactionToFile({
                  from: transfer.from,
                  amount: amount,
                  currency: currency,
                  network: network,
                  transactionHash: transfer.transactionHash
               });
            } else {
               console.log(
                  `[Moralis Webhook] ERC20 transfer recipient mismatch: ${transfer.to} !== ${PRESALE_WALLET}`
               );
            }
         }
      }

      res.status(200).json({ success: true });
   } catch (error) {
      console.error('Error processing Moralis webhook:', error);

      // Always respond with 200 to prevent Moralis from retrying
      res.status(200).json({ success: false, error: error.message });
   }
});

export default router;
