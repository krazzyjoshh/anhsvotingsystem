import { useEffect,useState } from 'react';
import { api } from '../api';
import { PanelHeading } from './PageUI';

export default function EmailSettings({ onMessage,onBusyChange }) {
  const [data,setData]=useState(null),[domain,setDomain]=useState('*'),[busy,setBusy]=useState(false);
  useEffect(() => {
    let active=true;
    api('/admin/voters/email-settings').then(value => { if(active){setData(value);setDomain(value.domain);} }).catch(error=>{if(active)onMessage({type:'err',text:error.message});});
    return()=>{active=false;};
  },[onMessage]);
  useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
  async function save(event){
    event.preventDefault();setBusy(true);onMessage(null);
    try { const next=await api('/admin/voters/email-settings',{method:'POST',body:{domain}});setData(next);onMessage({type:'ok',text:'Email settings saved. Students use the addresses in the uploaded voter list.'}); }
    catch(error){onMessage({type:'err',text:error.message});}
    finally{setBusy(false);}
  }
  return <form className="card grid" onSubmit={save}>
    <PanelHeading title="Email settings" description="Confirmation emails are sent to the addresses saved by the admin." icon="shield" />
    {data && <p className="page-helper">Email delivery: {data.emailAvailable?'Available':'Unavailable — configure the SMTP sender on the server.'}</p>}
    <label>Email providers<select aria-label="Allowed email providers" disabled={busy || !data} value={domain==='*'?'any':domain==='gmail.com'?'gmail':'school'} onChange={event=>setDomain(event.target.value==='any'?'*':event.target.value==='gmail'?'gmail.com':'')}>
      <option value="any">Any email provider</option><option value="gmail">Gmail only</option><option value="school">School email domain only</option>
    </select></label>
    {domain!=='*' && domain!=='gmail.com' && <label>School email domain<input required maxLength={253} placeholder="school.edu.ph" disabled={busy} value={domain} onChange={event=>setDomain(event.target.value)} /></label>}
    <div className="page-form-actions"><button disabled={busy || !data}>{busy?'Saving…':'Save email settings'}</button></div>
  </form>;
}
