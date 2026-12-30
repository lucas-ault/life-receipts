import { handle } from "@/lib/daybook-api";
import { HttpError } from "@/lib/http";
import { dateKey, minutesSinceMidnight } from "@/lib/time";
import { getSettings } from "@/lib/store";

export function POST(request: Request) {
  if (process.env.DAYBOOK_BRIEFING!=="1") return new Response(null,{status:404});
  return handle(request,(db,epoch)=>{
    if(request.headers.get("if-match")!=='"'+epoch+'"') throw new HttpError("Check pairing.",412);
    const now=new Date();
    const zone=getSettings().timezone;
    const day=dateKey(now,zone);
    const minute=minutesSinceMidnight(now,zone);
    if(request.headers.get("x-briefing-day")!==day || minute<362 || minute>=372)
      throw new HttpError("Outside morning briefing window.",409);
    db.prepare("INSERT OR REPLACE INTO daybook_briefing(id,day) VALUES(1,?)").run(day);
    return Response.json({ok:true});
  });
}
