import net from "net";
import fs from "fs";
import { logger } from "./logger";
import { AppError } from "./app-error";

const CLAMAV_HOST = process.env.CLAMAV_HOST || "clamav";

const _port = parseInt(process.env.CLAMAV_PORT || "3310", 10);
const CLAMAV_PORT = Number.isFinite(_port) && _port >= 1 && _port <= 65535 ? _port : 3310;

const _timeout = parseInt(process.env.CLAMAV_TIMEOUT || "10000", 10);
const CLAMAV_TIMEOUT = Number.isFinite(_timeout) && _timeout > 0 ? _timeout : 10000;
// When true: fail-closed on infrastructure errors (timeout, unknown errors).
// When false (default for dev): skip scan gracefully on any infra issue.
const CLAMAV_STRICT  = process.env.CLAMAV_STRICT === "true";

// clamd responses are tiny (< 200 bytes typically); cap to prevent unbounded buffer growth
const MAX_RESPONSE_BYTES = 65536;

// Singleton flag: suppress repeated "ClamAV unavailable" warnings
let _unavailableLogged = false;

/**
 * Scan a file that already exists on disk using ClamAV's zINSTREAM protocol.
 * - If ClamAV is unreachable (ECONNREFUSED/ENOTFOUND): logs once and returns (graceful skip).
 * - If CLAMAV_STRICT=true and any infra error occurs: rejects with AppError 503.
 * - If infected: deletes the file and throws AppError 422.
 * - If clean: returns normally.
 */
