import express from 'express';
import dotenv from 'dotenv';
import moralisWebhook from './moralisWebhook.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json());

app.get('/health', (req, res) => {
   res.status(200).json({ status: 'ok', message: 'Server is running' });
});

app.use('/', moralisWebhook);

// Error handling middleware
app.use((err, req, res, next) => {
   console.error('Server error:', err);
   res.status(500).json({ success: false, error: 'Internal server error' });
});

app.listen(PORT, () => {
   console.log(`🚀 Server running on port ${PORT}`);
   console.log(`📡 Moralis webhook endpoint: ${PORT}/moralis`);
   console.log(`💚 Health check: ${PORT}/health`);
});
