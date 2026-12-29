import "server-only";
import { getDb } from "./db";
import { authenticate } from "./daybook";
import { HttpError } from "./http";

export function handle(request: Request, run: (db: ReturnType<typeof getDb>["$client"],epoch: string)=>Response) {
  try {
    const db=getDb().$client;
    const epoch=authenticate(db,request);
    const response=run(db,epoch);
    response.headers.set("Cache-Control","private, no-store");
    return response;
  } catch (error) {
    if (error instanceof HttpError) return Response.json({error:error.message},{status:error.status});
    return Response.json({error:"Paper sync unavailable."},{status:503});
  }
}
