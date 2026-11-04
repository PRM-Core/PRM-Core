import net from "node:net";
import tls from "node:tls";

/**
 * A minimal SMTP client — one plain-text message to one recipient.
 *
 * **What it is for.** Patients' e-mail goes through SendGrid
 * (`sendgrid.server.ts`), with tracking, attachments and the demo's outbox.
 * This is for a message to the operator of an installation from an ordinary
 * mailbox — today only the public demo's "new lead" notice
 * (`demo/lead-notify.server.ts`), whose demo has no SendGrid key by design.
 *
 * No dependency: AUTH PLAIN over TLS — implicit on port 465, STARTTLS on
 * 587 — is a dozen commands. Certificates are checked; there is no switch to
 * skip that. `security: "none"` exists for the tests' loopback server and is
 * refused for any other host.
 */

export interface SmtpConfig {
  host: string;
  port: number;
  /** "tls": TLS from the first byte (465). "starttls": plain, then upgraded (587). */
  security: "tls" | "starttls" | "none";
  user: string;
  password: string;
}

export interface SmtpMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
}

export class SmtpError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message);
    this.name = "SmtpError";
  }
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

/** An address on its own: no line breaks, no angle brackets — nothing that could add a header or a command. */
function address(value: string, what: string): string {
  const v = value.trim();
  if (!/^[^\s<>@,;"]+@[^\s<>@,;"]+$/.test(v)) throw new SmtpError(`${what}: not an e-mail address`);
  return v;
}

/** A header value: one line, non-ASCII as RFC 2047 UTF-8. */
function headerText(value: string): string {
  const one = value.replace(/[\r\n]+/g, " ").trim();
  return /^[\x20-\x7e]*$/.test(one) ? one : `=?UTF-8?B?${Buffer.from(one).toString("base64")}?=`;
}

/** The message as sent after DATA: headers, a blank line, the body in base64 (no line can start with "."). */
export function buildMessage(msg: SmtpMessage, now = new Date()): string {
  const from = address(msg.from, "from");
  const domain = from.split("@")[1];
  const body = Buffer.from(msg.text.replace(/\r?\n/g, "\r\n"))
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");
  const headers = [
    `From: ${from}`,
    `To: ${address(msg.to, "to")}`,
    ...(msg.replyTo ? [`Reply-To: ${address(msg.replyTo, "reply-to")}`] : []),
    `Subject: ${headerText(msg.subject)}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${now.getTime()}.${Math.random().toString(36).slice(2)}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

/** A line reader over a socket that can be swapped for its TLS upgrade. */
class Conversation {
  private buffer = "";
  private waiting: ((line: string) => void) | null = null;
  private failure: Error | null = null;
  private socket: net.Socket | null = null;

  constructor(socket: net.Socket) {
    this.attach(socket);
  }

  private readonly onData = (chunk: Buffer) => {
    this.buffer += chunk.toString("utf8");
    this.flush();
  };
  private readonly onError = (err: Error) => this.fail(err);
  private readonly onClose = () => this.fail(new SmtpError("connection closed by the server"));

  /**
   * Reads from `socket` from now on. Before STARTTLS the plain socket is let
   * go first: once TLS wraps it, whatever it still delivered would be
   * ciphertext in the middle of the replies.
   */
  attach(socket: net.Socket): void {
    if (this.socket) {
      this.socket.off("data", this.onData);
      this.socket.off("error", this.onError);
      this.socket.off("close", this.onClose);
    }
    this.socket = socket;
    socket.on("data", this.onData);
    socket.on("error", this.onError);
    socket.on("close", this.onClose);
  }

  /** Lets the current socket go, so TLS can take it over. */
  release(): net.Socket {
    const socket = this.raw;
    socket.off("data", this.onData);
    socket.off("error", this.onError);
    socket.off("close", this.onClose);
    return socket;
  }

  get raw(): net.Socket {
    return this.socket as net.Socket;
  }

  private fail(err: Error): void {
    this.failure ??= err;
    const w = this.waiting;
    this.waiting = null;
    w?.("");
  }

  private flush(): void {
    const i = this.buffer.indexOf("\n");
    if (i < 0 || !this.waiting) return;
    const line = this.buffer.slice(0, i).replace(/\r$/, "");
    this.buffer = this.buffer.slice(i + 1);
    const w = this.waiting;
    this.waiting = null;
    w(line);
  }

  private line(): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      this.waiting = (l) => (this.failure && l === "" ? reject(this.failure) : resolve(l));
      this.flush();
    });
  }

  /** One reply, multi-line ("250-…" … "250 …") read to its end. Throws unless its code is expected. */
  async reply(expect: number[]): Promise<string> {
    const lines: string[] = [];
    for (;;) {
      const l = await this.line();
      lines.push(l);
      if (!/^\d{3}-/.test(l)) break;
    }
    const code = Number(lines[lines.length - 1].slice(0, 3));
    if (!expect.includes(code)) throw new SmtpError(`SMTP ${lines.join(" | ")}`, code);
    return lines.join("\n");
  }

  send(line: string): void {
    this.raw.write(`${line}\r\n`);
  }
}

function connect(cfg: SmtpConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket =
      cfg.security === "tls"
        ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }, () =>
            resolve(socket),
          )
        : net.connect({ host: cfg.host, port: cfg.port }, () => resolve(socket));
    socket.once("error", reject);
  });
}

function upgrade(socket: net.Socket, host: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, servername: host }, () => resolve(secure));
    secure.once("error", reject);
  });
}

/** Sends one message. Resolves when the server has accepted it; throws `SmtpError` otherwise. */
export async function sendSmtpMail(
  cfg: SmtpConfig,
  msg: SmtpMessage,
  timeoutMs = 20_000,
): Promise<void> {
  if (cfg.security === "none" && !LOOPBACK.has(cfg.host))
    throw new SmtpError("an unencrypted connection is allowed only to this machine");
  const data = buildMessage(msg);
  const socket = await connect(cfg);
  const timer = setTimeout(
    () => socket.destroy(new SmtpError(`no answer within ${timeoutMs / 1000} s`)),
    timeoutMs,
  );
  const c = new Conversation(socket);
  try {
    await c.reply([220]);
    c.send(`EHLO ${msg.from.split("@")[1] ?? "localhost"}`);
    await c.reply([250]);
    if (cfg.security === "starttls") {
      c.send("STARTTLS");
      await c.reply([220]);
      const secure = await upgrade(c.release(), cfg.host);
      c.attach(secure);
      c.send(`EHLO ${msg.from.split("@")[1] ?? "localhost"}`);
      await c.reply([250]);
    }
    c.send(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.password}`).toString("base64")}`);
    await c.reply([235]);
    c.send(`MAIL FROM:<${address(msg.from, "from")}>`);
    await c.reply([250]);
    c.send(`RCPT TO:<${address(msg.to, "to")}>`);
    await c.reply([250, 251]);
    c.send("DATA");
    await c.reply([354]);
    c.raw.write(`${data}\r\n.\r\n`);
    await c.reply([250]);
    c.send("QUIT");
  } finally {
    clearTimeout(timer);
    c.raw.end();
  }
}
