import type { Request, Response, NextFunction } from "express";

// Single-user local tool, so a real job queue is overkill — but most render
// paths here still shell out to ffmpeg via blocking execSync, which ties up
// Node's one JS thread for the whole subprocess duration. Without a guard, a
// second request during that window doesn't queue — it wedges the entire
// server (including static file serving) until the first render finishes.
// This just 409s the second request immediately instead.
let busy = false;

export function busyGuard(_req: Request, res: Response, next: NextFunction) {
  if (busy) {
    res.status(409).json({ error: "Another render is already in progress. Wait for it to finish and try again." });
    return;
  }
  busy = true;
  const release = () => { busy = false; };
  res.on("finish", release);
  res.on("close", release);
  next();
}
