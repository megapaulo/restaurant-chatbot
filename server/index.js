require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { initDB } = require('./db');
const chatRouter = require('./routes/chat');
const paymentRouter = require('./routes/payment');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true }));

// Raw body for Paystack webhook must come before express.json()
app.use('/api/payment/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());

initDB();

app.use('/api/chat', chatRouter);
app.use('/api/payment', paymentRouter);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.listen(PORT, () => {
  console.log(`ChopChop server running on http://localhost:${PORT}`);
});
