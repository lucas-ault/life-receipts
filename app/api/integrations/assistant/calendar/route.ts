import { handle } from "@/lib/daybook-api";
import { saveAgenda } from "@/lib/agenda";
import { HttpError } from "@/lib/http";

export async function PUT(request: Request) {
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size < 1 || size > 65536)
    return Response.json({error:"Invalid size."},{status:413});
  const body: unknown = await request.json().catch(()=>null);
  return handle(request, (db, epoch) => {
    if (request.headers.get("if-match") !== '"'+epoch+'"') throw new HttpError("Check pairing.",412);
    saveAgenda(db, body);
    return Response.json({ok:true});
  });
}
