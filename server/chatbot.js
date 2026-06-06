const { getDB } = require('./db');

const WELCOME_MESSAGE = `Welcome to ChopChop Restaurant! 🍽️

Please select an option:

  1  - Place an order
  99 - Checkout
  98 - Order history
  97 - View current order
  0  - Cancel order`;

function getOrCreateSession(sessionId) {
  const db = getDB();
  let session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (!session) {
    db.prepare('INSERT INTO sessions (id, state) VALUES (?, ?)').run(sessionId, 'MAIN_MENU');
    session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  }
  return session;
}

function updateSessionState(sessionId, state) {
  getDB()
    .prepare('UPDATE sessions SET state = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(state, sessionId);
}

function getActiveOrder(sessionId) {
  return getDB()
    .prepare(
      "SELECT * FROM orders WHERE session_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1"
    )
    .get(sessionId);
}

function getOrderItems(orderId) {
  return getDB().prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
}

function getOrderTotal(orderId) {
  const row = getDB()
    .prepare('SELECT SUM(price * quantity) as total FROM order_items WHERE order_id = ?')
    .get(orderId);
  return row?.total || 0;
}

function formatCurrency(amount) {
  return `₦${Number(amount).toLocaleString('en-NG')}`;
}

function formatOrderItems(items) {
  if (!items.length) return '  (no items)';
  return items
    .map(item => `  ${item.quantity}x ${item.name} - ${formatCurrency(item.price * item.quantity)}`)
    .join('\n');
}

function getMenuText() {
  const items = getDB()
    .prepare('SELECT * FROM menu_items WHERE available = 1 ORDER BY category, id')
    .all();

  const categoryEmoji = { 'Main Dishes': '🍛', Sides: '🍟', Drinks: '🥤' };
  let text = '📋 ChopChop Menu\n';
  let lastCategory = '';

  items.forEach(item => {
    if (item.category !== lastCategory) {
      lastCategory = item.category;
      const emoji = categoryEmoji[item.category] || '🍽️';
      text += `\n${emoji} ${item.category.toUpperCase()}\n`;
    }
    text += `[${item.id}] ${item.name} - ${formatCurrency(item.price)}\n`;
    text += `     ${item.description}\n`;
  });

  text += '\nType the item number to add it to your order.';
  return text;
}

// ── Core dispatcher ──────────────────────────────────────────────────────────

function processMessage(sessionId, userInput) {
  const session = getOrCreateSession(sessionId);
  const input = userInput.trim();

  // Global shortcuts work from any state
  switch (input) {
    case '0':  return handleCancelOrder(session);
    case '97': return handleViewCurrentOrder(session);
    case '98': return handleOrderHistory(session);
    case '99': return handleCheckout(session);
  }

  switch (session.state) {
    case 'MAIN_MENU':
      if (input === '1') return handleViewMenu(session);
      return { text: `Please select a valid option.\n\n${WELCOME_MESSAGE}` };

    case 'BROWSING_MENU': {
      if (input === '1') return handleViewMenu(session); // refresh menu
      const n = parseInt(input, 10);
      if (!isNaN(n) && n > 0) return handleAddToOrder(session, n);
      return { text: 'Type an item number to add it to your order, or 99 to checkout.' };
    }

    case 'CHECKOUT':
      if (input === '1') return handlePayNow(session);
      if (input === '2') return handleSchedulePrompt(session);
      return {
        text: 'Please select:\n  [1] Pay now\n  [2] Schedule order\n  [0] Cancel order',
      };

    case 'SCHEDULING':
      return handleSetSchedule(session, input);

    default:
      updateSessionState(sessionId, 'MAIN_MENU');
      return { text: WELCOME_MESSAGE };
  }
}

// ── Handlers ─────────────────────────────────────────────────────────────────

function handleViewMenu(session) {
  const db = getDB();
  updateSessionState(session.id, 'BROWSING_MENU');
  // Ensure an active order exists
  if (!getActiveOrder(session.id)) {
    db.prepare('INSERT INTO orders (session_id) VALUES (?)').run(session.id);
  }
  return { text: getMenuText() };
}

function handleAddToOrder(session, itemNumber) {
  const db = getDB();
  const menuItem = db
    .prepare('SELECT * FROM menu_items WHERE id = ? AND available = 1')
    .get(itemNumber);

  if (!menuItem) {
    return {
      text: `Item #${itemNumber} not found. Please select a valid number from the menu.`,
    };
  }

  let order = getActiveOrder(session.id);
  if (!order) {
    db.prepare('INSERT INTO orders (session_id) VALUES (?)').run(session.id);
    order = getActiveOrder(session.id);
  }

  const existing = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? AND menu_item_id = ?')
    .get(order.id, menuItem.id);

  if (existing) {
    db.prepare('UPDATE order_items SET quantity = quantity + 1 WHERE id = ?').run(existing.id);
  } else {
    db.prepare(
      'INSERT INTO order_items (order_id, menu_item_id, quantity, price, name) VALUES (?, ?, 1, ?, ?)'
    ).run(order.id, menuItem.id, menuItem.price, menuItem.name);
  }

  const total = getOrderTotal(order.id);
  return {
    text: `✅ ${menuItem.name} added to your order!\n\nOrder total: ${formatCurrency(total)}\n\nContinue selecting items or:\n  99 - Checkout\n  97 - View current order\n  0  - Cancel order`,
  };
}

function handleViewCurrentOrder(session) {
  const order = getActiveOrder(session.id);
  if (!order) {
    return { text: `You have no active order.\n\n${WELCOME_MESSAGE}` };
  }
  const items = getOrderItems(order.id);
  if (!items.length) {
    return { text: 'Your cart is empty. Type 1 to browse our menu.' };
  }
  const total = getOrderTotal(order.id);
  return {
    text: `📋 Your Current Order:\n\n${formatOrderItems(items)}\n\n💰 Total: ${formatCurrency(total)}\n\nType 99 to checkout or continue ordering.`,
  };
}

function handleCheckout(session) {
  const order = getActiveOrder(session.id);
  if (!order) {
    return { text: `No order to checkout.\n\n${WELCOME_MESSAGE}` };
  }
  const items = getOrderItems(order.id);
  if (!items.length) {
    return { text: 'Your cart is empty. Type 1 to start ordering.' };
  }
  const total = getOrderTotal(order.id);
  updateSessionState(session.id, 'CHECKOUT');
  return {
    text: `🛒 Order Summary:\n\n${formatOrderItems(items)}\n\n💰 Total: ${formatCurrency(total)}\n\nHow would you like to proceed?\n  [1] Pay now\n  [2] Schedule order\n  [0] Cancel order`,
    type: 'checkout',
    orderId: order.id,
    total,
  };
}

function handlePayNow(session) {
  const order = getActiveOrder(session.id);
  if (!order) {
    updateSessionState(session.id, 'MAIN_MENU');
    return { text: WELCOME_MESSAGE };
  }
  const total = getOrderTotal(order.id);
  updateSessionState(session.id, 'MAIN_MENU');
  return {
    text: `💳 Click the button below to pay ${formatCurrency(total)} securely via Paystack.`,
    type: 'payment',
    orderId: order.id,
    total,
  };
}

function handleSchedulePrompt(session) {
  updateSessionState(session.id, 'SCHEDULING');
  return {
    text: `⏰ When would you like your order delivered?\n\nPlease type your preferred date and time.\nExamples:\n  • Today 3pm\n  • Tomorrow 1:30pm\n  • 2024-12-25 14:00`,
  };
}

function handleSetSchedule(session, input) {
  const db = getDB();
  const order = getActiveOrder(session.id);
  if (!order) {
    updateSessionState(session.id, 'MAIN_MENU');
    return { text: WELCOME_MESSAGE };
  }

  let scheduledDate;
  try {
    const normalized = input
      .toLowerCase()
      .replace(/\btoday\b/i, new Date().toDateString())
      .replace(/\btomorrow\b/i, new Date(Date.now() + 86400000).toDateString());
    scheduledDate = new Date(normalized);
    if (isNaN(scheduledDate.getTime())) throw new Error('Invalid date');
    if (scheduledDate < new Date()) throw new Error('Date in the past');
  } catch (err) {
    const hint = err.message === 'Date in the past'
      ? 'That time has already passed. Please enter a future date and time.'
      : "I couldn't understand that. Please try again.\n  Examples: \"Tomorrow 2pm\" or \"2024-12-25 14:00\"";
    return { text: `⚠️ ${hint}` };
  }

  const label = scheduledDate.toLocaleString('en-NG', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

  db.prepare('UPDATE orders SET scheduled_at = ? WHERE id = ?').run(
    scheduledDate.toISOString(),
    order.id
  );

  const total = getOrderTotal(order.id);
  updateSessionState(session.id, 'MAIN_MENU');

  return {
    text: `📅 Scheduled for: ${label}\n\n💳 Click the button below to pay ${formatCurrency(total)} and confirm your order.`,
    type: 'payment',
    orderId: order.id,
    total,
  };
}

function handleCancelOrder(session) {
  const db = getDB();
  const order = getActiveOrder(session.id);
  if (!order) {
    updateSessionState(session.id, 'MAIN_MENU');
    return { text: `No active order to cancel.\n\n${WELCOME_MESSAGE}` };
  }
  db.prepare("UPDATE orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(
    order.id
  );
  updateSessionState(session.id, 'MAIN_MENU');
  return { text: `❌ Order cancelled.\n\n${WELCOME_MESSAGE}` };
}

function handleOrderHistory(session) {
  const orders = getDB()
    .prepare(
      "SELECT * FROM orders WHERE session_id = ? AND status IN ('placed','paid') ORDER BY created_at DESC LIMIT 10"
    )
    .all(session.id);

  if (!orders.length) {
    return { text: `📜 No order history found.\n\nType 1 to place your first order!` };
  }

  let text = '📜 Your Order History:\n';
  orders.forEach(order => {
    const items = getOrderItems(order.id);
    const total = getOrderTotal(order.id);
    const badge = order.status === 'paid' ? '✅ Paid' : '📦 Placed';
    const date = new Date(order.created_at).toLocaleDateString('en-NG', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
    text += `\nOrder #${order.id} — ${badge} | ${date}\n`;
    text += formatOrderItems(items) + '\n';
    text += `💰 Total: ${formatCurrency(total)}`;
    if (order.scheduled_at) {
      const sched = new Date(order.scheduled_at).toLocaleString('en-NG', {
        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
      text += `\n⏰ Scheduled: ${sched}`;
    }
    text += '\n─────────────────';
  });

  text += '\n\nType 1 to place a new order.';
  return { text };
}

function handleWelcome(sessionId) {
  getOrCreateSession(sessionId);
  return { text: WELCOME_MESSAGE };
}

module.exports = {
  processMessage,
  handleWelcome,
  getOrCreateSession,
  getActiveOrder,
  getOrderItems,
  getOrderTotal,
  formatCurrency,
};
