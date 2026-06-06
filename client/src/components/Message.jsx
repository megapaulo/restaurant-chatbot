export default function Message({ message, onPay, payingId }) {
  const isBot = message.role === 'bot';
  const isPayment = message.type === 'payment';
  const isSuccess = message.type === 'success';

  // Resolve orderId / total from either direct fields (fresh) or stored metadata (history)
  let orderId = message.orderId;
  let total = message.total;
  if (isPayment && (!orderId || !total)) {
    try {
      const meta = typeof message.metadata === 'string'
        ? JSON.parse(message.metadata)
        : message.metadata;
      orderId = meta?.orderId;
      total   = meta?.total;
    } catch { /* ignore */ }
  }

  const time = new Date(message.created_at).toLocaleTimeString('en-NG', {
    hour: '2-digit', minute: '2-digit',
  });

  return (
    <div className={`msg-row ${isBot ? 'bot' : 'user'}`}>
      {isBot && <div className="bot-icon">🍽️</div>}

      <div className={`bubble ${isBot ? 'bot' : 'user'}`}>
        <p className="bubble-text">{message.content}</p>

        {isSuccess && (
          <div className="success-badge">✅ Order Confirmed</div>
        )}

        {isPayment && orderId && (
          <button
            className="pay-btn"
            onClick={() => onPay(orderId, total)}
            disabled={payingId === orderId}
          >
            {payingId === orderId
              ? '⏳ Opening payment...'
              : `💳 Pay ${total ? `₦${Number(total).toLocaleString('en-NG')}` : 'Now'}`}
          </button>
        )}

        <span className="bubble-time">{time}</span>
      </div>
    </div>
  );
}
