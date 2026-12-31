import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { daybookSchema, rotate, authenticate, changes, propose } from "./daybook";

function fixture() {
  const db=new Database(":memory:");
  db.exec("CREATE TABLE todos(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,description TEXT,due_date TEXT,status TEXT,created_at INTEGER,updated_at INTEGER,card_printed_at INTEGER)");
  db.exec(daybookSchema);
  db.exec(daybookSchema);
  return db;
}
const task={title:"Reserve tent",description:"Tent B",dueDate:"2027-01-03"};

test("pairing is disabled by default and revocable",()=>{
  const db=fixture();
  const request=(key:string|null)=>new Request("https://example.test",{headers:{authorization:"Bearer "+key}});
  expect(()=>authenticate(db,request(null))).toThrow();
  const key=rotate(db,true);
  expect(authenticate(db,request(key))).toBeTruthy();
  rotate(db,false);
  expect(()=>authenticate(db,request(key))).toThrow();
});

test("submission is idempotent, pending and isolated from all other tasks",()=>{
  const db=fixture(),id=randomUUID();
  for(const wrong of [{printCard:true},{status:"new"},{dueDate:"2027-02-31"},{title:" "},{notes:"private"}])
    expect(()=>propose(db,id,{...task,...wrong})).toThrow();
  expect(propose(db,id,task).code).toBe(201);
  for(let i=0;i<3;i++) expect(propose(db,id,task)).toMatchObject({code:200,body:{status:"pending"}});
  expect(()=>propose(db,id,{...task,title:"Changed"})).toThrow();
  expect(db.prepare("SELECT * FROM todos WHERE status IN ('new','in_progress')").all()).toHaveLength(0);
  expect(()=>db.exec("UPDATE todos SET status='done'")).toThrow();
  db.exec("UPDATE todos SET status='new'; UPDATE todos SET title='Private edit',due_date='2027-02-01'; UPDATE todos SET status='done'; UPDATE todos SET status='new'; INSERT INTO todos(title,status) VALUES('Other','new'); UPDATE todos SET status='done'");
  expect(propose(db,id,task).body.status).toBe("done");
  const page=changes(db,0,2);
  expect(page.more).toBe(true);
  const rest=changes(db,page.cursor,100);
  expect(rest.events).toHaveLength(4);
  expect(JSON.stringify(rest)).not.toMatch(/Private|Other|tent/);
  expect(changes(db,rest.cursor,1).cursor).toBe(rest.cursor);
  expect(()=>changes(db,1000,10)).toThrow();
  db.exec("DELETE FROM todos");
  expect(propose(db,id,task)).toMatchObject({code:410,body:{status:"deleted"}});
  const other=randomUUID();
  propose(db,other,task);
  db.exec("DELETE FROM todos");
  expect(propose(db,other,task)).toMatchObject({code:410,body:{status:"declined"}});
});

import { agendaFor, saveAgenda } from "./agenda";

test("agenda replaces cancellations, deduplicates, expires and clears on revoke",()=>{
  const db=fixture();
  rotate(db,true);
  const now=Date.parse("2026-12-30T01:00Z"), zone="America/Los_Angeles", hour=3600000;
  const call={title:"Call",start:now+15*hour,end:now+16*hour};
  const data={from:now-17*hour,until:now+55*hour,synced:now,meetings:[call,call,{...call,title:"Busy"}]};
  const tomorrow=new Date(call.start);
  saveAgenda(db,data,now);
  expect(agendaFor(db,new Date(now),zone,now)).toEqual([]);
  expect(agendaFor(db,tomorrow,zone,now)).toMatchObject([{title:"Call",when:expect.stringContaining("8:00")}]);
  expect(agendaFor(db,tomorrow,zone,now+13*hour)).toBeNull();
  expect(()=>saveAgenda(db,{...data,meetings:[{...call,end:0}]},now)).toThrow();
  saveAgenda(db,{...data,meetings:[]},now);
  expect(agendaFor(db,tomorrow,zone,now)).toEqual([]);
  saveAgenda(db,data,now);
  rotate(db,false);
  expect(agendaFor(db,tomorrow,zone,now)).toBeNull();
});

import {boardRows,transition,recordTag,boardUndoUntil,unprintedBoardRows} from "./board";
test("board changes require an approved printed link and current revision",()=>{
  const db=fixture(),externalId=randomUUID();
  propose(db,externalId,task);
  expect(boardRows(db)).toEqual([]);
  db.exec("UPDATE todos SET status='new', card_printed_at=200");
  const move=(status:string)=>({...boardRows(db)[0],externalId,status});
  expect(()=>transition(db,move("done"))).toThrow();
  transition(db,move("enroll"));
  expect(()=>transition(db,move("done"))).toThrow();
  const stale=move("in_progress");
  transition(db,stale);
  expect(()=>transition(db,stale)).toThrow();
  transition(db,move("done"),1000);
  expect(()=>transition(db,move("new"),601000)).toThrow();
  transition(db,move("new"),2000);
  db.exec("UPDATE todos SET status='done'");
  expect(()=>transition(db,move("new"),3000)).toThrow();
  db.exec("UPDATE todos SET status='new', card_printed_at=300");
  expect(boardRows(db)[0].tagged).toBe(0);
  recordTag(db,1,300);
  expect(()=>transition(db,{...move("in_progress"),externalId:randomUUID()})).toThrow();
  rotate(db,false);
  expect(boardRows(db)[0].tagged).toBe(0);
});

