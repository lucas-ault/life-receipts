import { assertOwner } from "@/lib/api";
import { getDb } from "@/lib/db";
import { rotate } from "@/lib/daybook";

export async function POST(request: Request) {
  const denied=await assertOwner();
  if (denied) return denied;
  if (request.headers.get("origin")!==new URL(process.env.APP_URL || request.url).origin ||
      request.headers.get("content-type")!=="application/json") return new Response(null,{status:403});
  const data=await request.json().catch(()=>null);
  if (typeof data?.enable!=="boolean") return new Response(null,{status:400});
  return Response.json({key:rotate(getDb().$client,data.enable)},{headers:{"Cache-Control":"no-store"}});
}
