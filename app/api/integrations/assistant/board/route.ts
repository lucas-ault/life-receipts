import { handle } from "@/lib/daybook-api";
import { boardRows, unprintedBoardRows, transition } from "@/lib/board";
import { HttpError } from "@/lib/http";

export function GET(request: Request) {
  if (process.env.DAYBOOK_BOARD!=="1") return new Response(null,{status:404});
  return handle(request,(db,epoch)=>Response.json({epoch,cards:boardRows(db),unprinted:unprintedBoardRows(db),undoWatchMinutes:10}));
}

export async function POST(request: Request) {
  if (process.env.DAYBOOK_BOARD!=="1") return new Response(null,{status:404});
  const n=Number(request.headers.get("content-length"));
  if (!Number.isInteger(n) || n<1 || n>1024) return Response.json({error:"Invalid size."},{status:413});
  const data:unknown=await request.json().catch(()=>null);
  return handle(request,(db,epoch)=>{
    if(request.headers.get("if-match")!=='"'+epoch+'"') throw new HttpError("Check pairing.",412);
    transition(db,data);
    return Response.json({ok:true});
  });
}
