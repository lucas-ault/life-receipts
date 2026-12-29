import { handle } from "@/lib/daybook-api";
import { propose } from "@/lib/daybook";
import { HttpError } from "@/lib/http";

export async function PUT(request: Request, context: {params: Promise<{externalId:string}>}) {
  const {externalId}=await context.params;
  const length=Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length<1 || length>4096) return Response.json({error:"Invalid size."},{status:413});
  const data: unknown=await request.json().catch(()=>null);
  return handle(request,(db,epoch)=>{
    if (request.headers.get("if-match")!=='"'+epoch+'"') throw new HttpError("Check the paired database.",412);
    const result=propose(db,externalId,data);
    return Response.json(result.body,{status:result.code});
  });
}
