const express = require('express');
const router = express.Router();
const axios = require('axios');
const crypto = require('crypto');
const { getDB } = require('../db');
const { formatCurrency } = require('../chatbot');

const SECRET = () => process.env.PAYSTACK_SECRET_KEY || '';
const PUBLIC_KEY = () => process.env.PAYSTACK_PUBLIC_KEY || '';

// POST /api/payment/initialize
router.post('/initialize', async (req, res) => {
  const { sessionId, orderId } = req.body;
  if (!sessionId || !orderId) {
    return res.status(400).json({ error: 'sessionId and orderId are required' });
  }

  const db = getDB();
  const order = db
    .prepare("SELECT * FROM orders WHERE id = ? AND session_id = ? AND status = 'pending'")
    .get(orderId, sessionId);

  if (!order) {
    return res.status(404).json({ error: 'Active order not found' });
  }

  const row = db
    .prepare('SELECT SUM(price * quantity) as total FROM order_items WHERE order_id = ?')
    .get(orderId);
  const total = row?.total || 0;

  if (!total) {
    return res.status(400).json({ error: 'Order has no items' });
  }

  if (!SECRET() || SECRET().startsWith('sk_test_your')) {
    return res.status(400).json({
      error: 'Paystack keys not configured. Please update PAYSTACK_SECRET_KEY in server/.env',
    });
  }

  const reference = `CHOPCHOP_${orderId}_${Date.now()}`;
  const email = `guest_${sessionId.slice(0, 8)}@chopchop.restaurant`;

  try {
    const { data } = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      {
        email,
        amount: Math.round(total * 100), // kobo
        reference,
        callback_url: `${process.env.CLIENT_URL || 'http://localhost:5173'}?reference=${reference}`,
        metadata: {
          sessionId,
          orderId,
          custom_fields: [
            { display_name: 'Order ID', variable_name: 'order_id', value: String(orderId) },
          ],
        },
      },
      { headers: { Authorization: `Bearer ${SECRET()}`, 'Content-Type': 'application/json' } }
    );

    db.prepare('INSERT OR REPLACE INTO payments (order_id, reference, amount, status) VALUES (?, ?, ?, ?)')
      .run(orderId, reference, total, 'pending');

    res.json({
      reference,
      amount: total,
      amountKobo: Math.round(total * 100),
      publicKey: PUBLIC_KEY(),
      email,
      authorizationUrl: data.data.authorization_url,
    });
  } catch (err) {
    const msg = err.response?.data?.message || err.message;
    console.error('Paystack init error:', msg);
    res.status(500).json({ error: 'Payment initialization failed: ' + msg });
  }
});

// GET /api/payment/verify/:reference
router.get('/verify/:reference', async (req, res) => {
  const { reference } = req.params;
  if (!reference) return res.status(400).json({ error: 'Reference required' });

  if (!SECRET() || SECRET().startsWith('sk_test_your')) {
    return res.status(400).json({ error: 'Paystack keys not configured' });
  }

  try {
    const { data } = await axios.get(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${SECRET()}` } }
    );

    if (data.status && data.data.status === 'success') {
      const db = getDB();
      const payment = db.prepare('SELECT * FROM payments WHERE reference = ?').get(reference);

      if (payment && payment.status !== 'success') {
        db.prepare("UPDATE payments SET status = 'success' WHERE reference = ?").run(reference);
        db.prepare(
          "UPDATE orders SET status = 'paid', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).run(payment.order_id);

        // Inject success message into chat
        const sessionId = data.data.metadata?.sessionId;
        if (sessionId) {
          const successText = [
            '✅ Payment Successful! 🎉',
            '',
            `Your order #${payment.order_id} has been confirmed!`,
            `Amount paid: ${formatCurrency(payment.amount)}`,
            '',
            'Your food is being prepared. Thank you for choosing ChopChop! 🍽️',
            '',
            'Type 1 to place a new order.',
          ].join('\n');

          db.prepare(
            'INSERT INTO messages (session_id, role, content, type) VALUES (?, ?, ?, ?)'
          ).run(sessionId, 'bot', successText, 'success');
        }
      }

      return res.json({ success: true, message: 'Payment verified' });
    }

    res.json({ success: false, message: data.data.gateway_response || 'Payment not successful' });
  } catch (err) {
    console.error('Verify error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// POST /api/payment/webhook  — Paystack server-side webhook
router.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.headers['x-paystack-signature'];
  const body = req.body;

  const hash = crypto
    .createHmac('sha512', SECRET())
    .update(Buffer.isBuffer(body) ? body : JSON.stringify(body))
    .digest('hex');

  if (hash !== sig) return res.status(400).send('Invalid signature');

  const payload = Buffer.isBuffer(body) ? JSON.parse(body.toString()) : body;
  const { event, data } = payload;

  if (event === 'charge.success') {
    const db = getDB();
    const payment = db.prepare('SELECT * FROM payments WHERE reference = ?').get(data.reference);
    if (payment && payment.status !== 'success') {
      db.prepare("UPDATE payments SET status = 'success' WHERE reference = ?").run(data.reference);
      db.prepare("UPDATE orders SET status = 'paid', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(
        payment.order_id
      );
    }
  }

  res.sendStatus(200);
});

module.exports = router;
