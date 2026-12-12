import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { vapi } from '../voter';
import '../vote.css';
export default function EmailConfirmation() {
  const started = useRef(false);
  const [message,setMessage] = useState('Confirming your response…');
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const [token,query] = window.location.hash.slice(1).split('?');
    const answer = new URLSearchParams(query).get('answer');
    window.history.replaceState(null,'',window.location.pathname);
    vapi('/verification/confirm',{method:'POST',body:{token,answer}})
      .then(result => setMessage(result.status === 'confirmed' ? 'Email confirmed. Return to the Vote page on your original device to enter your token.' : 'Request rejected. No voting access was granted.'))
      .catch(error => setMessage(error.message));
  },[]);
  return <main className="vote-page"><div className="vote-content"><section className="vote-card"><h1>Agusan National High School</h1><p role="status">{message}</p><Link className="vote-button secondary" to="/vote">Vote</Link></section></div></main>;
}
