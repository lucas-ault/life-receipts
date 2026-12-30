import { expect, it, vi } from "vitest";
import { qrMatrix } from "./qr";
import { renderTicket } from "./raster";
import { packMono } from "../escpos";

vi.mock("server-only", () => ({}));

it.each([[576,12],[384,9]])("prints a centered, intact card QR on %i dots", (width, cell) => {
  const url = "https://example.org/todos/12345";
  const ticket = { title: "Check the storage and restore backups", due: "Due Jan 4",
    description: "", kicker: "To-do", from: "", url };
  const qr = qrMatrix(url);
  const card = renderTicket(ticket, width);
  const bits = packMono(card.rgba,width,card.height);
  const ink = (x:number,y:number) => Boolean(bits[y*width/8+(x>>3)] & (128>>(x%8)));
  const left = Math.floor((width-qr.size*cell)/2);
  const top = Array.from({length:card.height},(_,i)=>i).find(y=> !ink(left-1,y) &&
    Array.from({length:7*cell},(_,i)=>ink(left+i,y)).every(Boolean));
  expect(top).toBeDefined();
  let mismatches = 0;
  for (let y=-4*cell;y<(qr.size+4)*cell;y++) {
    for (let x=-4*cell;x<(qr.size+4)*cell;x++) {
      const row=Math.floor(y/cell), col=Math.floor(x/cell);
      const expected=row>=0 && row<qr.size && col>=0 && col<qr.size && qr.cells[row*qr.size+col];
      if (ink(left+x,top!+y)!==expected) mismatches++;
    }
  }
  expect(mismatches).toBe(0);
  expect(renderTicket({...ticket,title:"W".repeat(140)},width).height).toBeGreaterThan(card.height);
});
