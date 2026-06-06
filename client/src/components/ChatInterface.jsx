import { useState, useEffect, useRef, useCallback } from 'react';
import Message from './Message';

const QUICK_REPLIES = [
  { label: '1 · Place Order', value: '1' },
  { label: '99 · Checkout',    value: '99' },
  { label: '98 · History',     value: '98' },
  { label: '97 · My Order',    value: '97' },
  { label: '0 · Cancel',       value: '0' },
];

export default function ChatInterface({ sessionId }) {
  const [messages,  setMessages]  = useState([]);
  const [input,     setInput]     = useState('');
  const [loading,   setLoading]   = useState(true);
  const [sending,   setSending]   = useState(false);
  const [payingId,  setPayingId]  = useState(null); // orderId currently being paid
  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  // ── Scroll to bottom whenever messages change ──
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // ── Load history on mount ──
  useEffect(() => {
    (async () => {
      try {
        const res  = await fetch(`/api/chat/${sessionId}`);
        const data = await res.json();
        setMessages(data.messages || []);
      } catch (e) {
        console.error('Failed to load history', e);
      } finally {
        setLoading(false);
      }
    })();
  }, [sessionId]);

  // ── Handle Paystack redirect back with ?reference=xxx ──
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('reference') || params.get('trxref');
    if (!ref) return;
    window.history.replaceState({}, '', window.location.pathname);
    verifyAndRefresh(ref);
  }, [sessionId]); // eslint-disable-line

  const verifyAndRefresh = useCallback(async (reference) => {
    try {
      const res  = await fetch(`/api/payment/verify/${reference}`);
      const data = await res.json();
      if (data.success) await reloadMessages();
    } catch (e) {
      console.error('Verify error', e);
    }
  }, [sessionId]); // eslint-disable-line

  const reloadMessages = useCallback(async () => {
    const res  = await fetch(`/api/chat/${sessionId}`);
    const data = await res.json();
    setMessages(data.messages || []);
  }, [sessionId]);

  // ── Send a text message ──
  const sendMessage = useCallback(async (text) => {
    if (!text.trim() || sending) return;
    setSending(true);

    // Optimistic user bubble
    const tempId = `tmp_${Date.now()}`;
    setMessages(prev => [...prev, {
      id: tempId, role: 'user', content: text, type: 'text',
      created_at: new Date().toISOString(),
    }]);
    setInput('');

    try {
      const res  = await fetch(`/api/chat/${sessionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json();
      setMessages(prev => [
        ...prev.filter(m => m.id !== tempId),
        data.userMessage,
        data.botMessage,
      ]);
    } catch (e) {
      console.error('Send error', e);
      setMessages(prev => [
        ...prev.filter(m => m.id !== tempId),
        {
          id: Date.now(), role: 'bot', content: 'Connection error. Please try again.',
          type: 'text', created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }, [sessionId, sending]);

  // ── Paystack inline payment ──
  const handlePay = useCallback(async (orderId, total) => {
    setPayingId(orderId);
    try {
      const res  = await fetch('/api/payment/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, orderId }),
      });
      const data = await res.json();

      if (data.error) {
        alert('Payment error: ' + data.error);
        setPayingId(null);
        return;
      }

      if (!window.PaystackPop) {
        // Fallback: redirect to Paystack hosted page
        window.location.href = data.authorizationUrl;
        return;
      }

      const handler = window.PaystackPop.setup({
        key:    data.publicKey,
        email:  data.email,
        amount: data.amountKobo,
        ref:    data.reference,
        callback: async (response) => {
          await verifyAndRefresh(response.reference);
          setPayingId(null);
        },
        onClose: () => setPayingId(null),
      });
      handler.openIframe();
    } catch (e) {
      console.error('Payment error', e);
      alert('Payment failed. Please try again.');
      setPayingId(null);
    }
  }, [sessionId, verifyAndRefresh]);

  // ── Group messages by date ──
  const grouped = groupByDate(messages);

  return (
    <div className="chat-root">
      {/* Header */}
      <header className="chat-header">
        <div className="header-avatar">🍽️</div>
        <div className="header-info">
          <h1>ChopChop Restaurant</h1>
          <p className="header-status">
            <span className="status-dot" /> Online · Ready to serve
          </p>
        </div>
      </header>

      {/* Messages */}
      <div className="messages-area">
        {loading ? (
          <div className="loading-screen">
            <div className="spinner" /> Loading…
          </div>
        ) : (
          grouped.map(({ date, msgs }) => (
            <div key={date}>
              <div className="date-sep"><span>{date}</span></div>
              {msgs.map((msg, i) => (
                <Message
                  key={msg.id ?? i}
                  message={msg}
                  onPay={handlePay}
                  payingId={payingId}
                />
              ))}
            </div>
          ))
        )}

        {sending && (
          <div className="typing-row">
            <div className="bot-icon">🍽️</div>
            <div className="typing-bubble">
              <span /><span /><span />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick replies */}
      <div className="quick-replies">
        {QUICK_REPLIES.map(qr => (
          <button
            key={qr.value}
            className="qr-btn"
            onClick={() => sendMessage(qr.value)}
            disabled={sending}
          >
            {qr.label}
          </button>
        ))}
      </div>

      {/* Text input */}
      <form
        className="input-area"
        onSubmit={e => { e.preventDefault(); sendMessage(input); }}
      >
        <input
          ref={inputRef}
          className="msg-input"
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Type a number or message…"
          disabled={sending}
          autoComplete="off"
        />
        <button
          className="send-btn"
          type="submit"
          disabled={!input.trim() || sending}
        >
          Send
        </button>
      </form>
    </div>
  );
}

// ── Helper ────────────────────────────────────────────────────────────────────

function groupByDate(messages) {
  const map = new Map();
  messages.forEach(msg => {
    const d = new Date(msg.created_at);
    const today     = new Date();
    const yesterday = new Date(Date.now() - 86400000);
    let label;
    if (sameDay(d, today))     label = 'Today';
    else if (sameDay(d, yesterday)) label = 'Yesterday';
    else label = d.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' });

    if (!map.has(label)) map.set(label, []);
    map.get(label).push(msg);
  });
  return [...map.entries()].map(([date, msgs]) => ({ date, msgs }));
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth()    === b.getMonth()    &&
         a.getDate()     === b.getDate();
}
