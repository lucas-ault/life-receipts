import {expect,test} from "vitest";
import {shouldRunScheduledPrint as due} from "./schedule-decision";
test("briefing gates only the usual print and releases a fallback",()=>{
  const input={enabled:true,hasPrinter:true,printMinutes:360,nowMinutes:364,alreadySucceeded:false,jobInProgress:false};
  expect(due({...input,waitForBriefing:true})).toBe(false);
  expect(due({...input,waitForBriefing:false})).toBe(true);
  expect(due({...input,waitForBriefing:true,nowMinutes:372})).toBe(true);
  expect(due({...input,alreadySucceeded:true,waitForBriefing:false})).toBe(false);
  expect(due({...input,enabled:false,waitForBriefing:false})).toBe(false);
  expect(due({...input,printMinutes:420,waitForBriefing:false})).toBe(false);
});
