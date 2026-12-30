import type Database from "better-sqlite3";
import { asRecord, HttpError } from "./http";
import { dayRange, formatClock } from "./time";

type Meeting = {start:number; end:number; title:string};
type Agenda = {from:number; until:number; synced:number; meetings:Meeting[]};

export function saveAgenda(db:Database.Database, raw:unknown, now=Date.now()) {
  const {from,until,synced,meetings} = asRecord(raw);
  const invalid = new HttpError("Invalid calendar snapshot.");
  if (typeof from!=="number" || typeof until!=="number" || typeof synced!=="number" ||
      ![from,until,synced].every(Number.isSafeInteger) || from>now || until<=now ||
      until-from>96*3600000 || synced>now+60000 || now-synced>900000 ||
      !Array.isArray(meetings) || meetings.length>160) throw invalid;
  const unique = new Map<string,Meeting>();
  for (const entry of meetings) {
    const {start,end,title}=asRecord(entry);
    if (typeof start!=="number" || typeof end!=="number" || !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) || start>=end || start>=until || end<=from ||
        typeof title!=="string" || title.length>140 || /[\x00-\x1f]|https?:\/\//i.test(title)) throw invalid;
    const name=title.trim().replace(/\s+/g," ");
    if (!name || /^(busy|free|available|unavailable)$/i.test(name)) continue;
    unique.set(JSON.stringify([start,end,name.toLowerCase()]),{start,end,title:name});
  }
  const sorted=[...unique.values()].sort((a,b)=>a.start-b.start);
  db.prepare("INSERT INTO daybook_agenda(id,synced,body) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET synced=excluded.synced, body=excluded.body WHERE excluded.synced>=daybook_agenda.synced")
    .run(synced,JSON.stringify({from,until,synced,meetings:sorted}));
}

export function agendaFor(db:Database.Database, date:Date, zone:string, now=Date.now()) {
  const row=db.prepare("SELECT body FROM daybook_agenda WHERE id=1 AND synced>=?").get(now-12*3600000) as {body:string}|undefined;
  if (!row) return null;
  const a:Agenda=JSON.parse(row.body);
  const {start,end}=dayRange(date,zone);
  if (a.from>+start || a.until<+end) return null;
  return a.meetings.filter(m=>m.start<+end && m.end>+start).map(m=>({
    title:m.title, when:m.start<+start ? "Ongoing" : formatClock(new Date(m.start),zone)
  }));
}
