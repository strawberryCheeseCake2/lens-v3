import fs from 'node:fs';
import path from 'node:path';

export function createLogger(dir) {
  const logDir = path.resolve(process.cwd(), dir);
  fs.mkdirSync(logDir, { recursive: true });
  function writeLog(entry) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rand = Math.random().toString(36).slice(2, 7);
    const file = path.join(logDir, `${stamp}_${entry.task}_${rand}.json`);
    fs.writeFileSync(file, JSON.stringify(entry, null, 2));
    return path.relative(process.cwd(), file);
  }
  writeLog.dir = logDir;
  return writeLog;
}
