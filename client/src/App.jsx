import { useState, useEffect } from 'react';
import ChatInterface from './components/ChatInterface';

export default function App() {
  const [sessionId, setSessionId] = useState(null);

  useEffect(() => {
    let id = localStorage.getItem('chopchop_session');
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem('chopchop_session', id);
    }
    setSessionId(id);
  }, []);

  if (!sessionId) return null;

  return <ChatInterface sessionId={sessionId} />;
}
