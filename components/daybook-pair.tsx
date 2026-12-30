"use client";
import { useState } from "react";

export function DaybookPair({enabled}:{enabled:boolean}) {
  const [active,setActive]=useState(enabled);
  const [key,setKey]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function update(enable:boolean) {
    if (active && !window.confirm("This will disconnect the current Daybook key. Continue?")) return;
    setBusy(true);
    setError(false);
    setKey("");
    try {
      const response=await fetch("/api/daybook",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({enable})});
      if (!response.ok) throw new Error();
      const data=await response.json();
      setKey(data.key || "");
      setActive(enable);
    } catch {setError(true);}
    finally {setBusy(false);}
  }
  return <section className="mt-10 max-w-xl border-t border-ink/15 pt-6">
    <h2 className="font-serif text-2xl">Daybook</h2>
    <p className="my-3 text-muted">Sync task status with Daybook. If automatic printing is enabled on the server, cards approved in Daybook print immediately. Other submissions wait in Pending.</p>
    <button type="button" className="btn btn-quiet" disabled={busy} onClick={()=>update(true)}>{active?"Replace pairing key":"Create pairing key"}</button>
    {active && <button type="button" className="btn btn-quiet ml-2" disabled={busy} onClick={()=>update(false)}>Disconnect</button>}
    {error && <p role="alert">Could not update the connection. Check your sign-in and app address.</p>}
    {key && <div className="mt-4">
      <label className="field">Copy once into Daybook → Connections → Life Receipts
        <input readOnly value={key} onFocus={e=>e.currentTarget.select()} autoComplete="off" />
      </label>
      <button type="button" className="btn-text mt-2" onClick={()=>setKey("")}>Hide key</button>
    </div>}
  </section>;
}
