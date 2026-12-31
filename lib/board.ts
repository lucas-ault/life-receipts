import type Database from "better-sqlite3";
import { asRecord, HttpError } from "./http";

export const boardSchema = `
CREATE TABLE IF NOT EXISTS board_prints (
  todo_id INTEGER PRIMARY KEY, printed INTEGER NOT NULL, auto_revision INTEGER, undo_until INTEGER
);
CREATE TABLE IF NOT EXISTS tag_slots (
  marker INTEGER PRIMARY KEY CHECK(marker BETWEEN 1 AND 586), todo_id INTEGER UNIQUE NOT NULL
);
INSERT OR IGNORE INTO tag_slots(marker,todo_id)
  SELECT todo_id,todo_id FROM board_prints WHERE todo_id BETWEEN 1 AND 586;
CREATE TRIGGER IF NOT EXISTS release_deleted_marker AFTER DELETE ON todos
BEGIN DELETE FROM tag_slots WHERE todo_id=OLD.id; END;
CREATE TRIGGER IF NOT EXISTS board_deleted AFTER DELETE ON todos
BEGIN DELETE FROM board_prints WHERE todo_id=OLD.id; END;
CREATE TRIGGER IF NOT EXISTS board_disconnect AFTER UPDATE OF digest ON daybook_access
BEGIN DELETE FROM board_prints; END;`;

const query = `SELECT t.id, l.revision, t.status, t.card_printed_at AS printed,
  b.printed IS NOT NULL AND s.marker IS NOT NULL AS tagged, s.marker AS marker,
  CASE WHEN b.auto_revision=l.revision THEN b.undo_until ELSE NULL END AS undoUntil
  FROM daybook_links l JOIN todos t ON t.id=l.todo_id
  LEFT JOIN tag_slots s ON s.todo_id=t.id
  LEFT JOIN board_prints b ON b.todo_id=t.id AND b.printed=t.card_printed_at
  WHERE l.disposition IS NULL AND t.status!='pending' AND t.card_printed_at IS NOT NULL`;

type Row={id:number; revision:number; status:string; printed:number; tagged:number; undoUntil:number|null};
export function boardRows(db:Database.Database) {
  return db.prepare(query).all() as Row[];
}

// Keep pending and unlinked tasks private. Only expose identifiers and
// revision-checked state, never a title or a way to print through the board.
export function unprintedBoardRows(db:Database.Database) {
  return db.prepare(`SELECT t.id, l.revision, t.status
    FROM daybook_links l JOIN todos t ON t.id=l.todo_id
    WHERE l.disposition IS NULL AND t.status IN ('new','in_progress')
    AND t.card_printed_at IS NULL ORDER BY t.due_date,t.id`).all();
}

// Serialize reservations before sending any bytes. Reprints keep their marker.
// A completed task retains its slot until needed, including its full undo window.
export function reserveMarker(db:Database.Database,id:number,now=Date.now(),legacy=false):number {
  return db.transaction(()=>{
    const current=db.prepare("SELECT marker FROM tag_slots WHERE todo_id=?").get(id) as {marker:number}|undefined;
    if (current) return current.marker;
    const busy=new Set((db.prepare(`SELECT s.marker FROM tag_slots s JOIN todos t ON t.id=s.todo_id
      LEFT JOIN board_prints b ON b.todo_id=t.id
      WHERE t.status!='done' OR b.undo_until>? OR t.updated_at>?
      UNION SELECT id FROM todos WHERE id BETWEEN 11 AND 15 AND id!=? AND status!='done'
        AND card_printed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tag_slots WHERE todo_id=todos.id)`)
      .all(now,now-600000,id) as {marker:number}[]).map(r=>r.marker));
    for(let offset=0;offset<(legacy?1:586);offset++){
      const marker=(id-1+offset)%586+1;
      if(busy.has(marker) || (legacy && marker!==id)) continue;
      if(legacy && db.prepare("SELECT 1 FROM tag_slots WHERE marker=?").get(marker)) continue;
      db.prepare("DELETE FROM board_prints WHERE todo_id IN (SELECT todo_id FROM tag_slots WHERE marker=?)").run(marker);
      db.prepare("INSERT OR REPLACE INTO tag_slots(marker,todo_id) VALUES(?,?)").run(marker,id);
      return marker;
    }
    throw new HttpError("No safe AprilTag available. Check active cards and undo windows.",409);
  }).immediate();
}

export function recordTag(db:Database.Database,id:number,printed:number) {
  reserveMarker(db,id,Date.now(),true);
  db.prepare("INSERT OR REPLACE INTO board_prints(todo_id,printed) VALUES(?,?)").run(id,printed);
}

// Count only Pacific watching time. Stepping through real minutes handles
// the spring and autumn clock changes without assuming a fixed UTC offset.
const pacificHour = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23"
});
export function boardUndoUntil(now:number) {
  let left=10*60_000;
  while (left>0) {
    const hour=Number(pacificHour.format(now));
    const step=60_000-(now%60_000);
    if (hour>=8 && hour<22) {
      if (left<=step) return now+left;
      left-=step;
    }
    now+=step;
  }
  return now;
}

// The linked card editor remains authoritative. Require both print and revision
// to match the snapshot taken before the observation was made.
export function transition(db:Database.Database, raw:unknown, now=Date.now()) {
  const {id,revision,printed,status,externalId}=asRecord(raw);
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(revision) || !Number.isSafeInteger(printed) ||
      typeof externalId!=="string" || typeof status!=="string" || !["new","in_progress","done","enroll"].includes(status))
    throw new HttpError("Invalid board change.");
  return db.transaction(()=>{
    const row=db.prepare(query+" AND t.id=? AND l.external_id=?").get(id,externalId) as Row|undefined;
    if (!row || row.revision!==revision || row.printed!==printed) throw new HttpError("Refresh board.",409);
    if (status==="enroll" && !row.tagged && row.status!=="done") {
      recordTag(db,row.id,row.printed);
      return;
    }
    if (!row.tagged || status==="enroll" || status===row.status ||
        (status==="done" && row.status!=="in_progress") ||
        (row.status==="done" && (!row.undoUntil || row.undoUntil<=now)))
      throw new HttpError("Board transition unavailable.",409);
    db.prepare("UPDATE todos SET status=?,updated_at=? WHERE id=?").run(status,now,row.id);
    if(status==="done") db.prepare("UPDATE board_prints SET auto_revision=?,undo_until=? WHERE todo_id=?")
      .run(row.revision+1,boardUndoUntil(now),row.id);
  }).immediate();
}
