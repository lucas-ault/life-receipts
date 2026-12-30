export function shouldRunScheduledPrint(input: {
  enabled: boolean;
  waitForBriefing?: boolean;
  hasPrinter: boolean;
  nowMinutes: number;
  printMinutes: number;
  alreadySucceeded: boolean;
  jobInProgress: boolean;
}) {
  if (!input.enabled || !input.hasPrinter) return false;
  if (input.alreadySucceeded || input.jobInProgress) return false;
  // Never create an additional job. Release the normal morning run on
  // playback completion or at 06:12 if the Mac or its connection is down.
  if (input.waitForBriefing && input.nowMinutes < 6*60+12) return false;
  return input.nowMinutes >= input.printMinutes;
}
