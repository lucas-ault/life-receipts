import type Database from "better-sqlite3";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { asRecord, HttpError } from "./http";
import { boardSchema } from "./board";
import { parseTodo } from "./validate";

// The link survives deletion. The triggers journal all existing editor/QR paths
// in the same SQLite transaction without storing any household text in the feed.
export const daybookSchema = `
CREATE TABLE IF NOT EXISTS daybook_access (
  id INTEGER PRIMARY KEY CHECK (id=1), digest TEXT, epoch TEXT NOT NULL
);
INSERT OR IGNORE INTO daybook_access(id,epoch) VALUES(1,lower(hex(randomblob(16))));
CREATE TABLE IF NOT EXISTS daybook_briefing (id INTEGER PRIMARY KEY,day TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS clear_briefing AFTER UPDATE OF digest ON daybook_access
BEGIN DELETE FROM daybook_briefing; END;
CREATE TABLE IF NOT EXISTS daybook_agenda (
  id INTEGER PRIMARY KEY CHECK (id=1), synced INTEGER NOT NULL, body TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS daybook_clear_agenda AFTER UPDATE OF digest ON daybook_access
BEGIN DELETE FROM daybook_agenda; END;
CREATE TABLE IF NOT EXISTS daybook_links (
  external_id TEXT PRIMARY KEY, todo_id INTEGER UNIQUE NOT NULL, payload_hash TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1, disposition TEXT
);
CREATE TABLE IF NOT EXISTS daybook_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT NOT NULL, todo_id INTEGER NOT NULL,
  revision INTEGER NOT NULL, event TEXT NOT NULL, status TEXT NOT NULL, due_date TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS daybook_approval BEFORE UPDATE OF status ON todos
WHEN OLD.status='pending' AND NEW.status NOT IN ('pending','new')
AND EXISTS(SELECT 1 FROM daybook_links WHERE todo_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'Approve this proposal first'); END;
CREATE TRIGGER IF NOT EXISTS daybook_edit AFTER UPDATE OF title,description,due_date,status ON todos
WHEN NEW.title<>OLD.title OR NEW.description<>OLD.description OR NEW.status<>OLD.status OR NEW.due_date<>OLD.due_date
BEGIN
  UPDATE daybook_links SET revision=revision+1 WHERE todo_id=NEW.id;
  INSERT INTO daybook_events(external_id,todo_id,revision,event,status,due_date)
  SELECT external_id,todo_id,revision,CASE
    WHEN OLD.status=NEW.status THEN 'edited'
    WHEN OLD.status='pending' THEN 'approved'
    WHEN NEW.status='done' THEN 'completed'
    WHEN OLD.status='done' THEN 'reopened'
    ELSE 'changed' END,NEW.status,NEW.due_date FROM daybook_links WHERE todo_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS daybook_delete AFTER DELETE ON todos
BEGIN
  UPDATE daybook_links SET revision=revision+1, disposition=CASE WHEN OLD.status='pending'
    THEN 'declined' ELSE 'deleted' END WHERE todo_id=OLD.id;
  INSERT INTO daybook_events(external_id,todo_id,revision,event,status,due_date)
  SELECT external_id,todo_id,revision,disposition,disposition,OLD.due_date FROM daybook_links WHERE todo_id=OLD.id;
END;
${boardSchema}`;

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function access(db: Database.Database) {
  return db.prepare("SELECT digest,epoch FROM daybook_access WHERE id=1").get() as {digest:string|null; epoch:string};
}

export function rotate(db: Database.Database, enable: boolean) {
  const key = enable ? randomBytes(32).toString("hex") : null;
  db.prepare("UPDATE daybook_access SET digest=? WHERE id=1").run(key && digest(key));
  return key;
}

export function authenticate(db: Database.Database, request: Request) {
  const { digest: expected, epoch } = access(db);
  if (!expected) throw new HttpError("Pair Daybook first.",404);
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !timingSafeEqual(Buffer.from(digest(token)), Buffer.from(expected)))
    throw new HttpError("Pairing key required.",401);
  return epoch;
}

export function propose(db: Database.Database, externalId: string, raw: unknown) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(externalId))
    throw new HttpError("Invalid identifier.");
  const input = asRecord(raw);
  const approved=input.approved===true && process.env.DAYBOOK_AUTO_PRINT==="1";
  if (Object.keys(input).some(k=>k==="approved" ? !approved :
      !["title","description","dueDate"].includes(k) || typeof input[k]!=="string"))
    throw new HttpError("Unexpected field.");
  const { title, description, dueDate } = parseTodo(input);
  if (approved && !description) throw new HttpError("Include a short description.");
  const initial=approved?"new":"pending";
  const hash = digest(JSON.stringify(approved?[title,description,dueDate,true]:[title,description,dueDate]));
  return db.transaction(() => {
    const link = db.prepare("SELECT * FROM daybook_links WHERE external_id=?").get(externalId) as
      {payload_hash:string;disposition:string|null;todo_id:number;revision:number}|undefined;
    if (link?.disposition) return {code:410,body:{externalId,status:link.disposition,revision:link.revision}};
    if (link && link.payload_hash!==hash) throw new HttpError("Use the existing paper editor.",409);
    let todoId = link?.todo_id;
    if (!todoId) {
      const now = Date.now();
      todoId = Number(db.prepare(`INSERT INTO todos(title,description,due_date,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?)`).run(title,description,dueDate,initial,now,now).lastInsertRowid);
      db.prepare("INSERT INTO daybook_links(external_id,todo_id,payload_hash) VALUES(?,?,?)").run(externalId,todoId,hash);
      db.prepare(`INSERT INTO daybook_events(external_id,todo_id,revision,event,status,due_date)
        VALUES(?,?,1,?,?,?)`).run(externalId,todoId,approved?'approved':'submitted',initial,dueDate);
    }
    const current=db.prepare("SELECT status,due_date AS dueDate FROM todos WHERE id=?").get(todoId) as {status:string;dueDate:string};
    return {code:link?200:201,body:{externalId,todoId,revision:link?.revision ?? 1,...current,editorPath:"/todos/"+todoId}};
  }).immediate();
}

export function changes(db: Database.Database, after: number, limit: number) {
  if (!Number.isSafeInteger(after) || after<0 || !Number.isSafeInteger(limit) || limit<1)
    throw new HttpError("Invalid cursor.");
  const {last}=db.prepare("SELECT coalesce(max(seq),0) AS last FROM daybook_events").get() as {last:number};
  if (after>last) throw new HttpError("Check the restored database.",409);
  const events=db.prepare(`SELECT seq,external_id AS externalId,todo_id AS todoId,revision,event,status,due_date AS dueDate
    FROM daybook_events WHERE seq>? ORDER BY seq LIMIT ?`).all(after,Math.min(limit,100)) as {seq:number}[];
  const cursor=events.at(-1)?.seq ?? after;
  return {events,cursor,more:cursor<last,epoch:access(db).epoch};
}
