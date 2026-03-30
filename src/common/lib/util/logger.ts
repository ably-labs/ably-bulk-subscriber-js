/**
 * Mirrors the ably-js logging API.
 *
 * Log levels (same as ably-js):
 *   0 = no logs
 *   1 = errors only
 *   2 = errors + connection/channel state changes
 *   3 = high-level debug output
 *   4 = full debug output
 */

export type LogHandler = (msg: string, level: number) => void;

const defaultHandler: LogHandler = (msg, _level) => {
  console.log(msg);
};

export class Logger {
  private _level: number;
  private _handler: LogHandler;

  constructor(level: number = 0, handler?: LogHandler) {
    this._level = level;
    this._handler = handler ?? defaultHandler;
  }

  log(level: number, message: string): void {
    if (this._level >= level) {
      this._handler(message, level);
    }
  }

  error(message: string): void {
    this.log(1, message);
  }

  warn(message: string): void {
    this.log(2, message);
  }

  info(message: string): void {
    this.log(3, message);
  }

  debug(message: string): void {
    this.log(4, message);
  }
}