export async function scanFile(filepath: string): Promise<void> {
  // Verify file is readable before opening a socket — fail early with a clear error
  try {
    await fs.promises.access(filepath, fs.constants.R_OK);
  } catch {
    throw new AppError("File không thể đọc được để quét antivirus", 500);
  }

  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;
    // Accumulate TCP chunks — clamd may deliver the response across multiple packets.
    // z-prefixed commands use NUL terminator; n-prefixed use newline — we accept both.
    let responseBuffer = Buffer.alloc(0);

    // settle() ensures only the first resolution path runs
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { /* ignore */ }
      fn();
    };

    // infraFail: used when ClamAV is running but behaves unexpectedly
    const infraFail = (reason: string) => {
      settle(() => reject(new AppError(reason, 503)));
    };

    // Parse the accumulated response buffer, consuming ALL complete frames.
    // Returns true when a definitive verdict was found and settle() has been called.
    // Skips unknown/empty frames so a banner or prefix from clamd doesn't block verdict detection.
    const parseBuffer = (): boolean => {
      let remaining = responseBuffer;

      while (remaining.length > 0) {
        // Pick the earliest terminator in the current buffer.
        // NUL-priority logic was wrong: if buffer holds "OK\nfoo\0bar" the NUL
        // would skip the newline-terminated frame and parse garbage instead.
        const nulIdx = remaining.indexOf(0x00);
        const nlIdx  = remaining.indexOf(0x0a);
        let termIdx: number;
        if (nulIdx === -1) termIdx = nlIdx;
        else if (nlIdx === -1) termIdx = nulIdx;
        else termIdx = Math.min(nulIdx, nlIdx);
        if (termIdx === -1) return false; // no complete frame yet — wait for more data

        // Decode only the bytes before the terminator using latin1 — safe for all byte values
        const frame = remaining.slice(0, termIdx).toString("latin1").trim();
        remaining = remaining.slice(termIdx + 1); // advance past terminator

        if (!frame) continue; // skip empty frames (e.g. double terminators)

        logger.debug({ frame, filepath }, "[ClamAV] Scan result");

        if (frame.includes("FOUND")) {
          const match = /stream:\s*(.+)\s+FOUND/i.exec(frame);
          const virusName = match?.[1]?.trim() ?? "unknown";
          // Await unlink before settling to avoid race with caller-side cleanup
          fs.promises.unlink(filepath)
            .catch((err) => {
              logger.error({ err: err.message, filepath }, "[ClamAV] Failed to delete infected file");
            })
            .finally(() => {
              settle(() => reject(new AppError(`File bị từ chối: phát hiện mã độc (${virusName})`, 422)));
            });
          return true;
        }

        // Check ERROR before OK — some error messages contain the word "OK"
        if (frame.includes(" ERROR") || frame.endsWith("ERROR")) {
          logger.warn({ frame }, "[ClamAV] ClamAV returned ERROR");
          if (CLAMAV_STRICT) {
            settle(() => reject(new AppError("Lỗi quét antivirus, upload bị từ chối", 503)));
          } else {
            settle(() => resolve());
          }
          return true;
        }

        // Accept exact "stream: OK" — reject ambiguous matches that could be false positives
        if (/stream:\s+OK\s*$/i.test(frame)) {
          settle(() => resolve());
          return true;
        }

        // Unknown frame (e.g. banner) — log and continue to next frame
        logger.debug({ frame }, "[ClamAV] Skipping unrecognised frame");
      }

      return false; // exhausted buffer with no verdict
    };

    socket.setTimeout(CLAMAV_TIMEOUT);

    socket.on("timeout", () => {
      settle(() => {
        if (CLAMAV_STRICT) {
          reject(new AppError("Quét antivirus không phản hồi, upload bị từ chối", 503));
          return;
        }
        if (!_unavailableLogged) {
          _unavailableLogged = true;
          logger.warn("[ClamAV] Connection timed out — antivirus scan skipped");
        }
        resolve();
      });
    });

    socket.on("error", (err: NodeJS.ErrnoException) => {
      settle(() => {
        if (err.code === "ECONNREFUSED" || err.code === "ENOTFOUND") {
          if (CLAMAV_STRICT) {
            reject(new AppError("Máy chủ antivirus không khả dụng, upload bị từ chối", 503));
            return;
          }
          if (!_unavailableLogged) {
            _unavailableLogged = true;
            logger.warn({ err: err.message }, "[ClamAV] Not reachable — antivirus scan skipped");
          }
          resolve();
          return;
        }
        logger.error({ err: err.message }, "[ClamAV] Unexpected socket error");
        if (CLAMAV_STRICT) {
          reject(new AppError("Lỗi quét antivirus, upload bị từ chối", 503));
        } else {
          resolve();
        }
      });
    });

    // Handle socket closing — may happen before or after the data event delivers the response.
    // IMPORTANT: do NOT wrap in settle() here — call parseBuffer() first so it can settle itself.
    socket.on("close", () => {
      if (settled) return;
      // Try to parse any data accumulated so far (parseBuffer calls settle() internally)
      if (parseBuffer()) return;
      // No parseable response in the buffer
      if (responseBuffer.length > 0) {
        // Received data but couldn't determine a verdict — truncated response, always fail-closed
        logger.warn("[ClamAV] Truncated response — cannot confirm scan result, rejecting upload");
        infraFail("Quét antivirus không hoàn tất, upload bị từ chối");
      } else {
        // Socket closed before sending any data
        logger.warn("[ClamAV] Socket closed before response");
        if (CLAMAV_STRICT) {
          infraFail("Quét antivirus không phản hồi, upload bị từ chối");
        } else {
          settle(() => resolve());
        }
      }
    });

    socket.on("connect", () => {
      // Use z-prefixed command (NUL terminated) for better compatibility
      socket.write("zINSTREAM\0");

      let fileStream: fs.ReadStream | null = null;
      try {
        fileStream = fs.createReadStream(filepath, { highWaterMark: 65536 });
      } catch (readErr) {
        settle(() => {
          logger.error({ err: readErr }, "[ClamAV] Cannot open file for scanning");
          reject(new AppError("Không thể đọc file để quét antivirus", 500));
        });
        return;
      }

      fileStream.on("data", (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        // Each chunk: 4-byte big-endian length followed by data
        const sizeBuf = Buffer.allocUnsafe(4);
        sizeBuf.writeUInt32BE(buf.length, 0);
        // Respect socket backpressure — pause stream if write buffer is full
        const ok = socket.write(sizeBuf) && socket.write(buf);
        if (!ok) {
          fileStream!.pause();
          socket.once("drain", () => { if (!settled) fileStream!.resume(); });
        }
      });

      fileStream.on("end", () => {
        // Terminate INSTREAM with 4 zero bytes
        socket.write(Buffer.alloc(4));
      });

      fileStream.on("error", (err) => {
        settle(() => {
          logger.error({ err: err.message }, "[ClamAV] File read error during scan");
          reject(new AppError("Không thể đọc file để quét antivirus", 500));
        });
      });
    });

    socket.on("data", (chunk: Buffer) => {
      if (settled) return;
      responseBuffer = Buffer.concat([responseBuffer, chunk]);
      if (responseBuffer.length > MAX_RESPONSE_BYTES) {
        logger.warn("[ClamAV] Response exceeded size limit — rejecting as inconclusive");
        infraFail("Quét antivirus không hoàn tất, upload bị từ chối");
        return;
      }
      // Parse as soon as we see a NUL (z-protocol) or newline (n-protocol) terminator
      if (!responseBuffer.includes(0x00) && !responseBuffer.includes(0x0a)) return;
      parseBuffer();
    });

    socket.connect(CLAMAV_PORT, CLAMAV_HOST);
  });
}
