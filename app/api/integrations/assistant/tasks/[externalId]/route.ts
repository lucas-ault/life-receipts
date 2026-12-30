import { printTodoCard } from "@/lib/print-job";
import { handle } from "@/lib/daybook-api";
import { propose } from "@/lib/daybook";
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
