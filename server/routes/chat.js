const express = require('express');
const router = express.Router();
const { processMessage, handleWelcome, getOrCreateSession } = require('../chatbot');
const { getDB } = require('../db');

// GET /:sessionId  — load chat history (creates welcome msg on first visit)
router.get('/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  if (!sessionId || sessionId.length < 8) {
    return res.status(400).json({ error: 'Invalid session ID' });
  }

  const db = getDB();
  getOrCreateSession(sessionId);

  const messages = db
    .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC')
    .all(sessionId);

  if (!messages.length) {
    const welcome = handleWelcome(sessionId);
    const result = db
      .prepare('INSERT INTO messages (session_id, role, content, type) VALUES (?, ?, ?, ?)')
      .run(sessionId, 'bot', welcome.text, 'text');

    return res.json({
      messages: [
        {
          id: result.lastInsertRowid,
          session_id: sessionId,
          role: 'bot',
          content: welcome.text,
          type: 'text',
          metadata: null,
          created_at: new Date().toISOString(),
        },
      ],
    });
  }

  res.json({ messages });
});

// POST /:sessionId  — send a user message, get bot reply
router.post('/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const { message } = req.body;

  if (!message?.trim()) {
    return res.status(400).json({ error: 'Message is required' });
  }
  if (!sessionId || sessionId.length < 8) {
    return res.status(400).json({ error: 'Invalid session ID' });
  }

  const db = getDB();
  const userText = message.trim();

  // Save user message
  const userResult = db
    .prepare('INSERT INTO messages (session_id, role, content, type) VALUES (?, ?, ?, ?)')
    .run(sessionId, 'user', userText, 'text');

  // Process and get bot response
  const response = processMessage(sessionId, userText);

  // Save bot message
  const botResult = db
    .prepare(
      'INSERT INTO messages (session_id, role, content, type, metadata) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      sessionId,
      'bot',
      response.text,
      response.type || 'text',
      response.type && response.type !== 'text' ? JSON.stringify(response) : null
    );

  res.json({
    userMessage: {
      id: userResult.lastInsertRowid,
      session_id: sessionId,
      role: 'user',
      content: userText,
      type: 'text',
      metadata: null,
      created_at: new Date().toISOString(),
    },
    botMessage: {
      id: botResult.lastInsertRowid,
      session_id: sessionId,
      role: 'bot',
      content: response.text,
      type: response.type || 'text',
      metadata: response.type && response.type !== 'text' ? JSON.stringify(response) : null,
      orderId: response.orderId,
      total: response.total,
      created_at: new Date().toISOString(),
    },
  });
});

module.exports = router;
