import { handle } from "@/lib/daybook-api";
import { changes } from "@/lib/daybook";

export function GET(request: Request) {
  const params=new URL(request.url).searchParams;
  return handle(request,db=>Response.json(changes(db,Number(params.get("after")??0),Number(params.get("limit")??100))));
}
