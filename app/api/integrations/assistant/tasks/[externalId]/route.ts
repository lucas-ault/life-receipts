import { printTodoCard } from "@/lib/print-job";
import { handle } from "@/lib/daybook-api";
import { propose } from "@/lib/daybook";
import { parseDueDate } from "@/lib/validate";
import { HttpError } from "@/lib/http";

export async function PUT(request: Request, context: {params: Promise<{externalId:string}>}) {
  const {externalId}=await context.params;
  const length=Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length<1 || length>4096) return Response.json({error:"Invalid size."},{status:413});
  const data: unknown=await request.json().catch(()=>null);
  let card:number|undefined;
  const response=handle(request,(db,epoch)=>{
    if (request.headers.get("if-match")!=='"'+epoch+'"') throw new HttpError("Check the paired database.",412);
    const result=propose(db,externalId,data);
    // Only a newly inserted approval may start a print. A lost reply can be replayed safely.
    if(result.code===201 && result.body.status==="new" && "todoId" in result.body)
      card=result.body.todoId;
    return Response.json(result.body,{status:result.code});
  });
  if (response.status===201 && card!==undefined) {
    try {
      await printTodoCard(card,true);
    } catch {
      // Preserve the approved task for the existing unprinted-card sweep.
      response.headers.set("X-Daybook-Print","deferred");
    }
  }
  return response;
}

// Editing the date of an existing linked card never queues a print.
export async function PATCH(request: Request, context: {params: Promise<{externalId:string}>}) {
  const {externalId}=await context.params;
  const length=Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length<1 || length>512) return Response.json({error:"Invalid size."},{status:413});
  const body=await request.json().catch(()=>null);
  return handle(request,(db,epoch)=>{
    if(request.headers.get("if-match")!=='"'+epoch+'"') throw new HttpError("Refresh pairing.",412);
    if(!body || typeof body.dueDate!=="string" || typeof body.previousDate!=="string" ||
       !Number.isSafeInteger(body.revision)) throw new HttpError("Invalid date edit.");
    const due=parseDueDate(body.dueDate);
    const result=db.prepare(`UPDATE todos SET due_date=?, updated_at=?
      WHERE due_date=? AND id IN (SELECT todo_id FROM daybook_links WHERE external_id=?
        AND revision=? AND disposition IS NULL)`).run(due,Date.now(),body.previousDate,externalId,body.revision);
    if(result.changes!==1) throw new HttpError("Refresh linked task.",409);
    return Response.json({ok:true});
  });
}