test("undo counts ten watched minutes across Pacific nights and DST",()=>{
  for (const [start,end] of [
    ["2026-12-29T10:00:00-08:00","2026-12-29T10:10:00-08:00"],
    ["2026-12-29T21:57:30-08:00","2026-12-30T08:07:30-08:00"],
    ["2026-03-07T21:55:00-08:00","2026-03-08T08:05:00-07:00"],
    ["2026-10-31T21:55:00-07:00","2026-11-01T08:05:00-08:00"]
  ]) expect(boardUndoUntil(Date.parse(start))).toBe(Date.parse(end));
});

test("only open approved Daybook cards without a print are offered",()=>{
  const db=fixture();
  propose(db,randomUUID(),task);
  expect(unprintedBoardRows(db)).toEqual([]);
  for (const status of ["new","in_progress"]) {
    db.prepare("UPDATE todos SET status=?").run(status);
    expect(unprintedBoardRows(db)).toEqual([{id:1,revision:boardRevision(),status}]);
    expect(boardRows(db)).toEqual([]);
  }
  db.exec("UPDATE todos SET card_printed_at=100");
  expect(unprintedBoardRows(db)).toEqual([]);
  db.exec("UPDATE todos SET status='done',card_printed_at=NULL");
  expect(unprintedBoardRows(db)).toEqual([]);
  function boardRevision() {
    return (db.prepare("SELECT revision FROM daybook_links").get() as {revision:number}).revision;
  }
});

test("approved cards require opt-in and only the first request creates a printable card",()=>{
  const db=fixture(), id=randomUUID(), approved={...task,approved:true};
  const old=process.env.DAYBOOK_AUTO_PRINT;
  try {
    delete process.env.DAYBOOK_AUTO_PRINT;
    expect(()=>propose(db,id,approved)).toThrow();
    process.env.DAYBOOK_AUTO_PRINT="1";
    expect(()=>propose(db,id,{...approved,description:""})).toThrow();
    expect(propose(db,id,approved)).toMatchObject({code:201,body:{status:"new"}});
    expect(propose(db,id,approved).code).toBe(200);
    expect(changes(db,0,20).events).toHaveLength(1);
    expect(changes(db,0,20).events[0]).toMatchObject({status:"new"});
    const pending=randomUUID();
    expect(propose(db,pending,task).body.status).toBe("pending");
    expect(()=>propose(db,pending,approved)).toThrow();
  } finally {
    if(old===undefined) delete process.env.DAYBOOK_AUTO_PRINT;
    else process.env.DAYBOOK_AUTO_PRINT=old;
    db.close();
  }
});

import {reserveMarker} from "./board";
test("wraps markers, skips active and undoable cards and keeps permanent IDs",()=>{
  const db=fixture();
  const now=2000000;
  for(const id of [1,2,586,587,588,589]) {
    db.prepare("INSERT INTO todos(id,status,updated_at,card_printed_at) VALUES(?,'new',10,10)").run(id);
  }
  for(const id of [1,2,586]) recordTag(db,id,10);
  expect(reserveMarker(db,587,now)).toBe(3);
  db.exec("UPDATE todos SET status='done' WHERE id IN (1,2); UPDATE board_prints SET undo_until=3000000 WHERE todo_id=2");
  expect(reserveMarker(db,588,now)).toBe(4);
  expect(reserveMarker(db,587,now)).toBe(3);
  expect(reserveMarker(db,589,now)).toBe(5);
  db.exec("INSERT INTO todos(id,status) VALUES(1173,'new')");
  expect(reserveMarker(db,1173,now)).toBe(1);
  recordTag(db,1173,now);
  expect(db.prepare("SELECT * FROM board_prints WHERE todo_id=1").get()).toBeUndefined();
  db.exec(daybookSchema);
  expect(reserveMarker(db,1173,now)).toBe(1);
});

test("marker one starts a new cycle and routes only to the current link",()=>{
  const db=fixture();
  db.exec("INSERT INTO todos(id,status,updated_at) VALUES(1,'done',1),(586,'done',1)");
  recordTag(db,1,1);
  const externalId=randomUUID();
  propose(db,externalId,task);
  db.exec("UPDATE todos SET status='new',card_printed_at=55 WHERE id=587");
  expect(reserveMarker(db,587)).toBe(1);
  recordTag(db,587,55);
  const card=boardRows(db)[0];
  expect(card).toMatchObject({id:587,marker:1,tagged:1});
  transition(db,{...card,externalId,status:"in_progress"});
  expect(boardRows(db)[0].status).toBe("in_progress");
});
