import { useEffect, useState } from 'react';
import { api } from '../api';
import PublicHeader from '../components/PublicHeader';
import './registration.css';
export default function Privacy() {
  const [config, setConfig] = useState(null);
  useEffect(() => { api('/public/privacy').then(setConfig).catch(() => {}); }, []);
  return <div className="public-page"><PublicHeader /><main className="registration-card card">
    <h1>Terms and Data Privacy Notice</h1><p>Version {config?.consentVersion || '2026-11-17-wallet-v2'}</p>
    <p>ANHS uses your name, LRN, email address, grade and section to match the official voter roll and issue one voting token. We record your consent and verification, voter access actions, and whether you have voted. Your saved email receives a one-time confirmation link.</p>
    <p>Authorized COMELEC staff can manage the voter roll and registration. Keep your voting token private and use it only for your own ballot. A replacement revokes the previous token and is available only before voting.</p>
    <p>Voting writes a pseudonymous receipt and ballot choices to the public Solana network. It does not write your name, email, LRN or token. Blockchain records are public and permanent. The server processes your identity and ballot during submission; this system does not provide cryptographic anonymity from its operator.</p>
    <p>The school-funded relayer signs and pays the network fees and receipt-account rent for your vote. You do not need a personal wallet or make a SOL payment. Ballot instructions and the school relayer address remain public on-chain. A temporary processing link permits recovery after an interruption and is cleared when processing finishes. Historical wallet-funded votes retain their original public transaction records.</p>
    <p>Contact {config?.privacyContact || 'the school administration or designated Data Protection Officer'} to request access or correction, withdraw consent before voting, ask about retention, or use an assisted voting method. Withdrawing after voting cannot remove public blockchain records.</p>
    <p>{config?.retentionNotice || 'Ask the school administration for the approved retention period and the privacy arrangements that apply to your age group.'}</p>
    <p>Only information necessary for eligibility and election administration should be imported. Do not share your confirmation link or voting token. Contact COMELEC for assistance if you cannot use email.</p>
  </main></div>;
}
